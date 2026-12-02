import { NextResponse } from "next/server";

// Master PSX symbol list — ALL 1000+ listed companies with names + sectors.
// Primary source: pypsx GET /symbols (needs PYPSX_API_KEY_ID/SECRET). Fallback:
// psxdata GET /stocks (1048 symbols, no names) — label = symbol.
// Used by every StockSearch component (Signals, AI Models, Pattern Finder,
// Portfolio, Technical Analysis) so the symbol universe is the full 1000+,
// not a 360-stock subset.
import { readFileSync } from "fs";
import path from "path";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

const PYPSX_BASE = process.env.PYPSX_API_BASE || "https://paper-api.pypsx.com";
const PSXDATA_BASE = "https://psxdata-api.fastapicloud.dev";

interface CacheEntry { value: any; expiresAt: number; }
let cache: CacheEntry | null = null;
const TTL = 6 * 3600_000; // 6 hours — the listed-company set rarely changes

async function fetchPypsxSymbols(): Promise<{ value: string; label: string; sector?: string }[] | null> {
  const keyId = process.env.PYPSX_API_KEY_ID;
  const keySecret = process.env.PYPSX_API_SECRET_KEY;
  if (!keyId || !keySecret) return null;
  try {
    const r = await fetch(`${PYPSX_BASE}/symbols`, {
      headers: { "PYPSX-API-KEY-ID": keyId, "PYPSX-API-SECRET-KEY": keySecret, Accept: "application/json" },
      signal: AbortSignal.timeout(20000), cache: "no-store",
    });
    if (!r.ok) return null;
    const j = await r.json();
    const arr: any[] = Array.isArray(j?.symbols) ? j.symbols : Array.isArray(j) ? j : [];
    if (!arr.length) return null;
    return arr.map((s: any, i: number) => ({
      id: i + 1,
      value: String(s.symbol || s.value || "").toUpperCase(),
      label: String(s.name || s.label || s.symbol || ""),
      sector: s.sector ?? undefined,
    })).filter((c) => c.value);
  } catch {
    return null;
  }
}

async function fetchPsxdataStocks(): Promise<{ value: string; label: string; sector?: string }[] | null> {
  try {
    const r = await fetch(`${PSXDATA_BASE}/stocks`, {
      headers: { Accept: "application/json", "User-Agent": "LatentBot/1.0" },
      signal: AbortSignal.timeout(20000), cache: "no-store",
    });
    if (!r.ok) return null;
    const j = await r.json();
    const arr: any[] = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
    if (!arr.length) return null;
    return arr.map((s: any, i: number) => ({
      id: i + 1,
      value: String(s).toUpperCase(),
      label: String(s),
    })).filter((c) => c.value);
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  if (cache && cache.expiresAt > Date.now()) {
    return NextResponse.json({ companies: cache.value, source: cache.value?.[0]?.sector ? "pypsx+psxdata" : "psxdata", cached: true });
  }
  // Sector backfill sources (Task 98b — every listed instrument gets a category):
  //   1. committed AskAnalyst snapshot (data/askanalyst/companylist.json) — real
  //      PSX sectors for ~360 equities
  //   2. curated sector_overrides.json — instrument families verified online
  //      (GoP debt: T-bills / PIBs / Ijara Sukuk; corporate TFCs & Sukuk; rights
  //      issues; delisted/suspended companies) — see scripts/task98b_sector_overrides.py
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
  // Merge pypsx /symbols (506 with names+sectors) + psxdata /stocks (1048) so
  // StockSearch shows the FULL 1000+ universe — pypsx for the names, psxdata
  // to top up the rest (label = symbol where no name is available).
  const [pypsx, psxdata] = await Promise.all([fetchPypsxSymbols(), fetchPsxdataStocks()]);
  let source = "psxdata";
  const byValue = new Map<string, { id: number; value: string; label: string; sector?: string }>();
  let id = 1;
  if (pypsx) { source = "pypsx+psxdata"; for (const c of pypsx) { if (!byValue.has(c.value)) byValue.set(c.value, { id: id++, ...c }); } }
  if (psxdata) { for (const c of psxdata) { if (!byValue.has(c.value)) byValue.set(c.value, { id: id++, value: c.value, label: c.value }); } }
  let companies = Array.from(byValue.values());
  if (!companies.length) {
    // Task 134 — both legacy upstreams are dead in this environment; serve
    // the nightly DPS-derived list the feed daemon writes
    // (data/companies.json: symbol + name + sector for every listed name).
    try {
      const { loadMarketMeta } = await import("@/lib/latent/market-meta");
      const meta = await loadMarketMeta();
      companies = meta.companies.map((c, i) => ({
        id: i + 1, value: c.value, label: c.label, sector: c.sector,
      }));
      if (companies.length) source = "dps_feed_db";
    } catch { /* fall through to the 502 below */ }
  }
  if (!companies.length) {
    return NextResponse.json({ error: "Failed to fetch symbol list" }, { status: 502 });
  }
  // Issue: "is the category mentioned or you know show that category in
  // graph. if you don't identify the category then put that in others."
  // pypsx isn't configured here so most companies have NO sector from the
  // sources above. Backfill each company's sector from the psxdata 38-sector
  // map (built once, cached 6h inside getSymbolSectorMap). This is the source
  // of truth the Tracker donut + the Portfolio add-flow use to label a stock
  // with its REAL category (Commercial Banks, Cement, …) — only stocks that
  // appear in NO sector stay undefined and render as "Others" downstream.
  try {
    const { getSymbolSectorMap } = await import("@/lib/latent/psxdata");
    const sectorMap = await getSymbolSectorMap();
    if (Object.keys(sectorMap).length) {
      for (const c of companies) {
        if (!c.sector) {
          const s = sectorMap[c.value.toUpperCase()];
          if (s) c.sector = s;
        }
      }
      source = source.includes("pypsx") ? "pypsx+psxdata+sectors" : "psxdata+sectors";
    }
  } catch {
    // Non-fatal — sector enrichment is best-effort; the donut falls back
    // to "Others" for unlabelled stocks.
  }
  // Task 98b backfill pass: AskAnalyst snapshot, then the curated overrides.
  // Applied AFTER the psxdata sector map so live sources keep precedence.
  let backfilled = 0;
  for (const c of companies) {
    if (!c.sector) {
      const s = overrideSectors[c.value] || askSectors[c.value];
      if (s) { c.sector = s; backfilled++; }
    }
  }
  if (backfilled) source = `${source}+backfill`;
  const noSector = companies.filter((c) => !c.sector).length;
  cache = { value: companies, expiresAt: Date.now() + TTL };
  return NextResponse.json({ companies, source, count: companies.length, cached: false, backfilledSectors: backfilled, missingSector: noSector });
}
