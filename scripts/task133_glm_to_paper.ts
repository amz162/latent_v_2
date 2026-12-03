/**
 * Task 133 — GLM-4.6 -> prospective paper-trading bridge.
 *
 * Until now GLM-4.6 decisions lived only in the append-only file store
 * (data/backtest_reports/task112/llm_signal_history) with researchStatus
 * "research_only" and were NEVER converted into paper trades, so no GLM
 * paper performance could ever accumulate. This bridge closes that gap
 * WITHOUT touching the frozen lifecycle: every REAL GLM-4.6 decision whose
 * final (post-gate) decision is BUY is mirrored into PredictionHistory
 * (modelId "GLM-4.6", horizon 21 — the platform's standard forward window)
 * together with its deterministic PredictionRiskLevels row (the levels the
 * GLM risk-reward engine itself computed: ATR14 policy atr14-1.5-1-2-3,
 * task77-v1). The existing prospective lifecycle then creates, fills and
 * matures the 3 strategy paper trades exactly as it does for classical-ML
 * BUY predictions. GLM trades stay attributable via modelId "GLM-4.6".
 *
 * Idempotent: dedupKey SYMBOL|GLM-4.6|21|dataCutoff; duplicate decisions
 * for the same symbol+cutoff (retries) are converted once.
 * barsUsed is the ATR policy window (15) used by risk-levels.ts.
 *
 * Usage: bun scripts/task133_glm_to_paper.ts
 */
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient({ log: ["error"] });
const STORE = path.join(process.cwd(), "data/backtest_reports/task112/llm_signal_history");
const HORIZON = 21;

async function main() {
  const files = fs.readdirSync(STORE).filter((f) => f.endsWith(".json")).sort();
  const seen = new Set<string>();
  let converted = 0, skippedDup = 0, skippedExisting = 0;

  for (const f of files) {
    let d: any;
    try { d = JSON.parse(fs.readFileSync(path.join(STORE, f), "utf8")); } catch { continue; }
    // Task 150: accept BOTH record dialects. Task-112 shape carries
    // recordType + decision; the runner's current Task-111 shape omits
    // recordType (derived REAL unless mockRecord, mirroring
    // signal-history.ts recordTypeOf) and carries the decision in
    // finalSignal. Without this, real BUY decisions (e.g. AABS,
    // 2026-12-03) were silently skipped by the bridge.
    const recType = d.recordType ?? (d.mockRecord ? "MOCK_PIPELINE_CHECK" : "REAL_LLM_DECISION");
    if (recType !== "REAL_LLM_DECISION" || d.provider !== "zai" || d.model !== "glm-4.6") continue;
    const decision = d.decision ?? d.finalSignal;
    if (decision !== "BUY") continue;
    const rr = d.riskReward;
    if (!rr || rr.risk_reward_status !== "available" || !rr.targets) continue;

    const key = `${d.symbol}|GLM-4.6|${HORIZON}|${d.dataCutoff}`;
    if (seen.has(key)) { skippedDup++; continue; }
    seen.add(key);

    const existing = await db.predictionHistory.findUnique({ where: { dedupKey: key } });
    if (existing) { skippedExisting++; continue; }

    const id = "glm_" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 24);
    await db.predictionHistory.create({
      data: {
        id, dedupKey: key, symbol: d.symbol, modelId: "GLM-4.6",
        modelVersion: "glm-4.6-task111", predictionTs: d.decisionTimestamp,
        signal: "BUY", predictedReturn: null,
        predictedProb: d.calibratedNetPositiveProbability ?? null,
        confidenceType: "heuristic", entryPrice: rr.entryReference,
        horizon: HORIZON, dataCutoff: d.dataCutoff, kind: "prospective",
      },
    });
    const entry = rr.entryReference;
    await db.predictionRiskLevels.create({
      data: {
        id: "glmrl_" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 24),
        predictionId: id, riskPolicyId: rr.riskPolicyId, riskPolicyVersion: rr.riskPolicyVersion,
        effectiveCutoff: d.dataCutoff, entryReference: entry, atr14: rr.atr14,
        slDistance: entry - rr.stopLoss, tp1Distance: rr.targets.tp1 - entry,
        tp2Distance: rr.targets.tp2 - entry, tp3Distance: rr.targets.tp3 - entry,
        sl: rr.stopLoss, tp1: rr.targets.tp1, tp2: rr.targets.tp2, tp3: rr.targets.tp3,
        direction: "BUY", barsUsed: 15,
      },
    });
    converted++;
    console.log(`converted: ${d.symbol} cutoff=${d.dataCutoff} entry=${entry} sl=${rr.stopLoss.toFixed(2)} tp3=${rr.targets.tp3.toFixed(2)}`);
  }
  console.log(`GLM->paper bridge: converted=${converted} duplicate_decisions_skipped=${skippedDup} already_present=${skippedExisting}`);
  await db.$disconnect();
}

main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
