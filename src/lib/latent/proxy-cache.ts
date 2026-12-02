// Task 134 — file-backed response cache for the thin AskAnalyst proxy
// routes under /api/psx/*. Those upstreams regularly take 30–45s; the
// payloads (financial statements, ratios, filings, charts) change at most
// daily, so caching turns repeat views into instant responses and shields
// users from upstream slowness.
//
// Why files and not the shared Redis cache (src/lib/latent/cache.ts): in
// production without REDIS_URL that cache is intentionally DEGRADED
// (no-op) — correct for rate-limit/idempotency state, wrong for read-only
// provider payloads. The repo's own convention for provider data is file
// caches (cf. the Task 111 news cache), so this follows it.
import { promises as fs } from "fs";
import path from "path";

const DIR = path.join(process.cwd(), "data", "cache", "psxproxy");

export async function proxyCached<T>(
  route: string,
  symbol: string,
  ttlSeconds: number,
  fetcher: () => Promise<T | null>
): Promise<{ data: T | null; cached: boolean }> {
  const file = path.join(DIR, `${route}_${symbol.toUpperCase()}.json`);
  try {
    const raw = await fs.readFile(file, "utf-8");
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (parsed && Date.now() - parsed.at < ttlSeconds * 1000) {
      return { data: parsed.data, cached: true };
    }
  } catch { /* miss — fetch below */ }
  const data = await fetcher();
  if (data) {
    try {
      await fs.mkdir(DIR, { recursive: true });
      await fs.writeFile(file, JSON.stringify({ at: Date.now(), data }));
    } catch { /* cache write is best-effort */ }
  }
  return { data, cached: false };
}
