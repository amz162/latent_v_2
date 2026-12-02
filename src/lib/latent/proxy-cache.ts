// Task 134/135 — DB-first response cache for the thin AskAnalyst proxy
// routes under /api/psx/*. Those upstreams regularly take 30–45s; the
// payloads (financial statements, ratios, filings, charts) change at most
// daily, so the ProviderCache table serves them instantly and keeps
// serving the last stored copy when the upstream is down. A JSON file
// under data/cache/psxproxy mirrors each entry as a second fallback.
// (The shared Redis cache in src/lib/latent/cache.ts is intentionally
// DEGRADED in production without REDIS_URL — right for rate-limit state,
// wrong for read-only provider payloads.)
import { promises as fs } from "fs";
import path from "path";

const DIR = path.join(process.cwd(), "data", "cache", "psxproxy");

async function dbGet<T>(key: string, ttlSeconds: number): Promise<{ data: T; fresh: boolean } | null> {
  try {
    const { db } = await import("@/lib/db");
    const row = await db.providerCache.findUnique({ where: { key } });
    if (!row) return null;
    return {
      data: JSON.parse(row.payload) as T,
      fresh: Date.now() - row.fetchedAt.getTime() < ttlSeconds * 1000,
    };
  } catch {
    return null;
  }
}

async function dbPut(key: string, data: unknown): Promise<void> {
  try {
    const { db } = await import("@/lib/db");
    const payload = JSON.stringify(data);
    await db.providerCache.upsert({
      where: { key },
      create: { key, payload },
      update: { payload },
    });
  } catch { /* best-effort */ }
}

export async function proxyCached<T>(
  route: string,
  symbol: string,
  ttlSeconds: number,
  fetcher: () => Promise<T | null>
): Promise<{ data: T | null; cached: boolean }> {
  // Task 135 — DB first (ProviderCache): fresh copy wins; if the upstream
  // fetch fails, the last stored copy is served however old it is.
  const key = `psxproxy|${route}|${symbol.toUpperCase()}`;
  const hit = await dbGet<T>(key, ttlSeconds);
  if (hit?.fresh) return { data: hit.data, cached: true };
  const file = path.join(DIR, `${route}_${symbol.toUpperCase()}.json`);
  const data = await fetcher();
  if (data) {
    await dbPut(key, data);
    try {
      await fs.mkdir(DIR, { recursive: true });
      await fs.writeFile(file, JSON.stringify({ at: Date.now(), data }));
    } catch { /* file mirror is best-effort */ }
    return { data, cached: false };
  }
  if (hit) return { data: hit.data, cached: true }; // upstream down → DB copy
  try {
    const raw = await fs.readFile(file, "utf-8");
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (parsed?.data) return { data: parsed.data, cached: true };
  } catch { /* nothing stored anywhere */ }
  return { data: null, cached: false };
}
