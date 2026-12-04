// Task 134 — REAL signals for /api/signals, built from the prospective
// prediction store (PredictionHistory + PredictionRiskLevels) instead of
// the old hardcoded MOCK_SIGNALS. One signal per (symbol, horizon) at the
// latest data cutoff, aggregating the 5 classical models' BUY votes.
//
// Honesty note (kept in every explanation): the model registry's own
// verdict is that NO model has verified positive out-of-sample skill yet,
// so these are research/paper-tracking signals, not recommendations.
import { db } from "@/lib/db";
import type { Signal, TradeHorizon } from "./types";
import { getFundamental } from "./market-meta";
import { getLatestCompleteCutoff } from "./ph-signals";

const HORIZON_LABEL: Record<number, TradeHorizon> = { 5: "SWING", 10: "SWING", 21: "GROWTH" };

interface Agg {
  symbol: string;
  horizon: number;
  votes: number;
  modelsCount: number;
  models: string[];
  avgReturn: number;
  entry: number;
  sl: number;
  tp2: number;
  cutoff: string;
}

async function aggregate(): Promise<Agg[]> {
  // Task 164 — latest COMPLETE cutoff (a substantially complete prospective
  // run), not the naive MAX(dataCutoff): the GLM bridge writes a handful of
  // rows at newer cutoffs, which silently shrank this feed to scraps.
  const cutoff = await getLatestCompleteCutoff();
  if (!cutoff) return [];
  // Denominator for the agreement %: how many models predicted each
  // (symbol, horizon) at this cutoff at all (varies 5–25 — the old code
  // divided by a hard-coded 5 and could report >100% "confidence").
  const totals = await db.predictionHistory.groupBy({
    by: ["symbol", "horizon"],
    where: { dataCutoff: cutoff, kind: "prospective", horizon: { not: null } },
    _count: { _all: true },
  });
  const totalByKey = new Map(totals.map((t) => [`${t.symbol}|${t.horizon}`, t._count._all]));
  const buys = await db.predictionHistory.findMany({
    where: { dataCutoff: cutoff, signal: "BUY", kind: "prospective" },
    select: {
      id: true, symbol: true, modelId: true, predictedReturn: true,
      entryPrice: true, horizon: true,
    },
  });
  if (!buys.length) return [];
  const riskRows = await db.predictionRiskLevels.findMany({
    where: { predictionId: { in: buys.map((b) => b.id) } },
    select: { predictionId: true, entryReference: true, sl: true, tp2: true },
  });
  const riskByPred = new Map(riskRows.map((r) => [r.predictionId, r]));
  const groups = new Map<string, Agg & { returns: number[] }>();
  for (const b of buys) {
    const risk = riskByPred.get(b.id);
    if (!risk || !b.horizon) continue;
    const key = `${b.symbol}|${b.horizon}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        symbol: b.symbol, horizon: b.horizon, votes: 0,
        modelsCount: totalByKey.get(key) ?? 0, models: [],
        avgReturn: 0, returns: [], entry: risk.entryReference,
        sl: risk.sl, tp2: risk.tp2, cutoff,
      };
      groups.set(key, g);
    }
    g.votes += 1;
    g.models.push(b.modelId);
    if (typeof b.predictedReturn === "number") g.returns.push(b.predictedReturn);
  }
  const out: Agg[] = [];
  for (const g of groups.values()) {
    g.avgReturn = g.returns.length
      ? g.returns.reduce((s, v) => s + v, 0) / g.returns.length
      : 0;
    out.push(g);
  }
  // Strongest agreement first, then highest expected return.
  out.sort((a, b) => b.votes - a.votes || b.avgReturn - a.avgReturn);
  return out;
}

async function toSignal(g: Agg): Promise<Signal> {
  const fundamental = await getFundamental(g.symbol);
  const created = new Date(`${g.cutoff}T15:30:00+05:00`);
  const expires = new Date(created.getTime() + g.horizon * 24 * 3600 * 1000);
  const votePct = g.modelsCount > 0 ? Math.round((g.votes / g.modelsCount) * 100) : 0;
  return {
    id: `sig_${g.symbol}_${g.horizon}d_${g.cutoff}`,
    symbol: g.symbol,
    stockName: fundamental?.name ?? g.symbol,
    direction: "LONG",
    horizon: HORIZON_LABEL[g.horizon] ?? "SWING",
    entryPrice: Math.round(g.entry * 100) / 100,
    targetPrice: Math.round(g.tp2 * 100) / 100,
    stopLoss: Math.round(g.sl * 100) / 100,
    confidenceScore: votePct,
    setupScore: votePct,
    status: "ACTIVE",
    createdAt: created.toISOString(),
    expiresAt: expires.toISOString(),
    explanation: {
      summary: `${g.votes} of ${g.modelsCount} models (${g.models.join(", ")}) voted BUY on ${g.symbol} at the ${g.cutoff} close for a ${g.horizon}-session horizon. Levels are ATR-14 based (policy atr14-1.5-1-2-3). Research/paper-tracking only: no model on this platform has verified positive out-of-sample skill yet.`,
      technicalLayman: `Entry reference Rs ${g.entry.toFixed(2)} (the ${g.cutoff} close). Stop-loss Rs ${g.sl.toFixed(2)} and target Rs ${g.tp2.toFixed(2)} come from the stock's own 14-day average true range, so the levels scale with how much this stock normally moves.`,
      technicalTerms: [
        {
          term: "Model agreement",
          meaning: "How many independent models reached the same BUY conclusion on the same data.",
          current: `${g.votes}/${g.modelsCount} models BUY`,
          impact: votePct >= 60 ? "Stronger agreement" : "Mixed agreement — treat with caution",
        },
        {
          term: "ATR-14 risk levels",
          meaning: "Stop and target distances derived from the average daily price range over the last 14 sessions.",
          current: `SL ${g.sl.toFixed(2)} · TP2 ${g.tp2.toFixed(2)}`,
          impact: "Risk is sized to the stock's own volatility",
        },
      ],
      fundamentalLayman: "This signal is generated by price/volume ML models; it does not incorporate a fundamental valuation view.",
      fundamentalFactors: [
        { label: "Models voting BUY", value: `${g.votes}/${g.modelsCount}`, impact: votePct >= 50 ? "positive" : "neutral" },
        { label: "Average predicted return", value: `${(g.avgReturn * 100).toFixed(1)}%`, impact: g.avgReturn > 0 ? "positive" : "neutral" },
      ],
      newsLayman: "No news component is used by these models.",
      newsItems: [],
      actionLayman: "Paper-tracked automatically by the platform's prospective paper-trading system; not a recommendation to buy.",
      riskFactors: [
        "No model has verified positive out-of-sample skill yet (registry verdict).",
        "Signals are generated from end-of-day data and judged on the delayed intraday snapshot path.",
      ],
    },
  };
}

export async function buildDbSignals(limit = 50): Promise<Signal[]> {
  const aggs = (await aggregate()).slice(0, limit);
  return Promise.all(aggs.map(toSignal));
}

export async function getDbSignalById(id: string): Promise<Signal | null> {
  const m = id.match(/^sig_([A-Z0-9-]+)_(\d+)d_(\d{4}-\d{2}-\d{2})$/);
  if (!m) return null;
  const [, symbol, horizonS, cutoff] = m;
  const aggs = await aggregate();
  const g = aggs.find(
    (a) => a.symbol === symbol && a.horizon === Number(horizonS) && a.cutoff === cutoff
  );
  return g ? toSignal(g) : null;
}
