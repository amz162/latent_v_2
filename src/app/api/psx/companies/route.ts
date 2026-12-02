import { NextResponse } from "next/server";

// Master PSX symbol list — ALL 1000+ listed companies with names + sectors.
// Task 135 — DB-first: the feed daemon upserts the DPS symbols list into
// the ListedSymbol table nightly (that refresh doubles as the new-IPO
// check), and this route serves from the DB via market-meta. The pyPSX
// and psxdata-api upstreams this route used to depend on are GONE (pyPSX
// was never configured; psxdata-api is dead) — no live API call happens
// here at all, so the list is instant and outage-proof.
// Used by every StockSearch component (Signals, AI Models, Pattern
// Finder, Portfolio, Technical Analysis).
import { readFileSync } from "fs";
import path from "path";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

interface CacheEntry { value: any; expiresAt: number; }
let cache: CacheEntry | null = null;
const TTL = 6 * 3600_000; // 6 hours — the listed-company set rarely changes

export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  if (cache && cache.expiresAt > Date.now()) {
    return NextResponse.json({ companies: cache.value, source: "db", cached: true });
  }
  let companies: { id: number; value: string; label: string; sector?: string }[] = [];
  let source = "db";
  try {
    const { loadMarketMeta } = await import("@/lib/latent/market-meta");
    const meta = await loadMarketMeta();
    companies = meta.companies.map((c, i) => ({
      id: i + 1, value: c.value, label: c.label, sector: c.sector,
    }));
  } catch { /* fall through to the empty check */ }
  if (!companies.length) {
    return NextResponse.json({ error: "Symbol list not yet populated — feed daemon has not run its nightly market-meta refresh" }, { status: 503 });
  }
  // Sector backfill for any symbol the DPS list left unlabelled (Task 98b
  // sources): curated overrides first, then the AskAnalyst snapshot.
  const loadLocalJson = (p: string): any => { try { return JSON.parse(readFileSync(path.join(process.cwd(), p), "utf-8")); } catch { return null; } };
  const askList = loadLocalJson("data/askanalyst/companylist.json");
  const askSectors: Record<string, string> = {};
  if (Array.isArray(askList)) {
    for (const c of askList) {
      const sym = String(c?.value || c?.symbol || "").trim().toUpperCase();
      const sec = String(c?.sector || "").trim();
      if (sym && sec) askSectors[sym] = sec;
    }
  }
  const overrides = loadLocalJson("data/askanalyst/sector_overrides.json");
  const overrideSectors: Record<string, string> = overrides?.sectors || {};
  let backfilled = 0;
  for (const c of companies) {
    if (!c.sector) {
      const s = overrideSectors[c.value] || askSectors[c.value];
      if (s) { c.sector = s; backfilled++; }
    }
  }
  if (backfilled) source = "db+backfill";
  const noSector = companies.filter((c) => !c.sector).length;
  cache = { value: companies, expiresAt: Date.now() + TTL };
  return NextResponse.json({ companies, source, count: companies.length, cached: false, backfilledSectors: backfilled, missingSector: noSector });
}
