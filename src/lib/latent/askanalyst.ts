// Latent.pk — AskAnalyst provider library (Task 116 Part B2/B6)
//
// Server-side data access extracted from the thin route proxies so route
// handlers never talk to themselves over HTTP (the removed loopback
// route-to-route fetch pattern). One canonical fetch path
// with: timeout, bounded retries + backoff, schema validation, and honest
// error propagation. Never fabricates a value on failure — callers must
// handle `null` and show the provider state.

const BASE_URL = process.env.ASKANALYST_BASE_URL || "https://api.askanalyst.com.pk";
const TIMEOUT_MS = 12_000;
const MAX_ATTEMPTS = 3;

export interface ProviderFetchResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
  attempts: number;
  retrievedAt: string; // retrieval timestamp (provider does not supply one)
  provider: string;
}

// Task 135 — DB-first provider cache (ProviderCache table). Every payload
// fetched from AskAnalyst is stored raw in the DB; reads serve the DB
// copy when fresh (6h), and fall back to the last stored copy — however
// old — when the upstream is down, so pages never blank over a provider
// outage. The provider string says which path served the data.
const DB_CACHE_TTL_MS = 6 * 3600 * 1000;

async function dbCacheGet(key: string): Promise<{ raw: unknown; fresh: boolean } | null> {
  try {
    const { db } = await import("@/lib/db");
    const row = await db.providerCache.findUnique({ where: { key } });
    if (!row) return null;
    return {
      raw: JSON.parse(row.payload),
      fresh: Date.now() - row.fetchedAt.getTime() < DB_CACHE_TTL_MS,
    };
  } catch {
    return null;
  }
}

async function dbCachePut(key: string, raw: unknown): Promise<void> {
  try {
    const { db } = await import("@/lib/db");
    const payload = JSON.stringify(raw);
    await db.providerCache.upsert({
      where: { key },
      create: { key, payload },
      update: { payload },
    });
  } catch { /* cache write is best-effort */ }
}

async function fetchWithRetry<T>(
  label: string,
  url: string,
  validate: (raw: unknown) => T | null
): Promise<ProviderFetchResult<T>> {
  const tail = decodeURIComponent(url.split("/").pop() || "");
  const cacheKey = `askanalyst|${label}|${tail.toUpperCase()}`;
  const hit = await dbCacheGet(cacheKey);
  if (hit?.fresh) {
    const validated = validate(hit.raw);
    if (validated !== null) {
      return {
        ok: true, data: validated, attempts: 0,
        retrievedAt: new Date().toISOString(),
        provider: `askanalyst — ${label} (db cache)`,
      };
    }
  }
  const result = await fetchWithRetryUpstream(label, url, validate);
  if (result.ok) {
    // Store the RAW payload: re-fetch it is wasteful; instead the upstream
    // helper stashes it on the result via a symbol property.
    const raw = (result as unknown as { __raw?: unknown }).__raw;
    if (raw !== undefined) await dbCachePut(cacheKey, raw);
    return result;
  }
  if (hit) {
    const validated = validate(hit.raw);
    if (validated !== null) {
      return {
        ok: true, data: validated, attempts: result.attempts,
        retrievedAt: new Date().toISOString(),
        provider: `askanalyst — ${label} (db cache, upstream down)`,
      };
    }
  }
  return result;
}

async function fetchWithRetryUpstream<T>(
  label: string,
  url: string,
  validate: (raw: unknown) => T | null
): Promise<ProviderFetchResult<T>> {
  let lastError = "unknown_error";
  let lastStatus: number | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      lastStatus = res.status;
      if (!res.ok) {
        lastError = `upstream_status_${res.status}`;
        // 4xx means the request itself is wrong — retrying will not help.
        if (res.status < 500) break;
      } else {
        const raw: unknown = await res.json();
        const validated = validate(raw);
        if (validated === null) {
          lastError = "schema_validation_failed";
          break;
        }
        return {
          ok: true,
          data: validated,
          attempts: attempt,
          retrievedAt: new Date().toISOString(),
          provider: `askanalyst (${BASE_URL}) — ${label}`,
          // raw payload for the DB cache layer (not part of the public type)
          __raw: raw,
        } as ProviderFetchResult<T>;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : "network_error";
    }
    if (attempt < MAX_ATTEMPTS) {
      // bounded backoff: 300ms, 900ms
      await new Promise((r) => setTimeout(r, 300 * Math.pow(3, attempt - 1)));
    }
  }
  return { ok: false, error: lastError, status: lastStatus, attempts: MAX_ATTEMPTS, retrievedAt: new Date().toISOString(), provider: `askanalyst (${BASE_URL}) — ${label}` };
}

export interface AskAnalystRatioRow {
  symbol: string;
  raw: Record<string, unknown>;
}

/** Annual ratio rows (EPS/DPS/BVPS/…) for one symbol. Null on failure. */
export async function fetchAskAnalystRatios(symbol: string): Promise<ProviderFetchResult<AskAnalystRatioRow[]> | null> {
  const sym = symbol.toUpperCase().trim();
  if (!/^[A-Z0-9-]{2,12}$/.test(sym)) return null;
  return fetchWithRetry<AskAnalystRatioRow[]>(
    "ratios",
    `${BASE_URL}/api/rationew/${encodeURIComponent(sym)}`,
    (raw) => {
      // The upstream returns an array of annual ratio records (or an object
      // wrapping one). Accept either; validate rows are objects.
      const arr = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { ratios?: unknown }).ratios) ? (raw as { ratios: unknown[] }).ratios : null;
      if (!arr) return null;
      const rows = arr.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r));
      return rows.length > 0 ? rows.map((r) => ({ symbol: sym, raw: r })) : null;
    }
  );
}

/** Valuation/sector-comps series used by the fair-value route. Null on failure. */
export async function fetchAskAnalystValuation(symbol: string): Promise<ProviderFetchResult<unknown> | null> {
  const sym = symbol.toUpperCase().trim();
  if (!/^[A-Z0-9-]{2,12}$/.test(sym)) return null;
  return fetchWithRetry<unknown>(
    "valuation",
    `${BASE_URL}/api/generatevaluation2/${encodeURIComponent(sym)}`,
    (raw) => (raw && typeof raw === "object" ? raw : null)
  );
}

/** Financial-statement series used by the fair-value route. Null on failure. */
export async function fetchAskAnalystFinancials(symbol: string): Promise<ProviderFetchResult<unknown> | null> {
  const sym = symbol.toUpperCase().trim();
  if (!/^[A-Z0-9-]{2,12}$/.test(sym)) return null;
  return fetchWithRetry<unknown>(
    "financials",
    `${BASE_URL}/api/financialstatement/${encodeURIComponent(sym)}`,
    (raw) => (raw && typeof raw === "object" ? raw : null)
  );
}
