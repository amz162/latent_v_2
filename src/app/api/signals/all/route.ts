import { NextResponse } from "next/server";
import { cacheGetJSON, cacheSetJSON } from "@/lib/latent/cache";
import {
  type ModelPrediction,
  majorityVoteEnsemble,
  probabilityWeightedEnsemble,
  tierWeightedEnsemble,
  computeFinalConsensus,
} from "@/lib/latent/ensemble";
import {
  batchGetLiveQuotes,
  evaluateOutcome,
  type SignalOutcome,
} from "@/lib/latent/liveQuote";
import { loadPhUniverse } from "@/lib/latent/ph-signals";
import { guardUser } from "@/lib/latent/access-control";

// Batch signals endpoint — Task 164 SOURCE FIX.
// This used to iterate the frozen v1 artifact data/ml_predictions_multi.json
// (trained 2026-10-23) and enforce the strict R:R ≥ 1:2 gate the user
// withdrew in Task 148. It now builds the SAME per-symbol consensus as
// /api/ai-model-signals/[symbol] from the live prospective store
// (PredictionHistory + PredictionRiskLevels at the latest COMPLETE cutoff,
// horizon 21, via ph-signals), returns BUY/SELL consensus signals with
// their ATR levels, and sorts by R:R descending — R:R is shown for
// information only, never used as a gate (Task 148 policy).
//
// This endpoint feeds the Dashboard's "active signals" count, the
// SignalSection grid and the Tracker's signal history, so all three agree.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CACHE_KEY = "signals:all";

export interface StockSignalSummary {
  symbol: string;
  stockName: string;
  signal: "BUY" | "SELL";
  direction: "LONG" | "SHORT";
  confidence: number;
  currentPrice: number;
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskReward: number; // |tp3 - entry| / |entry - sl| (informational)
  avgReturn: number;
  livePrice: number | null;
  outcome: SignalOutcome;
  pnlPct: number;
  ensembleBuyCount: number;
  ensembleSellCount: number;
  ensembleHoldCount: number;
  modelBuyCount: number;
  modelSellCount: number;
  modelHoldCount: number;
}

function computeRiskReward(entry: number, tp3: number, sl: number): number {
  const reward = Math.abs(tp3 - entry);
  const risk = Math.abs(entry - sl);
  if (risk <= 0) return 0;
  return reward / risk;
}

async function buildSignalList(): Promise<{ signals: StockSignalSummary[]; cutoff: string | null; scanned: number }> {
  const universe = await loadPhUniverse(21);
  if (!universe) return { signals: [], cutoff: null, scanned: 0 };

  const out: StockSignalSummary[] = [];
  for (const symbol of universe.symbols) {
    const predictions: ModelPrediction[] = universe.bySymbol.get(symbol) ?? [];
    if (!predictions.length) continue;

    const ensembles = [
      majorityVoteEnsemble(predictions),
      probabilityWeightedEnsemble(predictions),
      tierWeightedEnsemble(predictions),
    ];
    const fc = computeFinalConsensus(ensembles);
    if (!fc) continue;
    if (fc.signal !== "BUY" && fc.signal !== "SELL") continue;

    const entry = typeof fc.entry === "number" ? fc.entry : 0;
    const sl = typeof fc.sl === "number" ? fc.sl : 0;
    const tp1 = typeof fc.tp1 === "number" ? fc.tp1 : 0;
    const tp2 = typeof fc.tp2 === "number" ? fc.tp2 : 0;
    const tp3 = typeof fc.tp3 === "number" ? fc.tp3 : 0;
    if (entry <= 0 || sl <= 0 || tp3 <= 0) continue;

    const rr = computeRiskReward(entry, tp3, sl);
    const currentPrice = universe.closeBySymbol.get(symbol) ?? entry;

    const avgReturns = predictions
      .filter((p) => p.trained && typeof p.avgReturn === "number")
      .map((p) => p.avgReturn as number);
    const avgReturn =
      avgReturns.length > 0 ? avgReturns.reduce((s, v) => s + v, 0) / avgReturns.length : 0;

    const trainedPredictions = predictions.filter((p) => p.trained && p.signal);
    out.push({
      symbol,
      stockName: symbol, // client resolves full name via StockSearch/companies API
      signal: fc.signal as "BUY" | "SELL",
      direction: fc.direction === "SHORT" ? "SHORT" : "LONG",
      confidence: fc.confidence,
      currentPrice,
      entry,
      sl,
      tp1,
      tp2,
      tp3,
      riskReward: rr,
      avgReturn,
      livePrice: null,
      outcome: "ACTIVE" as SignalOutcome,
      pnlPct: 0,
      ensembleBuyCount: ensembles.filter((e) => e.signal === "BUY").length,
      ensembleSellCount: ensembles.filter((e) => e.signal === "SELL").length,
      ensembleHoldCount: ensembles.filter((e) => e.signal === "HOLD").length,
      modelBuyCount: trainedPredictions.filter((p) => p.signal === "BUY").length,
      modelSellCount: trainedPredictions.filter((p) => p.signal === "SELL").length,
      modelHoldCount: trainedPredictions.filter((p) => p.signal === "HOLD").length,
    });
  }

  out.sort((a, b) => b.riskReward - a.riskReward);
  return { signals: out, cutoff: universe.cutoff, scanned: universe.symbols.length };
}

export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.dashboard");
  if (__g) return __g;
  const start = Date.now();

  const url = new URL(req.url);
  const refresh = url.searchParams.get("refresh") === "1";
  if (!refresh) {
    const cached = await cacheGetJSON<{ signals: StockSignalSummary[]; generatedAt: string }>(CACHE_KEY);
    if (cached) {
      return NextResponse.json({
        ...cached,
        cached: true,
        latencyMs: Date.now() - start,
      });
    }
  }

  const { signals, cutoff, scanned } = await buildSignalList();

  // LIVE overlay: batch-fetch latest prices (DB-first via liveQuote —
  // IntradaySnapshot board feed) and evaluate TP/SL outcome per signal.
  try {
    const quoteMap = await batchGetLiveQuotes(
      signals.map((s) => s.symbol),
      25
    );
    for (const s of signals) {
      const live = quoteMap.get(s.symbol) ?? null;
      s.livePrice = live;
      if (live != null) {
        s.currentPrice = live;
        const ev = evaluateOutcome({
          signal: s.signal,
          entry: s.entry,
          sl: s.sl,
          tp1: s.tp1,
          tp2: s.tp2,
          tp3: s.tp3,
          livePrice: live,
        });
        s.outcome = ev.outcome;
        s.pnlPct = ev.pnlPct;
      }
    }
  } catch {
    // live overlay is best-effort — leave snapshot currentPrice + ACTIVE outcome
  }

  const resp = {
    signals,
    count: signals.length,
    buyCount: signals.filter((s) => s.signal === "BUY").length,
    sellCount: signals.filter((s) => s.signal === "SELL").length,
    minRiskReward: 0, // Task 148: no R:R gate — shown for information only
    generatedAt: cutoff ? `${cutoff}T15:30:00+05:00` : new Date().toISOString(),
    dataCutoff: cutoff,
    stocksScanned: scanned,
    method: "predictionHistoryConsensus",
    ensemblesConsidered: [
      "Majority Vote",
      "Probability-Weighted",
      "Tier-Weighted",
    ],
  };

  await cacheSetJSON(CACHE_KEY, resp, 120);
  return NextResponse.json({ ...resp, cached: false, latencyMs: Date.now() - start });
}
