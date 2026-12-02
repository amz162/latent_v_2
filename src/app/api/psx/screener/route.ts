import { NextResponse } from "next/server";
import { getScreener } from "@/lib/latent/psxdata";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/psx/screener
 * Returns 750 stocks with full screener data in ONE call:
 *   symbol, sector, listed_in, market_cap, price, pe_ratio,
 *   dividend_yield, free_float, volume_avg_30d, change_1y_pct
 *
 * Use this for building dashboards that show PE ratio / dividend yield /
 * market cap across many stocks at once (vs N per-stock /quote calls).
 *
 * Response: { stocks: [{ symbol, sector, ... }], count, source }
 */
export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  try {
    // Task 135 — DB first: the daemon stores the DPS screener in
    // CompanyFundamental nightly. The legacy psxdata provider is the
    // fallback only if the table is still empty.
    const { db } = await import("@/lib/db");
    const rows = await db.companyFundamental.findMany();
    if (rows.length) {
      const stocks = rows.map((r) => ({
        symbol: r.symbol,
        name: r.name,
        sector: r.sector,
        market_cap: r.marketCap,
        price: r.price,
        pe_ratio: r.pe,
        dividend_yield: r.dividendYield,
        shares: r.shares,
      }));
      return NextResponse.json({
        stocks,
        count: stocks.length,
        source: "dps_screener_db",
        timestamp: new Date().toISOString(),
      });
    }
    const stocks = await getScreener();
    return NextResponse.json({
      stocks,
      count: stocks.length,
      source: "psxdata",
      timestamp: new Date().toISOString(),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 502 });
  }
}
