// Task 136 — Golden Cross 7/30 as a first-class paper-trading strategy.
//
// The Task 110 golden-cross engine stays research_only for backtests.
// This generator turns the SAME rule into prospective signals inside the
// standard prediction store, so the strategy is judged by the identical
// machinery as the ML models: ATR-14 risk levels (compute_risk_levels.ts)
// → prospective lifecycle (3 exit strategies, real cost model) → outcomes.
//
// Definition (event-only, no state flooding):
//   BUY when SMA(7) crosses ABOVE SMA(30) at the latest session close
//   (previous session SMA7 <= SMA30). One signal per cross event.
// Horizon 21 sessions — a trend trade, judged on the standard exits.
// SL/TP therefore come from the platform ATR policy (SL 1.5×ATR,
// TP 1/2/3×ATR) — identical to every ML model, so results are directly
// comparable. A death-cross exit is NOT part of v1 (the lifecycle has no
// signal-based exits); that is a deliberate, documented limitation.
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { db } from "@/lib/db";
import { smaSeries, GC_STRATEGY_ID } from "@/lib/latent/golden-cross";

const MODEL_ID = "GoldenCross-7/30";
const HORIZON = 21;

async function main() {
  const manifestPath = path.join(
    process.cwd(),
    "data/backtest_reports/runs/liquid_all_20261202/manifest.json"
  );
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf-8"));
  const symbols: string[] = manifest.universe?.symbols ?? manifest.symbols ?? [];
  if (!symbols.length) throw new Error("manifest has no symbols");

  let created = 0;
  let crosses = 0;
  const crossSymbols: string[] = [];
  for (const symbol of symbols) {
    const bars = await db.ohlcvBar.findMany({
      where: { symbol },
      orderBy: { date: "desc" },
      take: 45,
      select: { date: true, close: true },
    });
    if (bars.length < 32) continue;
    const asc = [...bars].reverse();
    const closes = asc.map((b) => b.close);
    const ma7 = smaSeries(closes, 7);
    const ma30 = smaSeries(closes, 30);
    const n = closes.length;
    const [p7, p30, c7, c30] = [ma7[n - 2], ma30[n - 2], ma7[n - 1], ma30[n - 1]];
    if (p7 == null || p30 == null || c7 == null || c30 == null) continue;
    const crossedUp = p7 <= p30 && c7 > c30;
    if (!crossedUp) continue;
    crosses++;
    crossSymbols.push(symbol);
    const cutoff = asc[n - 1].date;
    const dedupKey = `${symbol}|${MODEL_ID}|${HORIZON}|${cutoff}`;
    const id = "gc_" + createHash("sha1").update(dedupKey).digest("hex").slice(0, 24);
    const existing = await db.predictionHistory.findUnique({ where: { dedupKey } });
    if (existing) continue;
    await db.predictionHistory.create({
      data: {
        id, dedupKey, symbol, modelId: MODEL_ID,
        modelVersion: GC_STRATEGY_ID,
        predictionTs: new Date(`${cutoff}T15:30:00+05:00`).toISOString(),
        signal: "BUY",
        predictedReturn: (c7 - c30) / c30, // SMA spread as a strength proxy
        predictedProb: null,
        confidenceType: "rule",
        entryPrice: closes[n - 1],
        horizon: HORIZON, dataCutoff: cutoff, kind: "prospective",
      },
    });
    created++;
  }
  console.log(`golden-cross signals: ${crosses} crosses at latest cutoff, ${created} new predictions (${MODEL_ID})`);
  if (crossSymbols.length) console.log("crosses:", crossSymbols.join(", "));
  await db.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
