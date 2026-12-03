/**
 * paperMonitor — Paper Trade Monitor data layer (Task 147 rewrite).
 *
 * Until Task 146 this read the frozen Task-106/107 shadow cohort file
 * (data/backtest_reports/task107/_matured.json), so the tab showed a
 * dead October cohort and none of the live strategies (Golden Cross,
 * MLxGC filter, Tier-1 models, GLM) ever appeared. It now reads the
 * LIVE paper book — the ProspectivePaperTrade table the daemon's
 * lifecycle engine maintains — with prices from our own IntradaySnapshot
 * store (DPS delayed feed, ~15 min + 120 s poll).
 *
 * The payload shape is unchanged (the Task 107 component renders it):
 * `strategy` carries the model/strategy that opened the trade
 * (GoldenCross-7/30, MLxGC-Filter, LightGBM, GLM-4.6, …) so the
 * strategy filter lists every live strategy; `modelVersion` carries
 * the exit strategy (fixed_first_hit | max_tp_step_trailing |
 * scale_out_50_25_25).
 */
import { computeTradeCostsV2, PSX_USER_SCHEDULE_V2 } from "./trading-costs";
import { db } from "../db";

export const PROVIDER_DELAY_MINUTES = 15;
export const FEED_WINDOW = { start: "09:45", end: "15:45", tz: "Asia/Karachi" } as const;

export interface MonitorPosition {
  tradeId: string;
  decisionId: string;
  generation: string;
  symbol: string;
  side: "BUY";
  signalSource: string;
  modelVersion: string;
  strategy: string;
  signalTime: string;
  entryDate: string | null;
  entryPrice: number;
  quantity: number;
  remainingQuantity: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  bestTargetReached: number | null;
  latestPrice: number | null;
  marketTimestamp: string | null;
  retrievalTimestamp: string | null;
  providerDelayMinutes: number;
  timestampQuality: "estimated_source_timestamp" | "none";
  dataInterval: null;
  dataSource: string;
  status: string;
  resolvedLegsPnl: number;
  realizedNetPnl: number;
  unrealizedGrossPnl: number | null;
  estimatedExitCosts: number | null;
  estimatedCgt: number | null;
  estimatedUnrealizedNetPnl: number | null;
  totalPositionNetPnlEstimate: number | null;
  sessionsAvailable: number | null;
  sessionsTo21: number | null;
  ambiguousSameBarDates: string[];
  freshness: string;
  resolutionCaveat: string;
}

export interface MonitorPayload {
  generatedAt: string;
  feed: {
    provider: string;
    mode: string;
    dataType: string;
    providerDelayMinutes: number;
    barIntervalMinutes: null;
    pollIntervalSeconds: number;
    window: typeof FEED_WINDOW;
    windowStatus: string;
    lastPollCycle: string | null;
    lastPollAt: string | null;
    snapshotStoreTotal: number | null;
  };
  banner: string;
  summary: Record<string, unknown>;
  positions: MonitorPosition[];
  legacyPaperTrades: { n: number; note: string; rows: unknown[] };
  disclaimers: string[];
  errors: string[];
}

function nowPktParts() {
  const now = new Date();
  const pkt = new Date(now.getTime() + 5 * 3600_000);
  const hm = pkt.toISOString().slice(11, 16);
  const wd = pkt.getUTCDay();
  let windowStatus = "open";
  if (wd === 0 || wd === 6) windowStatus = "weekend_closed";
  else if (hm < FEED_WINDOW.start) windowStatus = "pre_window";
  else if (hm > FEED_WINDOW.end) windowStatus = "post_window";
  return { hm, windowStatus, iso: pkt.toISOString().slice(0, 19) + "+05:00" };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function buildMonitorPayload(): Promise<MonitorPayload> {
  const { windowStatus, iso } = nowPktParts();
  const errors: string[] = [];

  // ── Live book: open trades with their exit legs ─────────────────────
  const open = await db.prospectivePaperTrade.findMany({
    where: { state: "open", isDemo: false },
    include: { legs: true },
    orderBy: [{ symbol: "asc" }, { createdAt: "asc" }],
  });
  const [closedAgg, pendingCount] = await Promise.all([
    db.prospectivePaperTrade.aggregate({
      where: { state: "closed", isDemo: false },
      _sum: { netPnl: true },
      _count: true,
    }),
    db.prospectivePaperTrade.count({ where: { state: "pending_entry", isDemo: false } }),
  ]);

  // ── Latest snapshot batch (one poll writes all symbols at one ts) ──
  const latestSnap = await db.intradaySnapshot.findFirst({ orderBy: { ts: "desc" }, select: { ts: true } });
  const priceBySymbol = new Map<string, { price: number; ts: string }>();
  let snapshotTotal: number | null = null;
  if (latestSnap) {
    const batch = await db.intradaySnapshot.findMany({
      where: { ts: { gte: new Date(new Date(latestSnap.ts).getTime() - 90_000).toISOString() } },
      select: { symbol: true, price: true, ts: true },
    });
    for (const s of batch) if (s.price != null) priceBySymbol.set(s.symbol, { price: s.price, ts: s.ts });
    snapshotTotal = await db.intradaySnapshot.count();
  }

  // ── Session calendar from KSE-100 index bars ───────────────────────
  const minEntry = open.reduce<string | null>((m, t) => (t.entryDate && (!m || t.entryDate < m) ? t.entryDate : m), null);
  const sessionDates = minEntry
    ? (await db.indexBar.findMany({
        where: { symbol: "KSE100", date: { gte: minEntry } },
        orderBy: { date: "asc" },
        select: { date: true },
      })).map((r) => r.date)
    : [];
  const sessionsSince = (entryDate: string | null): number | null => {
    if (!entryDate || sessionDates.length === 0) return null;
    return sessionDates.filter((d) => d > entryDate).length;
  };

  const positions: MonitorPosition[] = [];
  let estUnrealNetTotal = 0;
  const statusCounts = { target_touched: 0, partially_exited: 0, stop_loss_observed: 0, pending_data: 0, open: 0 };

  for (const tr of open) {
    const qty = tr.quantity ?? 0;
    const exitedQty = tr.legs.reduce((s, l) => s + (l.quantity ?? 0), 0);
    const remaining = Math.max(0, qty - exitedQty);
    const realizedLegs = round2(tr.legs.reduce((s, l) => s + (l.netPnl ?? 0), 0));
    const snap = priceBySymbol.get(tr.symbol) ?? null;
    const price = snap?.price ?? null;
    const entry = tr.entryPrice ?? 0;

    let status = "pending_data";
    let unrealizedGross: number | null = null;
    let exitCosts: number | null = null;
    let cgt: number | null = null;
    let estNet: number | null = null;
    let totalEst: number | null = null;
    let bestTarget: number | null = null;

    if (price != null && entry > 0) {
      if (tr.tp1 != null && price >= tr.tp1) bestTarget = 1;
      if (tr.tp2 != null && price >= tr.tp2) bestTarget = 2;
      if (tr.tp3 != null && price >= tr.tp3) bestTarget = 3;
      if (remaining > 0) {
        unrealizedGross = round2((price - entry) * remaining);
        try {
          const costs = computeTradeCostsV2(
            qty, entry,
            [
              ...tr.legs.map((l) => ({ quantity: l.quantity ?? 0, exitPrice: l.exitPrice ?? entry })),
              { quantity: remaining, exitPrice: price },
            ],
            realizedLegs + unrealizedGross, PSX_USER_SCHEDULE_V2, "ATL_15"
          );
          exitCosts = round2(costs.totalCost - costs.cgt - costs.buy.sideTotal);
          cgt = round2(costs.cgt);
          estNet = round2(unrealizedGross - exitCosts - cgt);
          totalEst = round2(realizedLegs + estNet);
          estUnrealNetTotal += estNet;
        } catch {
          errors.push(`cost_estimate_failed:${tr.id}`);
        }
      } else {
        totalEst = realizedLegs;
      }
      if (tr.sl != null && price <= tr.sl) status = "stop_loss_observed";
      else if (bestTarget != null) status = "target_touched";
      else if (remaining < qty) status = "partially_exited";
      else status = "open";
    }
    if (status === "target_touched") statusCounts.target_touched++;
    else if (status === "partially_exited") statusCounts.partially_exited++;
    else if (status === "stop_loss_observed") statusCounts.stop_loss_observed++;
    else if (status === "pending_data") statusCounts.pending_data++;
    else statusCounts.open++;

    const sessions = sessionsSince(tr.entryDate);
    positions.push({
      tradeId: tr.id,
      decisionId: tr.sourcePredictionId,
      generation: tr.bookId,
      symbol: tr.symbol,
      side: "BUY",
      signalSource: "Live paper book (daemon lifecycle engine)",
      modelVersion: tr.strategyId,
      strategy: tr.modelId,
      signalTime: tr.createdAt.toISOString().slice(0, 10),
      entryDate: tr.entryDate,
      entryPrice: entry,
      quantity: qty,
      remainingQuantity: remaining,
      sl: tr.sl, tp1: tr.tp1, tp2: tr.tp2, tp3: tr.tp3,
      bestTargetReached: bestTarget,
      latestPrice: price,
      marketTimestamp: snap ? new Date(new Date(snap.ts).getTime() - PROVIDER_DELAY_MINUTES * 60_000).toISOString() : null,
      retrievalTimestamp: snap?.ts ?? null,
      providerDelayMinutes: PROVIDER_DELAY_MINUTES,
      timestampQuality: snap ? "estimated_source_timestamp" : "none",
      dataInterval: null,
      dataSource: "own IntradaySnapshot store (DPS delayed board, 120s poll)",
      status,
      resolvedLegsPnl: realizedLegs,
      realizedNetPnl: realizedLegs,
      unrealizedGrossPnl: unrealizedGross,
      estimatedExitCosts: exitCosts,
      estimatedCgt: cgt,
      estimatedUnrealizedNetPnl: estNet,
      totalPositionNetPnlEstimate: totalEst,
      sessionsAvailable: sessions,
      sessionsTo21: sessions != null ? Math.max(0, 21 - sessions) : null,
      ambiguousSameBarDates: [],
      freshness: snap ? "delayed_snapshot" : "no_snapshot",
      resolutionCaveat: "observation_resolution_limited — snapshot crossings only",
    });
  }

  const uniqueSymbols = new Set(positions.map((p) => p.symbol)).size;

  return {
    generatedAt: iso,
    feed: {
      provider: "PSX DPS delayed board via own snapshot store",
      mode: "delayed_observation_shadow",
      dataType: "delayed_snapshot_120s",
      providerDelayMinutes: PROVIDER_DELAY_MINUTES,
      barIntervalMinutes: null,
      pollIntervalSeconds: 120,
      window: FEED_WINDOW,
      windowStatus,
      lastPollCycle: latestSnap?.ts ?? null,
      lastPollAt: latestSnap?.ts ?? null,
      snapshotStoreTotal: snapshotTotal,
    },
    banner:
      "Market data is delayed by approximately 15 minutes. The displayed price represents an earlier market timestamp, not the live exchange price.",
    summary: {
      openPaperTrades: positions.length,
      uniqueSymbols,
      targetTouched: statusCounts.target_touched,
      partialExits: statusCounts.partially_exited,
      stopLossObserved: statusCounts.stop_loss_observed,
      ambiguous: 0,
      pendingData: statusCounts.pending_data,
      estimatedUnrealizedNetPnlTotalPkr: round2(estUnrealNetTotal),
      realizedNetPnlSeparatePkr: round2(closedAgg._sum.netPnl ?? 0),
      closedPaperTrades: closedAgg._count,
      pendingEntry: pendingCount,
    },
    positions,
    legacyPaperTrades: {
      n: pendingCount,
      note: "Ye trades entry ke intezaar mein hain — aglay session ke open par fill hongi (live paper book).",
      rows: [],
    },
    disclaimers: [
      "Paper trades only — koi asal order nahi gaya. Prices delayed feed se hain (~15 min), snapshot crossings hi observed hain.",
      "Realized P&L sirf closed trades ka hai; open positions ka MTM estimate alag dikhaya gaya hai, realized mein shamil nahi.",
    ],
    errors,
  };
}
