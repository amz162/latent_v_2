import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { cacheGetJSON, cacheSetJSON, cacheDelete } from "@/lib/latent/cache";
import { db } from "@/lib/db";
import { getHistorical } from "@/lib/latent/psxClient";
import {
  ALL_MODELS,
  type ModelPrediction,
  majorityVoteEnsemble,
  probabilityWeightedEnsemble,
  tierWeightedEnsemble,
  computeFinalConsensus,
} from "@/lib/latent/ensemble";
import { buildSymbolFallbackPredictions } from "@/lib/latent/fallback-predictions";
import { loadPhUniverse } from "@/lib/latent/ph-signals";
import { getFundamental } from "@/lib/latent/market-meta";
import { guardUser } from "@/lib/latent/access-control";

// Task 164 — SOURCE FIX. This route used to serve per-model predictions from
// the frozen v1 artifact data/ml_predictions_multi.json (trained
// 2026-10-23) with prices from MOCK_STOCKS / stale CSVs — the AI Model
// Signals tab showed all models' signals with weeks-old, incorrect data.
// It now reads the SAME live prospective store as the rest of the platform
// (PredictionHistory + PredictionRiskLevels at the latest COMPLETE cutoff,
// via ph-signals), with the current price from the DB. The old file is read
// ONLY for historical backtest statistics (metrics/backtests), never for
// live predictions. The indicator-based "extended" fallback is used only
// for symbols outside the live prediction universe, and its cache rows are
// rebuilt when they predate the symbol's latest bar.

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const CK = (s: string, h: number) => `ai-model-signals:${s}:${h}`;

export async function GET(req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const __g = await guardUser(req, "feature.signal_data");
  if (__g) return __g;
  const start = Date.now();
  const { symbol } = await params;
  const sym = symbol.toUpperCase();

  const url = new URL(req.url);
  const hParam = Number(url.searchParams.get("horizon"));
  const horizon = [5, 10, 21].includes(hParam) ? hParam : 21;
  const refresh = url.searchParams.get("refresh") === "1";
  if (refresh) await cacheDelete(CK(sym, horizon));
  const cached = refresh ? null : await cacheGetJSON<any>(CK(sym, horizon));
  if (cached) return NextResponse.json({ ...cached, cached: true, latencyMs: Date.now() - start });

  // ── Identity + current price from the DB (never mock/stale files) ────────
  const fundamental = await getFundamental(sym).catch(() => null);
  let stockName = fundamental?.name ?? sym;
  if (stockName === sym) {
    const listed = await db.listedSymbol.findUnique({ where: { symbol: sym } }).catch(() => null);
    if (listed?.name) stockName = listed.name;
  }

  // ── Live predictions from PredictionHistory (latest complete cutoff) ────
  const universe = await loadPhUniverse(horizon);
  const cutoff = universe?.cutoff ?? null;
  const phPreds = universe?.bySymbol.get(sym) ?? [];
  let currentPrice = universe?.closeBySymbol.get(sym) ?? 0;
  if (!currentPrice) {
    const lastBar = await db.ohlcvBar.findFirst({
      where: { symbol: sym }, orderBy: { date: "desc" }, select: { close: true },
    }).catch(() => null);
    if (lastBar?.close) currentPrice = lastBar.close;
  }

  // ── Historical backtest artifacts from the old file (statistics only) ───
  let multi: any = null;
  try {
    multi = JSON.parse(
      await fs.readFile(path.join(process.cwd(), "data", "ml_predictions_multi.json"), "utf-8")
    );
  } catch { multi = null; }
  const fileBacktestFor = (name: string) => {
    if (!multi) return { metrics: undefined, backtest: undefined };
    const nk = name.replace(/\s+/g, "");
    const md = multi?.models?.[name] || multi?.models?.[nk];
    const bt = multi?.backtesting?.[name] || multi?.backtesting?.[nk];
    return { metrics: md?.metrics, backtest: bt };
  };

  // ── Build the per-model array in ALL_MODELS order ────────────────────────
  const phByName = new Map(phPreds.map((p) => [p.name, p]));
  const predictions: ModelPrediction[] = ALL_MODELS.map((meta) => {
    const ph = phByName.get(meta.name);
    if (ph) {
      const { metrics, backtest } = fileBacktestFor(meta.name);
      return { ...ph, metrics, backtest } as ModelPrediction;
    }
    return {
      ...meta,
      trained: false,
      untrainedReason:
        meta.untrainedReason ??
        (cutoff ? `Not in the latest live prediction run (cutoff ${cutoff})` : "No complete prediction run available"),
    };
  });
  // Prospective models that are not in the legacy ALL_MODELS registry
  // (Task 79 suite, GoldenCross-7/30, MLxGC-Filter, GLM-4.6) are appended so
  // the tab shows every model that actually predicted this symbol.
  for (const ph of phPreds) {
    if (!ALL_MODELS.some((m) => m.name === ph.name)) {
      const { metrics, backtest } = fileBacktestFor(ph.name);
      predictions.push({ ...ph, metrics, backtest } as ModelPrediction);
    }
  }
  for (const p of predictions) {
    if (p.trained && !p.currentPrice) p.currentPrice = currentPrice || undefined;
  }

  // ── Extended fallback — ONLY for symbols outside the live universe ───────
  // Deterministic indicator-based predictions (flagged `extended` in the UI).
  // Cache rows are rebuilt when they predate the symbol's latest bar (the
  // old code served October cache rows indefinitely).
  let extendedCount = 0;
  let extendedAt: string | null = null;
  if (phPreds.length === 0) {
    try {
      const lastBar = await db.ohlcvBar.findFirst({
        where: { symbol: sym }, orderBy: { date: "desc" }, select: { date: true },
      });
      let cacheRow = await db.modelPredictionCache.findUnique({ where: { symbol: sym } });
      if (cacheRow && lastBar && cacheRow.dataSourceDate < lastBar.date) cacheRow = null; // stale → rebuild
      if (!cacheRow) {
        const bars = await db.ohlcvBar.findMany({
          where: { symbol: sym },
          orderBy: { date: "asc" },
          select: { date: true, close: true, volume: true },
        });
        const built = buildSymbolFallbackPredictions(
          bars.map((b) => ({ date: b.date, close: b.close, volume: b.volume }))
        );
        if (built) {
          const json = JSON.stringify({ models: built.models, ensembles: built.ensembles });
          await db.modelPredictionCache.upsert({
            where: { symbol: sym },
            create: { symbol: sym, predictionsJson: json, dataSourceDate: built.dataSourceDate },
            update: { predictionsJson: json, dataSourceDate: built.dataSourceDate, computedAt: new Date() },
          });
          cacheRow = { symbol: sym, predictionsJson: json, computedAt: new Date(), dataSourceDate: built.dataSourceDate } as any;
        }
      }
      if (cacheRow) {
        const fb = JSON.parse(cacheRow.predictionsJson || "{}") as {
          models?: Record<string, any>;
          ensembles?: Record<string, any>;
        };
        const fbModels = fb.models || {};
        extendedAt = cacheRow.computedAt ? new Date(cacheRow.computedAt).toISOString() : null;
        for (let i = 0; i < predictions.length; i++) {
          const meta = predictions[i];
          if (meta.trained && (meta as any).signal) continue;
          const fp =
            fbModels[meta.name] ||
            fbModels[meta.name.replace(" (CL)", "")] ||
            fbModels[meta.name.replace(" (X)", "")] ||
            fbModels[meta.name.replace(/\s+/g, "")];
          if (fp) {
            predictions[i] = {
              ...meta,
              trained: true,
              extended: true,
              untrainedReason: undefined,
              signal: fp.signal,
              direction: fp.direction,
              confidence: fp.confidence,
              currentPrice: fp.currentPrice,
              entry: fp.entry,
              sl: fp.sl,
              tp1: fp.tp1,
              tp2: fp.tp2,
              tp3: fp.tp3,
              avgReturn: fp.avgReturn,
              ...(fp.raw_prob !== undefined ? { raw_prob: fp.raw_prob } : {}),
              ...(fp.exp_win_rate !== undefined ? { exp_win_rate: fp.exp_win_rate } : {}),
              ...(fp.agreement !== undefined ? { agreement: fp.agreement } : {}),
            } as ModelPrediction;
            extendedCount++;
          }
        }
      }
    } catch (e) {
      console.warn(`[ai-model-signals] extended fallback failed for ${sym}:`, e);
    }
  }

  // ── Ensembles: computed live from the prospective predictions ────────────
  // (The old file's precomputed ensemble predictions — CL/CL-2/PI/GM/CG/X/
  // Gian/M — came from the flawed, frozen v1 pipeline and are no longer
  // served as live signals; their historical backtest stats remain below.)
  const ensembles = [
    majorityVoteEnsemble(predictions),
    probabilityWeightedEnsemble(predictions),
    tierWeightedEnsemble(predictions),
  ];
  const finalConsensus = computeFinalConsensus(ensembles);

  // ── Technical fallback (unchanged): symbols with no usable consensus ────
  let fallbackNote: string | null = null;
  if (ensembles.length === 0 || (!finalConsensus.entry || finalConsensus.entry <= 0)) {
    try {
      let bars: { date: string; open: number; high: number; low: number; close: number; volume: number }[] = [];
      try {
        const rows = await db.ohlcvBar.findMany({ where: { symbol: sym }, orderBy: { date: "asc" }, take: 400 });
        bars = rows.map((r) => ({ date: r.date, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }));
      } catch {}
      if (bars.length < 30) {
        const hist = await getHistorical(sym);
        bars = (hist || []).map((b: any) => ({ date: b.date, open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close), volume: Number(b.volume || 0) }));
      }
      if (bars.length >= 30) {
        const closes = bars.map((b) => b.close);
        const entry = closes[closes.length - 1];
        if (!currentPrice || currentPrice <= 0) currentPrice = entry;
        const trs: number[] = [];
        for (let i = 1; i < bars.length; i++) {
          trs.push(Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close)));
        }
        const atrVal = trs.slice(-14).reduce((s, v) => s + v, 0) / Math.min(14, trs.length || 1) || entry * 0.02;
        const ema = (period: number) => {
          const k = 2 / (period + 1);
          let e = closes[0];
          for (let i = 1; i < closes.length; i++) e = closes[i] * k + e * (1 - k);
          return e;
        };
        const ema20 = ema(20), ema50 = ema(50);
        const rsiCalc = () => {
          let g = 0, l = 0;
          for (let i = closes.length - 14; i < closes.length; i++) {
            if (i < 1) continue;
            const ch = closes[i] - closes[i - 1];
            if (ch > 0) g += ch; else l -= ch;
          }
          const ag = g / 14, al = l / 14;
          if (al === 0) return 100;
          return 100 - 100 / (1 + ag / al);
        };
        const rsi = rsiCalc();
        let signal: "BUY" | "SELL" | "HOLD" = "HOLD";
        let direction: "LONG" | "SHORT" = "LONG";
        let confidence = 40;
        if (ema20 > ema50 && rsi < 70) { signal = "BUY"; direction = "LONG"; confidence = 55 + Math.min(30, Math.abs((rsi - 50))); }
        else if (ema20 < ema50 && rsi > 30) { signal = "SELL"; direction = "SHORT"; confidence = 55 + Math.min(30, Math.abs((rsi - 50))); }
        else if (rsi < 30) { signal = "BUY"; direction = "LONG"; confidence = 50; }
        else if (rsi > 70) { signal = "SELL"; direction = "SHORT"; confidence = 50; }
        const sl = signal === "BUY" ? entry - 1.5 * atrVal : entry + 1.5 * atrVal;
        const tp1 = signal === "BUY" ? entry + 1 * atrVal : entry - 1 * atrVal;
        const tp2 = signal === "BUY" ? entry + 2 * atrVal : entry - 2 * atrVal;
        const tp3 = signal === "BUY" ? entry + 3 * atrVal : entry - 3 * atrVal;
        const fcAny = finalConsensus as any;
        fcAny.signal = signal;
        fcAny.direction = direction;
        fcAny.confidence = Math.round(confidence);
        fcAny.entry = entry;
        fcAny.sl = sl;
        fcAny.tp1 = tp1;
        fcAny.tp2 = tp2;
        fcAny.tp3 = tp3;
        fcAny.predictedPriceRange = { min: Math.min(tp1, tp2, tp3), max: Math.max(tp1, tp2, tp3) };
        fcAny.agreement = signal === "HOLD" ? 0 : 100;
        ensembles.push({
          method: "TECHNICAL_FALLBACK", methodLabel: "Technical Fallback (EMA/RSI/ATR — no live model prediction)",
          signal, direction, confidence: Math.round(confidence),
          predictedPrice: tp3, entry, sl, tp1, tp2, tp3,
          modelCount: 1, buyCount: signal === "BUY" ? 1 : 0, sellCount: signal === "SELL" ? 1 : 0, holdCount: signal === "HOLD" ? 1 : 0,
        } as any);
        fallbackNote = `Technical fallback — ${sym} is outside the live prediction universe, so no model produced a prediction at the latest complete cutoff. This signal is generated from OHLCV using EMA(20/50) trend + RSI(14) + ATR(14) SL/TP. EMA20=${ema20.toFixed(2)}, EMA50=${ema50.toFixed(2)}, RSI=${rsi.toFixed(1)}, ATR=${atrVal.toFixed(2)}.`;
      } else {
        fallbackNote = `${sym} has no live model prediction and not enough OHLCV history (< 30 bars) to generate a technical fallback signal.`;
      }
    } catch (e: any) {
      fallbackNote = `Technical fallback failed: ${e?.message || e}`;
    }
  }

  const tiers = (
    ["TIER_1", "TIER_2", "TIER_3", "TIER_4", "TIER_CL", "TIER_CL_2", "TIER_PI", "TIER_GM", "TIER_CG", "TIER_X", "TIER_GIAN"] as const
  ).map((t) => ({
    tier: t,
    label: ALL_MODELS.find((m) => m.tier === t)?.tierLabel || t,
    models: predictions.filter((p) => p.tier === t),
  }));

  // DB-cached extended-universe backtests take precedence over the file's.
  let dbModelBacktests: Record<string, any> = {};
  let dbEnsBacktests: Record<string, any> = {};
  try {
    const btRows = await db.modelBacktestCache.findMany();
    for (const r of btRows) {
      const stats = JSON.parse(r.payloadJson);
      if (r.kind === "ensemble") dbEnsBacktests[r.key] = stats;
      else dbModelBacktests[r.key] = stats;
    }
  } catch {}

  const resp = {
    symbol: sym,
    stockName,
    currentPrice,
    dataCutoff: cutoff,
    horizon,
    tiers,
    ensembles,
    finalConsensus,
    fallbackNote,
    extendedCount,
    extendedAt,
    trainedModelCount: predictions.filter((p) => p.trained).length,
    totalModelCount: predictions.length,
    trainedAt: cutoff ? `${cutoff}T15:30:00+05:00` : (multi?.trained_at ?? null),
    backtesting: { ...(multi?.backtesting || {}), ...dbModelBacktests },
    ensembleBacktesting: { ...(multi?.ensemble_backtesting || {}), ...dbEnsBacktests },
    backtestSource: Object.keys(dbModelBacktests).length > 0 ? "db-extended-universe" : "file",
    walkForward: multi?.walk_forward_backtesting || {},
    clEnsemble: multi?.cl_ensemble_backtest || {},
    clEnsembleAll: multi?.cl_ensemble_backtest_all || {},
    clExtender: multi?.cl_extender_backtest || {},
    // Live ensemble predictions from the frozen v1 file are retired (Task
    // 164) — these keys stay present-but-empty for UI compatibility.
    clEnsemblePredictions: {},
    clExtenderPredictions: {},
    cl2EnsemblePredictions: {},
    cl2Metadata: multi?.cl2_metadata || {},
    piEnsemblePredictions: {},
    piMetadata: multi?.pi_metadata || {},
    gmModelPredictions: {},
    gmMetadata: multi?.gm_metadata || {},
    cgEnsemblePredictions: {},
    cgMetadata: multi?.cg_metadata || {},
    xEnsemblePredictions: {},
    xMetadata: multi?.x_metadata || {},
    gianEnsemblePredictions: {},
    gianExtenderPredictions: {},
    gianMetadata: multi?.gian_metadata || {},
    gianExtenderMetadata: multi?.gian_extender_metadata || {},
    mEnsemblePredictions: {},
    mMetadata: multi?.m_metadata || {},
  };

  await cacheSetJSON(CK(sym, horizon), resp, 3600);
  return NextResponse.json({ ...resp, cached: false, latencyMs: Date.now() - start });
}
