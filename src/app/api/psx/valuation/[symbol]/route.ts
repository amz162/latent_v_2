import { NextResponse } from "next/server";
import { guardUser } from "@/lib/latent/access-control";
import { getFundamental, getSectorPE } from "@/lib/latent/market-meta";

export const dynamic = "force-dynamic";

// Task 134 — the AskAnalyst generatevaluation2 endpoint this route used to
// proxy is broken on THEIR server (PHP ErrorException: "Undefined array
// key data_dec_21") and returns 500 for most symbols. Valuation data is
// now served from our own nightly DPS-derived metadata: the stock's own
// P/E + dividend yield from the DPS screener, and the sector median P/E
// computed across all sector members with a positive P/E.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const __g = await guardUser(_req, "feature.market_data");
  if (__g) return __g;
  const { symbol } = await params;
  const sym = symbol.toUpperCase();
  try {
    const f = await getFundamental(sym);
    if (!f) {
      return NextResponse.json({ error: `No valuation data for ${sym}` }, { status: 404 });
    }
    const sectorPE = await getSectorPE(f.sector);
    return NextResponse.json({
      valuation: {
        symbol: sym,
        company: f.name,
        sector: f.sector,
        price: f.price,
        stockPE: f.pe,
        sectorPE,
        dividendYield: f.dividendYield,
        marketCap: f.marketCap,
        sharesOutstanding: f.shares,
        source: "dps_screener_db",
      },
    });
  } catch (err) {
    console.error(`[/api/psx/valuation/${sym}] error:`, err);
    return NextResponse.json({ error: "Failed to fetch valuation" }, { status: 502 });
  }
}
