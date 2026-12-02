// Task 137 — ML × Golden-Cross trend filter (the "opinion" variant).
//
// Rationale: the classical ML models vote BUY liberally and have no
// verified edge on their own. The Golden Cross 7/30's most promising use
// is not as a standalone money-maker (its Nov-2026 research backtest was
// negative after costs) but as a TREND GATE on those votes:
//
//   signal BUY for a symbol at the latest cutoff iff
//     (a) at least 3 of the 5 classical ML models voted BUY (horizon 21)
//         at that cutoff, AND
//     (b) the symbol is in a bullish golden-cross STATE at the cutoff
//         (SMA7 > SMA30) — i.e. the short trend agrees with the models.
//
// The filtered set is written to PredictionHistory as modelId
// "MLxGC-Filter" so the standard ATR risk levels + lifecycle judge it in
// the same book, directly comparable against (i) each raw ML model and
// (ii) the standalone GoldenCross-7/30 strategy (Task 136). If the gate
// adds nothing, the comparison will show that too — that is the point.
import { createHash } from "crypto";
import { db } from "@/lib/db";
import { smaSeries } from "@/lib/latent/golden-cross";

const MODEL_ID = "MLxGC-Filter";
const VERSION = "ml_majority3+gc_state_v1";
const HORIZON = 21;
const ML_MODELS = ["CatBoost", "LightGBM", "Random Forest", "Ridge Regression", "XGBoost"];
const MIN_VOTES = 3;

async function main() {
  const latest = await db.predictionHistory.findFirst({
    orderBy: { dataCutoff: "desc" },
    select: { dataCutoff: true },
  });
  const cutoff = latest?.dataCutoff;
  if (!cutoff) throw new Error("no predictions in store");

  const buys = await db.predictionHistory.findMany({
    where: {
      dataCutoff: cutoff, signal: "BUY", horizon: HORIZON,
      modelId: { in: ML_MODELS },
    },
    select: { symbol: true, modelId: true, predictedReturn: true, entryPrice: true },
  });
  const bySymbol = new Map<string, { votes: number; rets: number[]; entry: number }>();
  for (const b of buys) {
    let g = bySymbol.get(b.symbol);
    if (!g) { g = { votes: 0, rets: [], entry: b.entryPrice ?? 0 }; bySymbol.set(b.symbol, g); }
    g.votes++;
    if (typeof b.predictedReturn === "number") g.rets.push(b.predictedReturn);
  }

  let passed = 0;
  let created = 0;
  const passedSymbols: string[] = [];
  for (const [symbol, g] of bySymbol) {
    if (g.votes < MIN_VOTES) continue;
    const bars = await db.ohlcvBar.findMany({
      where: { symbol, date: { lte: cutoff } },
      orderBy: { date: "desc" },
      take: 35,
      select: { date: true, close: true },
    });
    if (bars.length < 31) continue;
    const asc = [...bars].reverse();
    const closes = asc.map((b) => b.close);
    const ma7 = smaSeries(closes, 7);
    const ma30 = smaSeries(closes, 30);
    const n = closes.length;
    const c7 = ma7[n - 1], c30 = ma30[n - 1];
    if (c7 == null || c30 == null || !(c7 > c30)) continue; // trend gate
    passed++;
    passedSymbols.push(symbol);
    const dedupKey = `${symbol}|${MODEL_ID}|${HORIZON}|${cutoff}`;
    const existing = await db.predictionHistory.findUnique({ where: { dedupKey } });
    if (existing) continue;
    const avgRet = g.rets.length ? g.rets.reduce((s, v) => s + v, 0) / g.rets.length : null;
    await db.predictionHistory.create({
      data: {
        id: "gcf_" + createHash("sha1").update(dedupKey).digest("hex").slice(0, 24),
        dedupKey, symbol, modelId: MODEL_ID, modelVersion: VERSION,
        predictionTs: new Date(`${cutoff}T15:30:00+05:00`).toISOString(),
        signal: "BUY", predictedReturn: avgRet, predictedProb: null,
        confidenceType: "rule+ensemble",
        entryPrice: g.entry || closes[n - 1],
        horizon: HORIZON, dataCutoff: cutoff, kind: "prospective",
      },
    });
    created++;
  }
  console.log(`gc trend filter @ ${cutoff}: ${bySymbol.size} symbols with >=1 BUY vote, ${passed} pass majority>=${MIN_VOTES} + SMA7>SMA30, ${created} new predictions (${MODEL_ID})`);
  if (passedSymbols.length) console.log("passed:", passedSymbols.slice(0, 40).join(", ") + (passedSymbols.length > 40 ? ` … (+${passedSymbols.length - 40})` : ""));
  await db.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
