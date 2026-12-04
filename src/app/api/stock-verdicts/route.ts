import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { db } from "@/lib/db";
import { guardUser, getAuthContext } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

/**
 * GET /api/stock-verdicts?symbol=OGDC&horizon=21 (Task 146)
 *
 * The "AI Verdicts" tab: for ONE selected stock, every model's call in
 * one place — BUY / SELL / HOLD / NO_TRADE — with the trade plan (entry,
 * SL, TP1-3), the reward:risk of each target, and a confidence score.
 *
 * Rules (nothing fabricated):
 *  - The verdict IS the model's own signal (BUY / SELL / HOLD) — the
 *    previous ATR policy applies as-is: when PredictionRiskLevels exist
 *    for the prediction, the trade plan (entry, SL, TP1-3) is attached
 *    with each target's R:R shown for information. There is NO R:R gate
 *    (the strict 1:2 gate of the first version was removed on the user's
 *    instruction, 3 Dec 2026); a BUY/SELL without levels keeps its
 *    verdict and simply shows no plan.
 *  - Confidence: real probability for probability classifiers
 *    (tier1_clf_prob_centered stores p-0.5 as predictedReturn); for all
 *    other models a RELATIVE strength score — the percentile of
 *    |predictedReturn| within that model's own predictions at the same
 *    cutoff + horizon. The basis is returned per row and labelled in UI.
 *  - Points 3/4/5 of the prediction roadmap are built in: intraday
 *    order-flow + company announcements as evidence (3), a deterministic
 *    consensus "judge" plus the real GLM-4.6 decision when one exists
 *    for the symbol (4), and the market regime from KSE-100 trend +
 *    policy-rate direction (5).
 */

function sma(values: number[], n: number): number | null {
  if (values.length < n) return null;
  const slice = values.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / n;
}

export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.dashboard");
  if (__g) return __g;

  // Task 153 — Free plan: 3 verdict lookups per day (atomic counter, the
  // same INSERT-OR-IGNORE + conditional-UPDATE pattern as
  // consumeDailyAllowance). Pro / Pro+ are unlimited.
  // Task 163 — each verdict_topup redeemed with points today adds +5
  // to the allowance: limit = 3 + 5 × (today's spend rows whose ref
  // starts with "verdict_topup", on the profile's points actor id).
  const __ctx = await getAuthContext(req as never).catch(() => null);
  if (__ctx && __ctx.kind === "user") {
    const __acc = await db.profileAccess.findUnique({ where: { profileId: __ctx.profileId } });
    if ((__acc?.planKey ?? "BASIC") === "BASIC") {
      const __day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
      const __dayStart = new Date(`${__day}T00:00:00+05:00`);
      const __topups = await db.pointsLedger.count({
        where: {
          actorId: `profile:${__ctx.profileId}`,
          kind: "spend",
          ref: { startsWith: "verdict_topup" },
          createdAt: { gte: __dayStart },
        },
      }).catch(() => 0);
      const __limit = 3 + 5 * __topups;
      await db.$executeRawUnsafe(
        `INSERT OR IGNORE INTO "UserUsage" ("id","profileId","day","kind","count") VALUES (?,?,?,'verdict_view',0)`,
        crypto.randomUUID(), __ctx.profileId, __day
      );
      const __updated = await db.$executeRawUnsafe(
        `UPDATE "UserUsage" SET "count"="count"+1 WHERE "profileId"=? AND "day"=? AND "kind"='verdict_view' AND "count" < ?`,
        __ctx.profileId, __day, __limit
      );
      if (__updated === 0) {
        return NextResponse.json(
          { error: "plan_limit", upgrade: true, message: "Free plan mein roz sirf 3 stocks ke verdicts milte hain. Pro plan mein baghair limit." },
          { status: 403 }
        );
      }
    }
  }
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") || "").toUpperCase().trim();
  const horizon = [5, 10, 21].includes(Number(url.searchParams.get("horizon")))
    ? Number(url.searchParams.get("horizon"))
    : 21;
  if (!symbol) {
    return NextResponse.json({ error: "symbol is required" }, { status: 400 });
  }

  try {
    // Latest cutoff with a substantially complete prediction run
    // (guards against a half-finished nightly cycle).
    const cutoffRows = await db.$queryRaw<{ dataCutoff: string; c: bigint }[]>`
      SELECT dataCutoff, COUNT(*) AS c FROM PredictionHistory
      WHERE dataCutoff IS NOT NULL GROUP BY dataCutoff
      HAVING COUNT(*) > 1000 ORDER BY dataCutoff DESC LIMIT 1`;
    const cutoff = cutoffRows[0]?.dataCutoff;
    if (!cutoff) {
      return NextResponse.json({ error: "no prediction run available" }, { status: 503 });
    }

    // This symbol's predictions at the horizon + everyone's, for the
    // per-model relative-confidence percentiles.
    const [mine, universe] = await Promise.all([
      db.predictionHistory.findMany({
        where: { symbol, dataCutoff: cutoff, horizon },
        orderBy: { modelId: "asc" },
      }),
      db.predictionHistory.findMany({
        where: { dataCutoff: cutoff, horizon },
        select: { modelId: true, predictedReturn: true },
      }),
    ]);
    if (mine.length === 0) {
      return NextResponse.json({
        symbol, cutoff, horizon, models: [],
        note: "Is stock ke liye is cutoff par koi prediction nahi hai.",
      });
    }

    const byModel = new Map<string, number[]>();
    for (const r of universe) {
      if (r.predictedReturn == null) continue;
      const arr = byModel.get(r.modelId) || [];
      arr.push(Math.abs(r.predictedReturn));
      byModel.set(r.modelId, arr);
    }
    for (const arr of byModel.values()) arr.sort((a, b) => a - b);

    const predIds = mine.map((p) => p.id);
    const levels = await db.predictionRiskLevels.findMany({
      where: { predictionId: { in: predIds } },
    });
    const levelByPred = new Map(levels.map((l) => [l.predictionId, l]));

    const models = mine.map((p) => {
      const lvl = levelByPred.get(p.id) || null;
      let confidence: number | null = null;
      let confidenceBasis: "probability" | "relative" | null = null;
      if (p.modelVersion === "tier1_clf_prob_centered" && p.predictedReturn != null) {
        const prob = Math.min(0.99, Math.max(0.01, p.predictedReturn + 0.5));
        confidence = Math.round(Math.max(prob, 1 - prob) * 100);
        confidenceBasis = "probability";
      } else if (p.predictedReturn != null) {
        const arr = byModel.get(p.modelId) || [];
        if (arr.length > 10) {
          const v = Math.abs(p.predictedReturn);
          let lo = 0;
          while (lo < arr.length && arr[lo] < v) lo++;
          confidence = Math.round((lo / arr.length) * 100);
          confidenceBasis = "relative";
        }
      }

      const verdict = p.signal;
      let verdictReason: string | null = null;
      let plan: any = null;
      if (p.signal === "BUY" || p.signal === "SELL") {
        if (!lvl) {
          verdictReason = "Risk levels maujood nahi — is prediction ke liye SL/TP plan nahi bana.";
        } else {
          const risk = Math.abs(lvl.entryReference - lvl.sl);
          const rr = (tp: number) => (risk > 0 ? Math.abs(tp - lvl.entryReference) / risk : 0);
          plan = {
            entry: lvl.entryReference, sl: lvl.sl,
            tp1: lvl.tp1, tp2: lvl.tp2, tp3: lvl.tp3,
            rr1: +rr(lvl.tp1).toFixed(2), rr2: +rr(lvl.tp2).toFixed(2), rr3: +rr(lvl.tp3).toFixed(2),
          };
        }
      }
      return {
        modelId: p.modelId,
        modelVersion: p.modelVersion,
        signal: p.signal,
        verdict,
        verdictReason,
        predictedReturn: p.predictedReturn,
        confidence,
        confidenceBasis,
        plan,
      };
    });

    // Consensus judge (deterministic): the verdict carrying the largest
    // confidence-weighted share of the models — NOT a bare directional
    // tilt (3 confident BUYs must not outvote 20 HOLDs). The directional
    // tilt is still returned as consensusScore for context.
    let wSum = 0, wDir = 0;
    const counts = { BUY: 0, SELL: 0, HOLD: 0, NO_TRADE: 0 };
    const wShare = { BUY: 0, SELL: 0, HOLD: 0, NO_TRADE: 0 };
    for (const m of models) {
      counts[m.verdict as keyof typeof counts]++;
      const dir = m.verdict === "BUY" ? 1 : m.verdict === "SELL" ? -1 : 0;
      const w = (m.confidence ?? 40) / 100;
      wSum += w;
      wDir += w * dir;
      wShare[m.verdict as keyof typeof wShare] += w;
    }
    const score = wSum > 0 ? wDir / wSum : 0;
    const consensus = (Object.entries(wShare).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "NO_TRADE") as string;

    // Golden-cross trend state for this symbol (the Task 137 gate).
    const bars = await db.ohlcvBar.findMany({
      where: { symbol, date: { lte: cutoff } },
      orderBy: { date: "desc" },
      take: 60,
      select: { close: true },
    });
    const closes = bars.map((b) => b.close).reverse();
    const s7 = sma(closes, 7), s30 = sma(closes, 30);
    const trend =
      s7 != null && s30 != null
        ? { state: s7 > s30 ? "bullish" : "bearish", sma7: +s7.toFixed(2), sma30: +s30.toFixed(2) }
        : null;

    // Regime (point 5): KSE-100 trend + policy-rate direction.
    const idx = await db.indexBar.findMany({
      where: { symbol: "KSE100" },
      orderBy: { date: "desc" },
      take: 200,
      select: { close: true, date: true },
    });
    const idxCloses = idx.map((b) => b.close).reverse();
    const iSma50 = sma(idxCloses, 50), iSma200 = sma(idxCloses, 200);
    const lastClose = idxCloses[idxCloses.length - 1];
    let regimeLabel = "sideways";
    if (iSma50 && iSma200 && lastClose) {
      if (lastClose > iSma50 && iSma50 > iSma200) regimeLabel = "bull";
      else if (lastClose < iSma50 && iSma50 < iSma200) regimeLabel = "bear";
    }
    const policyRows = await db.macroSeries.findMany({
      where: { seriesId: "TS_GP_IR_SIRPR_AH.SBPOL0030" },
      orderBy: { date: "desc" },
      take: 2,
      select: { value: true, date: true },
    });
    const regime = {
      label: regimeLabel,
      kse100: lastClose ?? null,
      policyRate: policyRows[0]?.value ?? null,
      policyDirection:
        policyRows.length === 2
          ? policyRows[0].value > policyRows[1].value
            ? "up"
            : policyRows[0].value < policyRows[1].value
              ? "down"
              : "flat"
          : null,
    };

    // Order flow (point 3): latest intraday snapshot + volume surge.
    const snap = await db.intradaySnapshot.findFirst({
      where: { symbol },
      orderBy: { ts: "desc" },
    });
    const volBars = await db.ohlcvBar.findMany({
      where: { symbol },
      orderBy: { date: "desc" },
      take: 21,
      select: { volume: true, date: true },
    });
    let volumeSurge: number | null = null;
    if (volBars.length >= 11) {
      const today = volBars[0].volume;
      const avg = volBars.slice(1).reduce((a, b) => a + b.volume, 0) / (volBars.length - 1);
      if (avg > 0) volumeSurge = +(today / avg).toFixed(2);
    }
    const orderFlow = snap
      ? {
          price: snap.price, bid: snap.bid, offer: snap.offer,
          spreadPct:
            snap.bid && snap.offer && snap.price
              ? +(((snap.offer - snap.bid) / snap.price) * 100).toFixed(2)
              : null,
          changePct: snap.changePct, volume: snap.volume, ts: snap.ts,
          volumeSurge,
        }
      : null;

    // Announcements (point 3).
    const announcements = await db.companyAnnouncement.findMany({
      where: { symbol },
      orderBy: { publishedAt: "desc" },
      take: 5,
      select: { kind: true, title: true, publishedAt: true, publishedRaw: true },
    });

    // Real GLM-4.6 judge decision for this symbol, when one exists.
    let glm: any = null;
    try {
      const dir = path.join(
        process.cwd(),
        "data", "backtest_reports", "task112", "llm_signal_history"
      );
      const files = (await fs.readdir(dir)).filter((f) => f.startsWith(symbol + "-"));
      let best: any = null;
      for (const f of files) {
        try {
          const j = JSON.parse(await fs.readFile(path.join(dir, f), "utf-8"));
          // Task 150: both dialects — Task-112 (recordType + decision)
          // and the runner's Task-111 shape (no recordType → derived
          // REAL unless mockRecord; decision in finalSignal).
          const recType = j.recordType ?? (j.mockRecord ? "MOCK_PIPELINE_CHECK" : "REAL_LLM_DECISION");
          if (recType === "REAL_LLM_DECISION" && j.provider === "zai" && j.model === "glm-4.6") {
            if (!j.decision && j.finalSignal) j.decision = j.finalSignal;
            if (!best || j.decisionTimestamp > best.decisionTimestamp) best = j;
          }
        } catch { /* skip unreadable */ }
      }
      if (best) {
        glm = {
          decision: best.decision,
          conviction: best.llmConvictionScore,
          reason: best.finalSignalReason,
          dataCutoff: best.dataCutoff,
          timestamp: best.decisionTimestamp,
        };
      }
    } catch { /* history dir unavailable */ }

    return NextResponse.json({
      symbol, cutoff, horizon,
      price: mine[0]?.entryPrice ?? null,
      models, consensus, consensusScore: +score.toFixed(2), counts,
      trend, regime, orderFlow,
      announcements: announcements.map((a) => ({
        kind: a.kind, title: a.title,
        date: a.publishedAt ? a.publishedAt.toISOString().slice(0, 10) : a.publishedRaw,
      })),
      glm,
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
