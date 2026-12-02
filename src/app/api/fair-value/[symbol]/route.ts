import { NextResponse } from "next/server";
import { calculateFairValue, type FairValueInput } from "@/lib/latent/fair-value";
import { fetchAskAnalystRatios } from "@/lib/latent/askanalyst";
import { getFundamental, getSectorPE } from "@/lib/latent/market-meta";
import { guardUser } from "@/lib/latent/access-control";

// GET /api/fair-value/[symbol]
// Fetches all financial data required + computes all 6 fair value methods + aggregates.
//
// Data flow:
//   1. Get current price from MOCK_STOCKS (or fetch latest from /api/psx/technical/[symbol])
//   2. Fetch financials from /api/psx/financials/[symbol] → EPS, BVPS, DPS, FCF, shares
//   3. Fetch sector comps from /api/psx/valuation/[symbol] → sector P/E + P/B
//   4. Fetch ratios from /api/psx/ratio/[symbol] → P/E, P/B, dividend yield
//   5. Build FairValueInput (with defaults — user can override in UI)
//   6. Calculate all 6 methods + aggregate
//   7. Return summary

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface FinancialData {
  eps?: number;
  bookValuePerShare?: number;
  dividendPerShare?: number;
  fcf?: number;
  sharesOutstanding?: number;
}

interface ValuationData {
  sectorPE?: number;
  sectorPB?: number;
}

interface RatioData {
  pe?: number;
  pb?: number;
  dividendYield?: number;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const __g = await guardUser(_req, "tab.calculators");
  if (__g) return __g;
  const { symbol } = await params;
  const symbolUpper = symbol.toUpperCase();

  // Task 134 — this route previously only worked for 8 hardcoded
  // MOCK_STOCKS and used their SIMULATED prices as "current price". It now
  // works for any listed symbol: the price is the latest close in our own
  // DB (Task 133 feed), and shares/sector/sector-P/E come from the nightly
  // DPS-derived market metadata (data/company_fundamentals.json).
  const fundamental = await getFundamental(symbolUpper);
  let livePrice: number | null = null;
  try {
    const { db } = await import("@/lib/db");
    const bar = await db.ohlcvBar.findFirst({
      where: { symbol: symbolUpper },
      orderBy: { date: "desc" },
      select: { close: true },
    });
    livePrice = bar?.close ?? null;
  } catch { /* DB unavailable — fall back to the screener price below */ }
  const currentPrice = livePrice ?? fundamental?.price ?? null;
  if (!currentPrice) {
    return NextResponse.json(
      { error: `No price data available for ${symbolUpper}` },
      { status: 404 }
    );
  }
  const stock = {
    name: fundamental?.name ?? symbolUpper,
    price: currentPrice,
    peRatio: fundamental?.pe ?? 0,
    pbRatio: 0,
    dividendYield: fundamental?.dividendYield ?? 0,
  };

  // Ratios (EPS / BVPS / DPS / EPS history) from AskAnalyst rationew — the
  // one upstream of theirs that works. The generatevaluation2 endpoint is
  // broken on their server (500) and is no longer used anywhere.
  const ratioRes = await fetchAskAnalystRatios(symbolUpper).catch(() => null);
  const ratiosParsed =
    ratioRes?.ok
      ? parseRatiosForFairValue({ ratios: (ratioRes.data ?? []).map((r) => r.raw) })
      : { epsHistory: [] };
  const providerErrors = ratioRes && !ratioRes.ok ? [ratioRes.error].filter(Boolean) : [];
  const financials: FinancialData = {};
  const sectorPEFromMeta = fundamental ? await getSectorPE(fundamental.sector) : null;
  const valuation: ValuationData = { sectorPE: sectorPEFromMeta ?? undefined };

  // Fallbacks derived from REAL screener data (never simulated prices):
  const fallbackEps = fundamental?.pe ? currentPrice / fundamental.pe : 0;
  const fallbackBVPS = 0; // no honest bulk BVPS source — P/B method stays off unless ratios or an override provide it
  const fallbackDPS = currentPrice * ((fundamental?.dividendYield ?? 0) / 100);

  // Compute 3-year EPS CAGR from history (if available) for default growth rate
  let computedGrowthRate = 8; // conservative default
  if (ratiosParsed.epsHistory.length >= 4) {
    const last3 = ratiosParsed.epsHistory.slice(-4); // last 4 years (current + 3 prior)
    if (last3[0] > 0 && last3[last3.length - 1] > 0) {
      const yearsDelta = last3.length - 1;
      const cagr = (Math.pow(last3[last3.length - 1] / last3[0], 1 / yearsDelta) - 1) * 100;
      if (!isNaN(cagr) && isFinite(cagr) && cagr > -50 && cagr < 100) {
        computedGrowthRate = Math.max(-20, Math.min(40, cagr)); // clamp to sane range
      }
    }
  }

  // User can override any of these via query params
  const url = _req.url ? new URL(_req.url) : null;
  const overrides = url ? Object.fromEntries(url.searchParams) : {};

  const input: FairValueInput = {
    symbol: symbolUpper,
    currentPrice: Number(overrides.currentPrice) || currentPrice,
    eps: Number(overrides.eps) || ratiosParsed.eps || financials.eps || fallbackEps,
    bookValuePerShare: Number(overrides.bookValuePerShare) || ratiosParsed.bvps || financials.bookValuePerShare || fallbackBVPS,
    dividendPerShare: Number(overrides.dividendPerShare) || ratiosParsed.dps || financials.dividendPerShare || fallbackDPS,
    // Task 134 — sector P/E is the REAL sector median (DPS screener). The
    // old chain fell back to the stock's OWN P/E, which made the P/E method
    // circular (it just reproduced the current price). No sector median →
    // 0 → the method honestly drops out of the aggregate.
    sectorPE: Number(overrides.sectorPE) || valuation.sectorPE || 0,
    sectorPB: Number(overrides.sectorPB) || 0,
    growthRate: Number(overrides.growthRate) || computedGrowthRate,
    dividendYield: Number(overrides.dividendYield) || ratiosParsed.divYield || stock.dividendYield,
    pakistanBondYield: Number(overrides.pakistanBondYield) || 15,
    // Task 134 — no fabricated FCF/shares. Shares are REAL (market cap /
    // price from the DPS screener). FCF has no bulk source: 0 keeps the
    // DCF method out of the auto aggregate; it activates when the user
    // supplies FCF in the Advanced panel (shares are already correct).
    fcf: Number(overrides.fcf) || 0,
    sharesOutstanding: Number(overrides.sharesOutstanding) || fundamental?.shares || 0,
    shortTermGrowth: Number(overrides.shortTermGrowth) || Math.max(5, computedGrowthRate + 2),
    terminalGrowth: Number(overrides.terminalGrowth) || 3,
    wacc: Number(overrides.wacc) || 18,
    dividendGrowthRate: Number(overrides.dividendGrowthRate) || Math.max(0, computedGrowthRate - 3),
    requiredReturn: Number(overrides.requiredReturn) || 18,
  };

  const summary = calculateFairValue(input);

  return NextResponse.json({
    symbol: symbolUpper,
    stockName: stock.name,
    summary,
    inputs: input,
    dataSources: {
      price: livePrice ? "ohlcv_db" : "dps_screener",
      ratios: ratioRes?.ok ? "fetched" : "fallback",
      sectorMultiples: sectorPEFromMeta ? "dps_screener_db" : "unavailable",
      shares: fundamental?.shares ? "dps_screener_db" : "unavailable",
    },
    providerErrors,
    meta: {
      epsHistoryLength: ratiosParsed.epsHistory.length,
      computedGrowthRate: computedGrowthRate.toFixed(2) + "%",
      note: "Growth rate auto-computed from 3-year EPS CAGR (if history available). Override via Advanced panel.",
    },
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Upstream response parsers (best-effort — AskAnalyst may return various shapes)
// ────────────────────────────────────────────────────────────────────────────

function parseFinancials(raw: any): FinancialData {
  if (!raw || typeof raw !== "object") return {};
  const f = raw.financials || raw.data || raw;
  if (Array.isArray(f)) {
    // Take most recent entry
    const latest = f[0] || {};
    return {
      eps: Number(latest.eps || latest.EPS || latest.earningsPerShare) || undefined,
      bookValuePerShare: Number(latest.bvps || latest.bookValuePerShare || latest.book_value_per_share) || undefined,
      dividendPerShare: Number(latest.dps || latest.dividendPerShare || latest.dividend_per_share) || undefined,
      fcf: Number(latest.fcf || latest.freeCashFlow) || undefined,
      sharesOutstanding: Number(latest.sharesOutstanding || latest.shares_outstanding) || undefined,
    };
  }
  return {
    eps: Number(f.eps || f.EPS) || undefined,
    bookValuePerShare: Number(f.bvps || f.bookValuePerShare) || undefined,
    dividendPerShare: Number(f.dps || f.dividendPerShare) || undefined,
    fcf: Number(f.fcf || f.freeCashFlow) || undefined,
    sharesOutstanding: Number(f.sharesOutstanding || f.shares_outstanding) || undefined,
  };
}

/**
 * Parse AskAnalyst /api/rationew/[symbol] response.
 * Shape: [{ section: "Valuation", data: [{ label: "EPS", data: [{year, value}] }, { label: "DPS", ...}, ...] }, ...]
 *
 * We extract: latest EPS, latest DPS, latest BVPS. Also compute 3-year historical EPS CAGR
 * for default growth rate assumption.
 */
function parseRatiosForFairValue(raw: any): { eps?: number; dps?: number; bvps?: number; per?: number; pbv?: number; divYield?: number; epsHistory: number[] } {
  if (!raw || typeof raw !== "object") return { epsHistory: [] };
  const data = raw.ratios || raw;
  if (!Array.isArray(data)) return { epsHistory: [] };

  const valuationSection = data.find((s: any) => s?.section === "Valuation");
  if (!valuationSection || !Array.isArray(valuationSection.data)) return { epsHistory: [] };

  const getLatestValue = (label: string): number | undefined => {
    const item = valuationSection.data.find((d: any) => String(d?.label).toUpperCase() === label);
    if (!item || !Array.isArray(item.data) || item.data.length === 0) return undefined;
    // Sort by year descending, take most recent
    const sorted = [...item.data].sort((a: any, b: any) => String(b.year).localeCompare(String(a.year)));
    const v = Number(sorted[0]?.value);
    return isNaN(v) ? undefined : v;
  };

  const getSeries = (label: string): number[] => {
    const item = valuationSection.data.find((d: any) => String(d?.label).toUpperCase() === label);
    if (!item || !Array.isArray(item.data)) return [];
    return [...item.data]
      .sort((a: any, b: any) => String(a.year).localeCompare(String(b.year)))
      .map((p: any) => Number(p.value))
      .filter((v: number) => !isNaN(v));
  };

  const epsHistory = getSeries("EPS");

  return {
    eps: getLatestValue("EPS"),
    dps: getLatestValue("DPS"),
    bvps: getLatestValue("BVPS"),
    per: getLatestValue("PER"),
    pbv: getLatestValue("PBV"),
    divYield: getLatestValue("DIV YIELD"),
    epsHistory,
  };
}

function parseValuation(raw: any): ValuationData {
  if (!raw || typeof raw !== "object") return {};
  const v = raw.valuation || raw.data || raw;
  return {
    sectorPE: Number(v.sectorPE || v.sector_pe || v.industryPE || v.industry_pe) || undefined,
    sectorPB: Number(v.sectorPB || v.sector_pb || v.industryPB || v.industry_pb) || undefined,
  };
}

function parseRatios(raw: any): RatioData {
  if (!raw || typeof raw !== "object") return {};
  const r = raw.ratios || raw.data || raw;
  return {
    pe: Number(r.pe || r.PE || r.priceToEarnings) || undefined,
    pb: Number(r.pb || r.PB || r.priceToBook) || undefined,
    dividendYield: Number(r.dividendYield || r.dividend_yield || r.dy) || undefined,
  };
}
