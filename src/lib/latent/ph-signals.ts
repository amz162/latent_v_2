// Task 164 — PredictionHistory-backed signal source (single source of truth
// for the Signals tab, the AI Model Signals tab and the batch consensus
// endpoint). Before this module those surfaces read the frozen v1 artifact
// data/ml_predictions_multi.json (trained 2026-10-23) or picked the naive
// latest dataCutoff — which, after the GLM bridge started writing scraps,
// was a 10-row stub (2026-12-03) instead of the last complete run.
//
// Conventions (aligned with /api/stock-verdicts, Task 146):
//   * "Latest cutoff" = latest dataCutoff with a substantially complete
//     prospective run (COUNT(*) > 1000), NOT the naive MAX(dataCutoff).
//   * Levels (entry/SL/TP1/2/3) come from PredictionRiskLevels under the
//     frozen ATR-14 policy (atr14-1.5-1-2-3).
//   * predictedProb is NULL in the store, so per-model "confidence" here is
//     the relative-strength percentile of |predictedReturn| within the
//     model's own universe at that cutoff — the same labelled basis the
//     AI Verdicts tab uses. It is NOT a win probability.
import { db } from "@/lib/db";
import { ALL_MODELS, type ModelPrediction, type Tier } from "./ensemble";

export async function getLatestCompleteCutoff(minRows = 1000): Promise<string | null> {
  const rows = await db.$queryRaw<{ dataCutoff: string }[]>`
    SELECT dataCutoff FROM PredictionHistory
    WHERE dataCutoff IS NOT NULL
    GROUP BY dataCutoff
    HAVING COUNT(*) > ${minRows}
    ORDER BY dataCutoff DESC
    LIMIT 1`;
  return rows[0]?.dataCutoff ?? null;
}

const META_BY_NAME = new Map(ALL_MODELS.map((m) => [m.name, m]));
const TIER_LABEL = new Map<Tier, string>();
for (const m of ALL_MODELS) if (!TIER_LABEL.has(m.tier)) TIER_LABEL.set(m.tier, m.tierLabel);

function metaFor(modelId: string): { name: string; tier: Tier; tierLabel: string; category: string } {
  const known = META_BY_NAME.get(modelId);
  if (known) return known;
  if (modelId.endsWith("(Task79)"))
    return { name: modelId, tier: "TIER_CL", tierLabel: TIER_LABEL.get("TIER_CL") ?? "Classical", category: "Classical ML (Task 79 suite)" };
  if (modelId === "GoldenCross-7/30" || modelId === "MLxGC-Filter")
    return { name: modelId, tier: "TIER_4", tierLabel: TIER_LABEL.get("TIER_4") ?? "Strategies", category: "Trend strategy / filter" };
  if (modelId === "GLM-4.6")
    return { name: modelId, tier: "TIER_4", tierLabel: TIER_LABEL.get("TIER_4") ?? "Strategies", category: "LLM research signal (GLM-4.6)" };
  return { name: modelId, tier: "TIER_3", tierLabel: TIER_LABEL.get("TIER_3") ?? "Classical ML", category: "Prospective model" };
}

export interface PhUniverse {
  cutoff: string;
  horizon: number;
  symbols: string[];
  bySymbol: Map<string, ModelPrediction[]>;
  closeBySymbol: Map<string, number>;
}

/** Load every prospective prediction at the latest complete cutoff for one
 *  horizon, with risk levels and per-model percentile confidence attached. */
export async function loadPhUniverse(horizon = 21): Promise<PhUniverse | null> {
  const cutoff = await getLatestCompleteCutoff();
  if (!cutoff) return null;

  const rows = await db.predictionHistory.findMany({
    where: { dataCutoff: cutoff, horizon, kind: "prospective" },
    select: {
      id: true, symbol: true, modelId: true, signal: true,
      predictedReturn: true, entryPrice: true,
    },
  });
  if (!rows.length) return null;

  const riskRows = await db.predictionRiskLevels.findMany({
    where: { predictionId: { in: rows.map((r) => r.id) } },
    select: { predictionId: true, entryReference: true, sl: true, tp1: true, tp2: true, tp3: true },
  });
  const riskByPred = new Map(riskRows.map((r) => [r.predictionId, r]));

  // Latest close per symbol (one query).
  const closeRows = await db.$queryRaw<{ symbol: string; close: number }[]>`
    SELECT symbol, close FROM OhlcvBar
    WHERE (symbol, date) IN (SELECT symbol, MAX(date) FROM OhlcvBar GROUP BY symbol)`;
  const closeBySymbol = new Map(closeRows.map((r) => [r.symbol, r.close]));

  // Percentile of |predictedReturn| within each model's own universe.
  const byModel = new Map<string, number[]>();
  for (const r of rows) {
    if (typeof r.predictedReturn !== "number") continue;
    const arr = byModel.get(r.modelId) ?? [];
    arr.push(Math.abs(r.predictedReturn));
    byModel.set(r.modelId, arr);
  }
  for (const arr of byModel.values()) arr.sort((a, b) => a - b);
  const percentile = (modelId: string, v: number | null): number | undefined => {
    if (v == null) return undefined;
    const arr = byModel.get(modelId);
    if (!arr || arr.length < 2) return undefined;
    const target = Math.abs(v);
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= target) lo = mid + 1; else hi = mid; }
    return Math.round((lo / arr.length) * 100);
  };

  const bySymbol = new Map<string, ModelPrediction[]>();
  for (const r of rows) {
    const risk = riskByPred.get(r.id);
    const entry = risk?.entryReference ?? r.entryPrice ?? undefined;
    const pred: ModelPrediction = {
      ...metaFor(r.modelId),
      trained: true,
      direction: r.signal === "SELL" ? "SHORT" : "LONG",
      signal: (r.signal === "BUY" || r.signal === "SELL" ? r.signal : "HOLD") as ModelPrediction["signal"],
      confidence: percentile(r.modelId, r.predictedReturn),
      currentPrice: closeBySymbol.get(r.symbol),
      entry: entry ?? undefined,
      sl: risk?.sl ?? undefined,
      tp1: risk?.tp1 ?? undefined,
      tp2: risk?.tp2 ?? undefined,
      tp3: risk?.tp3 ?? undefined,
      avgReturn: r.predictedReturn ?? undefined,
    };
    const arr = bySymbol.get(r.symbol) ?? [];
    arr.push(pred);
    bySymbol.set(r.symbol, arr);
  }

  return { cutoff, horizon, symbols: [...bySymbol.keys()], bySymbol, closeBySymbol };
}
