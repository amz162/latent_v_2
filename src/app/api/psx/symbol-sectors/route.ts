import { NextResponse } from "next/server";
import { getSymbolSectorMap } from "@/lib/latent/psxdata";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // cold build fans out 38 sector fetches

/**
 * GET /api/psx/symbol-sectors
 *
 * Returns the full symbol → sector map built from psxdata's 38 PSX sectors
 * (each sector's constituent stocks fetched in parallel). Cached server-side
 * for 6 hours — the sector taxonomy rarely changes.
 *
 * Why this exists: pypsx (the only source that attaches a `sector` field
 * per symbol) needs API keys that aren't configured in this env, so
 * /api/psx/companies falls back to the psxdata symbol list which has NO
 * sector. Without this map, the Tracker donut would lump every stock
 * into "Others". With it, the donut shows the REAL category per stock
 * (Commercial Banks, Cement, Oil & Gas, …) and only genuinely
 * unidentified stocks fall back to "Others".
 *
 * Response: { map: { "ENGRO": "CONGLOMERATE", "HBL": "COMMERCIAL BANKS", ... },
 *             count, cached, computedAt }
 */
export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  try {
    // Task 134 — the psxdata sector fan-out is dead with its provider; the
    // feed daemon's nightly companies.json carries the DPS sector per symbol.
    const { loadMarketMeta, sectorMapFromCompanies } = await import("@/lib/latent/market-meta");
    const meta = await loadMarketMeta();
    let map = sectorMapFromCompanies(meta.companies);
    let source = "dps_feed_db";
    if (!Object.keys(map).length) {
      map = await getSymbolSectorMap();
      source = "psxdata";
    }
    return NextResponse.json({
      map,
      count: Object.keys(map).length,
      source,
      cached: true,
      computedAt: new Date().toISOString(),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message, map: {} }, { status: 502 });
  }
}
