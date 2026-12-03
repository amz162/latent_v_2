"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useLatentStore } from "@/lib/latent/store";
import { useI18n } from "@/lib/latent/i18n";
import { normalizeSector } from "@/lib/latent/sector";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Trophy,
  TrendingUp,
  TrendingDown,
  Activity,
  Zap,
  Briefcase,
  Download,
  Brain,
  Target,
  Wallet,
  Play,
  RotateCcw,
  Clock,
  PieChart as PieChartIcon,
  History,
  RefreshCw,
  Calendar,
  PiggyBank,
  Loader2,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";

// The 8 PSX stocks covered by our AI model signal engine — still used by the
// Signal Tracker stats cards (4 top cards). The Investment Simulator (Issue 13)
// no longer uses these — it pulls ALL ~284 final-consensus signals from
// /api/signals/all and runs the backtest on the OhlcvBar DB (100 KSE-100 stocks).
const COVERED_SYMBOLS = ["ENGRO", "HUBC", "LUCK", "SYS", "MEBL", "PSO", "OGDC", "PPL"];

// Issue 13 — Investment Simulator: time-period input is a number + a unit
// (day / month / year). The unit is converted to trading days by the
// /api/backtest/investment-simulator endpoint (day=1, month=21, year=252).
type PeriodUnit = "day" | "month" | "year";
const PERIOD_UNITS: { value: PeriodUnit; label: string }[] = [
  { value: "day", label: "days" },
  { value: "month", label: "months" },
  { value: "year", label: "years" },
];

// Subset of /api/ai-model-signals/[symbol] response shape that we consume.
interface BacktestStats {
  totalTrades?: number;
  wins?: number;
  winRate?: number;
  avgReturnPct?: number;
  maxReturnPct?: number;
  minReturnPct?: number;
  stars?: number;
  buySignals?: number;
  sellSignals?: number;
  correctBuys?: number;
  correctSells?: number;
}

interface FinalConsensus {
  signal: "BUY" | "SELL" | "HOLD";
  direction: "LONG" | "SHORT";
  confidence: number;
  agreement: number;
  predictedPriceRange: { min: number; max: number };
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number;
}

interface AiSignalResponse {
  symbol: string;
  stockName: string;
  currentPrice: number;
  finalConsensus: FinalConsensus;
  backtesting: Record<string, BacktestStats>;
  ensembleBacktesting: Record<string, BacktestStats>;
  trainedModelCount: number;
  totalModelCount: number;
  trainedAt: string;
  cached: boolean;
}

interface StockSignal {
  symbol: string;
  stockName: string;
  direction: "LONG" | "SHORT";
  signal: "BUY" | "SELL" | "HOLD";
  entry: number;
  target: number;
  sl: number;
  retPct: number;
  confidence: number;
  agreement: number;
  currentPrice: number;
}

// Issue 14: Signal History row — matches /api/signals/all StockSignalSummary.
// The endpoint already overlays LIVE prices and evaluates the TP1/TP2/TP3/SL
// outcome server-side (lib/latent/liveQuote.ts#evaluateOutcome) — the client
// just displays it.
type SignalOutcome = "TP3_HIT" | "TP2_HIT" | "TP1_HIT" | "SL_HIT" | "ACTIVE";
interface SignalHistoryRow {
  symbol: string;
  stockName: string;
  signal: "BUY" | "SELL";
  direction: "LONG" | "SHORT";
  confidence: number;
  currentPrice: number; // LIVE (psxdata-api) — already swapped in by the API
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskReward: number; // |tp3 - entry| / |entry - sl|
  avgReturn: number;
  livePrice: number | null;
  outcome: SignalOutcome;
  pnlPct: number; // signed P&L vs entry in the signal's direction (live)
  ensembleBuyCount: number;
  ensembleSellCount: number;
  ensembleHoldCount: number;
  modelBuyCount: number;
  modelSellCount: number;
  modelHoldCount: number;
}

function fmtPct(v: number, withSign = false): string {
  const sign = withSign && v > 0 ? "+" : "";
  return `${sign}${Number(v).toFixed(2)}%`;
}

function fmtPkr(v: number): string {
  return `Rs. ${Math.round(v).toLocaleString("en-PK")}`;
}

// ─── Task 28-C: live quotes for EVERY portfolio symbol ──────────────────────
// Patterned after usePortfolioLiveQuotes (PortfolioTab.tsx): fetches
// /api/psx/live/batch whenever the symbol SET changes, auto-refreshes every
// 60s (matching getLiveQuote's 60s server-side cache), and exposes a manual
// refresh(). All setState calls happen inside .then/.catch callbacks — never
// synchronously in the effect body.
function useTrackerPortfolioQuotes(symbols: string[]): {
  prices: Record<string, number>;
  isLoading: boolean;
  refresh: () => void;
  lastUpdated: Date | null;
} {
  const key = symbols.join(",");
  const [state, setState] = useState<{
    key: string;
    prices: Record<string, number>;
    lastUpdated: Date | null;
    loading: boolean;
  }>({ key: "", prices: {}, lastUpdated: null, loading: false });
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const symbolsList = key.split(",");
    fetch(`/api/psx/live/batch?symbols=${encodeURIComponent(symbolsList.join(","))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d && d.prices && typeof d.prices === "object") {
          setState({
            key,
            prices: d.prices as Record<string, number>,
            lastUpdated: new Date(d.fetchedAt || Date.now()),
            loading: false,
          });
        } else {
          // No prices resolved — still mark this key as fetched so rows show
          // "no live price" instead of a spinner forever.
          setState({ key, prices: {}, lastUpdated: new Date(), loading: false });
        }
      })
      .catch(() => {
        if (cancelled) return;
        // Keep stale prices for THIS key (if any); otherwise clear.
        setState((s) => ({
          key,
          prices: s.key === key ? s.prices : {},
          lastUpdated: new Date(),
          loading: false,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [key, refreshTick]);

  // Auto-refresh every 60s — matches getLiveQuote's 60s cache TTL so the
  // portfolio P&L stays current without manual button clicks.
  useEffect(() => {
    if (!key) return;
    const id = setInterval(() => setRefreshTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, [key]);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
    setState((s) => ({ ...s, loading: true }));
  }, []);

  // Prices are only valid for the CURRENT symbol key — avoids stale prices
  // from a previous portfolio flashing in after positions change.
  const hasData = state.key === key;
  return {
    prices: hasData ? state.prices : {},
    lastUpdated: hasData ? state.lastUpdated : null,
    isLoading: !!key && (!hasData || state.loading),
    refresh,
  };
}

export function Tracker() {
  const t = useI18n((s) => s.t);
  const [aiSignals, setAiSignals] = useState<AiSignalResponse[]>([]);
  const [loading, setLoading] = useState(true);
  // Issue 13: removed `timeframe` state — the per-symbol signals fetch now
  // always uses ?timeframe=1m (the API ignores it anyway per the original
  // comment). The Investment Simulator uses /api/backtest/investment-simulator
  // directly (which derives numDays from the user's time-period input).
  const timeframe = "1m" as const;
  const portfolio = useLatentStore((s) => s.portfolio);
  const closedTrades = useLatentStore((s) => s.closedTrades);

  // ─── Issue 14: Signal History — final ensemble consensus for ALL ~361 stocks
  // (not just the 8 hardcoded COVERED_SYMBOLS). The /api/signals/all endpoint
  // returns the same finalConsensus value used by the Signals tab, with a LIVE
  // price overlay and the TP1/TP2/TP3/SL outcome already evaluated server-side.
  const [signalHistory, setSignalHistory] = useState<SignalHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [outcomeFilter, setOutcomeFilter] = useState<"ALL" | "TP" | "SL" | "ACTIVE">("ALL");
  const [confFilter, setConfFilter] = useState<number>(0);
  const [historySort, setHistorySort] = useState<"rr" | "conf" | "pnl">("rr");

  // Issue 18: fetch the symbol → sector map once on mount so we can look up
  // each portfolio position's REAL category for the pie chart. Positions
  // added before the store had a sector field (legacy localStorage entries)
  // won't have sector info — this map fills the gap.
  //
  // Source: /api/psx/symbol-sectors builds the map from psxdata's 38 PSX
  // sectors (each sector's stocks fetched in parallel, cached 6h server-side).
  // This is the real PSX taxonomy (Commercial Banks, Cement, Oil & Gas, …)
  // — pypsx isn't configured here so /api/psx/companies has no per-symbol
  // sector field. Without this dedicated endpoint every stock would render
  // as "Others" in the donut. normalizeSector() (called in sectorData below)
  // then folds Conglomerate(s) + still-unidentified stocks into "Others".
  const [sectorMap, setSectorMap] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    fetch("/api/psx/symbol-sectors")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.map) return;
        setSectorMap(d.map as Record<string, string>);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      COVERED_SYMBOLS.map((sym) =>
        fetch(`/api/ai-model-signals/${sym}?refresh=1&timeframe=${timeframe}`)
          .then((r) => r.json())
          .catch(() => null)
      )
    )
      .then((results) => {
        if (cancelled) return;
        const valid = (results.filter(Boolean) as AiSignalResponse[]);
        setAiSignals(valid);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [timeframe]);

  // Issue 14: fetch the Signal History dataset (all ~361 ensemble signals, with
  // LIVE price + outcome). Cached 120s server-side; the `?refresh=1` query is
  // used by the manual "Refresh" button so the user can force a fresh fetch.
  const refreshHistory = (force = false) => {
    setHistoryLoading(true);
    setHistoryError(null);
    const qs = force ? "?refresh=1" : "";
    fetch(`/api/signals/all${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.signals) setSignalHistory(j.signals as SignalHistoryRow[]);
        else setHistoryError("Signal history unavailable");
      })
      .catch(() => setHistoryError("Failed to load signal history"))
      .finally(() => setHistoryLoading(false));
  };
  useEffect(() => {
    let cancelled = false;
    fetch("/api/signals/all")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled) return;
        if (j?.signals) setSignalHistory(j.signals as SignalHistoryRow[]);
        else setHistoryError("Signal history unavailable");
      })
      .catch(() => {
        if (!cancelled) setHistoryError("Failed to load signal history");
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ─── Last-1-month signal-performance stats (the 4 cards under the
  // Investment Simulator). Reconstructed server-side from the Signal tab's
  // CURRENT final-consensus signals replayed over the OHLCV window
  // [today−30, today] across ALL stocks in the DB (not the hardcoded 8).
  // Replaces the old ensStats.fc aggregate (which showed 0000 because it was
  // the per-stock FINAL_CONSENSUS of ONE of the 8 COVERED_SYMBOLS, unrelated
  // to last month's actual signals).
  const [signalStatsData, setSignalStatsData] = useState<{
    total: number; closed: number; wins: number; losses: number;
    winRate: number; avgReturnPct: number; bestPct: number; worstPct: number;
    stocksInDb: number; dataSourceDate: string | null;
  } | null>(null);
  const [signalStatsLoading, setSignalStatsLoading] = useState(false);
  const refreshSignalStats = (force = false) => {
    setSignalStatsLoading(true);
    const qs = force ? "?refresh=1" : "?days=30";
    fetch(`/api/backtest/signal-stats${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) setSignalStatsData(j); })
      .catch(() => {})
      .finally(() => setSignalStatsLoading(false));
  };
  useEffect(() => {
    let cancelled = false;
    fetch("/api/backtest/signal-stats?days=30")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled && j) setSignalStatsData(j); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Issue 14: filter + sort the Signal History rows by outcome, min confidence,
  // and the chosen sort key (R:R / confidence / live P&L).
  const filteredHistory = useMemo(() => {
    let rows = signalHistory.filter((s) => s.confidence >= confFilter);
    if (outcomeFilter === "TP") {
      rows = rows.filter(
        (s) => s.outcome === "TP1_HIT" || s.outcome === "TP2_HIT" || s.outcome === "TP3_HIT"
      );
    } else if (outcomeFilter === "SL") {
      rows = rows.filter((s) => s.outcome === "SL_HIT");
    } else if (outcomeFilter === "ACTIVE") {
      rows = rows.filter((s) => s.outcome === "ACTIVE");
    } else {
      // Default: show only HIT signals (TP/SL hit) — ACTIVE signals stay in the Signals tab
      rows = rows.filter((s) => s.outcome && s.outcome !== "ACTIVE");
    }
    rows = [...rows].sort((a, b) => {
      if (historySort === "conf") return b.confidence - a.confidence;
      if (historySort === "pnl") return b.pnlPct - a.pnlPct;
      return b.riskReward - a.riskReward;
    });
    return rows;
  }, [signalHistory, confFilter, outcomeFilter, historySort]);

  // Lookup helper for human-readable timeframe label (kept for the report download)
  const timeframeLabel = "1 month";
  const timeframeShort = "1M";

  // Ensemble-level backtesting stats — these are global (same across symbols)
  // so we just use the first available response as the source of truth.
  const ensStats = useMemo(() => {
    if (aiSignals.length === 0) return null;
    const eb = aiSignals[0]?.ensembleBacktesting || {};
    return {
      fc: (eb["FINAL_CONSENSUS"] || {}) as BacktestStats,
      mv: (eb["MAJORITY_VOTE"] || {}) as BacktestStats,
      pw: (eb["PROBABILITY_WEIGHTED"] || {}) as BacktestStats,
      tw: (eb["TIER_WEIGHTED"] || {}) as BacktestStats,
    };
  }, [aiSignals]);

  // Per-model backtesting rows — top 6 by win rate.
  const modelBacktest = useMemo(() => {
    if (aiSignals.length === 0) return [];
    const bt = aiSignals[0]?.backtesting || {};
    return Object.entries(bt)
      .map(([name, s]) => ({ name, ...s }))
      .filter((m) => typeof m.winRate === "number")
      .sort((a, b) => (b.winRate || 0) - (a.winRate || 0))
      .slice(0, 6);
  }, [aiSignals]);

  // Per-stock signals from finalConsensus — KEPT (used by the Signal Tracker
  // stats cards and the report download). The Investment Simulator (Issue 13)
  // no longer uses these — it pulls from /api/signals/all (all ~284 stocks)
  // via the /api/backtest/investment-simulator endpoint.
  const stockSignals: StockSignal[] = useMemo(() => {
    return aiSignals
      .map((s) => {
        const fc = s.finalConsensus;
        if (!fc || !fc.entry || fc.signal === "HOLD") return null;
        const target = fc.predictedPriceRange?.max || fc.tp3 || fc.entry;
        const retPct = ((target - fc.entry) / fc.entry) * 100;
        return {
          symbol: s.symbol,
          stockName: s.stockName,
          direction: fc.direction,
          signal: fc.signal as "BUY" | "SELL" | "HOLD",
          entry: fc.entry,
          target,
          sl: fc.sl,
          retPct,
          confidence: fc.confidence,
          agreement: fc.agreement,
          currentPrice: s.currentPrice,
        } as StockSignal;
      })
      .filter(Boolean) as StockSignal[];
  }, [aiSignals]);

  // ─── Issue 13 — Investment Simulator (redesigned) ──────────────────────
  // Uses /api/backtest/investment-simulator which:
  //  - Trades on ALL final-consensus signals (~284) from /api/signals/all
  //    (not just the 8 hardcoded COVERED_SYMBOLS).
  //  - Chooses stocks RANDOMLY (seeded shuffle for determinism).
  //  - Trades on ALL stock data in the OhlcvBar DB (100 KSE-100 stocks).
  //  - Each trade uses the final-ensemble-consensus signal (entry/SL/TP1/2/3).
  //  - Holds for the user's time-period input (day/month/year → trading days).
  //  - Optional monthly SIP adds to the total capital pool.
  // One row in the simulation results table — a real TRADE or a monthly SIP
  // deposit (rendered as its own amber row, in month order).
  interface SimRow {
    tradeNo: number;
    type: "TRADE" | "SIP";
    month: number;
    symbol: string;
    side: "BUY" | "SELL" | "SIP";
    direction: "LONG" | "SHORT" | "SIP";
    entryDate: number;
    entryPrice: number;
    exitDate: number;
    exitPrice: number;
    exitReason: string; // Task 57: "TP3_HIT" | "SL_HIT" | "SL_AFTER_TP1" | "SL_AFTER_TP2" | "TIME_UP" | "SIP_DEPOSIT"
    hit: string; // EXIT type: "TP3" | "SL" | "—" (actual exit, NOT highest TP)
    bestTargetReached: string; // Task 57: HIGHEST TP touched: "TP3" | "TP2" | "TP1" | "—"
    sl: number;
    tp1: number;
    tp2: number;
    tp3: number;
    activeStop: number; // Task 57: the currently-active stop (fixed = sl)
    entryAmount: number;
    exitAmount: number;
    returnPct: number;
    pnl: number;
    grossPnl: number; // Task 57: realized gross P&L
    totalGain: number; // cumulative net P&L up to and including this trade
    isWin: boolean; // Task 57: based on netPnl > 0 (NOT on hit)
    unresolved: boolean; // Task 57: true if TIME_UP (no SL/TP3 by window end)
    nBarsExamined: number; // Task 57: bars scanned after entry
    confidence: number;
  }
  interface SimResponse {
    initialAmount: number;
    finalAmount: number;
    totalPnl: number;
    totalReturnPct: number;
    totalGain: number;
    wins: number;
    losses: number;
    totalSip: number; // total SIP contributed over the whole period
    totalInvested: number; // initial capital + total SIP
    tradeCount: number; // real trades (SIP deposit rows excluded)
    unresolvedCount: number; // Task 57: trades with no SL/TP3 exit by window end
    bestTargetAttainmentRate: number; // Task 57: fraction of trades reaching >= TP1
    rows: SimRow[];
    startDate?: string; // ISO — the chronological window start (1st of N months ago)
    endDate?: string; // ISO — now
    config?: {
      periodValue?: number;
      periodUnit?: string;
      numMonths?: number;
      numTrades?: number;
      monthlySip?: number;
      totalSip?: number;
      totalInvested?: number;
      numSignalsAvailable?: number;
      startDate?: string;
      endDate?: string;
    };
  }

  const [simCapital, setSimCapital] = useState<string>("100000");
  const [simPeriodValue, setSimPeriodValue] = useState<string>("3");
  const [simPeriodUnit, setSimPeriodUnit] = useState<PeriodUnit>("month");
  const [simMonthlySip, setSimMonthlySip] = useState<string>("0");
  const [simNumTrades, setSimNumTrades] = useState<string>("40");
  const [simMinConfidence, setSimMinConfidence] = useState<string>("0");
  const [simDirection, setSimDirection] = useState<"BOTH" | "LONG" | "SHORT">("BOTH");
  const [simResult, setSimResult] = useState<SimResponse | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const runSimulation = async () => {
    const capital = parseFloat(simCapital.replace(/[,\s]/g, ""));
    const periodValue = parseInt(simPeriodValue, 10);
    const monthlySip = parseFloat(simMonthlySip.replace(/[,\s]/g, "")) || 0;
    const numTrades = parseInt(simNumTrades, 10) || 0;
    const minConfidence = parseFloat(simMinConfidence) || 0;
    if (!Number.isFinite(capital) || capital <= 0) {
      toast.error("Enter a valid capital amount");
      return;
    }
    if (!Number.isFinite(periodValue) || periodValue <= 0) {
      toast.error("Enter a valid time period");
      return;
    }
    if (!Number.isFinite(numTrades) || numTrades <= 0) {
      toast.error("Enter a valid number of trades");
      return;
    }
    if (minConfidence < 0 || minConfidence > 100) {
      toast.error("Min confidence must be between 0 and 100");
      return;
    }
    setSimLoading(true);
    try {
      const qs = `capital=${encodeURIComponent(simCapital)}&periodValue=${encodeURIComponent(simPeriodValue)}&periodUnit=${encodeURIComponent(simPeriodUnit)}&monthlySip=${encodeURIComponent(simMonthlySip)}&numTrades=${encodeURIComponent(numTrades)}&minConfidence=${encodeURIComponent(minConfidence)}&direction=${encodeURIComponent(simDirection)}`;
      const r = await fetch(`/api/backtest/investment-simulator?${qs}`);
      const j = await r.json();
      if (j.error) {
        toast.error(j.error);
        return;
      }
      setSimResult(j as SimResponse);
      toast.success(
        `Simulated ${j.tradeCount ?? 0} trades over ${j.config?.numMonths ?? "?"} consecutive months — ROI ${(j.totalReturnPct ?? 0).toFixed(2)}%`
      );
    } catch (e) {
      toast.error("Simulation failed");
    } finally {
      setSimLoading(false);
    }
  };

  const resetSimulation = () => {
    setSimResult(null);
  };

  // Aggregate top-card stats — reconstructed last-1-month performance of the
  // Signal tab's final-consensus signals replayed across ALL DB stocks (via
  // /api/backtest/signal-stats). Falls back to zeros while loading so the 4
  // cards never crash. (Old version read ensStats.fc — the per-stock
  // FINAL_CONSENSUS of ONE of the 8 COVERED_SYMBOLS — which showed 0000 and
  // was unrelated to last month's actual signals.)
  const signalStats = useMemo(() => {
    const d = signalStatsData;
    if (!d) return { total: 0, closed: 0, wins: 0, losses: 0, winRate: 0, avgReturn: 0, best: 0, worst: 0, stocksInDb: 0 };
    return {
      total: d.total,
      closed: d.closed,
      wins: d.wins,
      losses: d.losses,
      winRate: d.winRate,
      avgReturn: d.avgReturnPct,
      best: d.bestPct,
      worst: d.worstPct,
      stocksInDb: d.stocksInDb,
    };
  }, [signalStatsData]);

  // Portfolio tracker — only positions with buyPrice != null && shares > 0
  // are tracked. Closed positions remain in the list and contribute to P&L.
  // Issue 23: keep closed trades visible + reflect them in top card stats.
  //
  // ─── Task 28-C: live quotes for EVERY portfolio symbol ─────────────────
  // Previously livePriceMap was built ONLY from aiSignals (8 hardcoded
  // COVERED_SYMBOLS) — any other held stock had NO live price, so market
  // value / P&L showed "—" and the pie chart had no data. Now every open
  // position + watch-only symbol (deduped) is batch-fetched from
  // /api/psx/live/batch, with 60s auto-refresh + a manual refresh button.
  const portfolioSymbols = useMemo(
    () =>
      Array.from(
        new Set(
          portfolio.map((p) => (p.symbol || "").trim().toUpperCase()).filter(Boolean)
        )
      ),
    [portfolio]
  );
  const {
    prices: portfolioBatchPrices,
    isLoading: portfolioPricesLoading,
    refresh: refreshPortfolioPrices,
    lastUpdated: portfolioPricesUpdatedAt,
  } = useTrackerPortfolioQuotes(portfolioSymbols);

  // Merged live-price map used EVERYWHERE in the Portfolio Tracker tab
  // (stat cards, open-position rows, sector pie). Batch prices take
  // priority; aiSignals prices are the fallback for anything the batch
  // endpoint couldn't resolve.
  const livePriceMap = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of aiSignals) {
      if (s.symbol && typeof s.currentPrice === "number") {
        m[s.symbol.toUpperCase()] = s.currentPrice;
      }
    }
    for (const [sym, price] of Object.entries(portfolioBatchPrices)) {
      if (typeof price === "number" && price > 0) m[sym.toUpperCase()] = price;
    }
    return m;
  }, [aiSignals, portfolioBatchPrices]);

  const portfolioPositions = useMemo(
    () => portfolio.filter((p) => p.buyPrice !== null && p.shares > 0),
    [portfolio]
  );

  const portfolioStats = useMemo(() => {
    let totalValue = 0;
    let totalInvested = 0;
    let totalPnl = 0;
    let openCount = 0;
    let hasLiveForOpen = false;
    let hasAnyPnl = false;

    // Open positions (from portfolio store, shares > 0)
    for (const p of portfolioPositions) {
      const buy = (p.buyPrice as number) || 0;
      const invested = buy * p.shares;
      totalInvested += invested;
      openCount++;
      const live = livePriceMap[p.symbol.toUpperCase()];
      if (typeof live === "number") {
        const val = live * p.shares;
        totalValue += val;
        totalPnl += val - invested;
        hasLiveForOpen = true;
        hasAnyPnl = true;
      }
    }

    // Issue 18: closed trades from the close flow (closedTrades in store)
    // add their net P&L to the totals. They have no remaining market value
    // (shares were sold), but their net P&L contributes to total P&L.
    let closedCount = 0;
    let closedWins = 0;
    let closedNetPnl = 0;
    for (const t of closedTrades) {
      closedCount++;
      closedNetPnl += t.netPnl;
      if (t.netPnl > 0) closedWins++;
    }
    totalPnl += closedNetPnl;
    if (closedCount > 0) hasAnyPnl = true;

    const roiPct = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    const winRate = closedCount > 0 ? (closedWins / closedCount) * 100 : null;

    return {
      total: openCount + closedCount,
      totalValue,
      totalInvested,
      totalPnl,
      roiPct,
      openCount,
      closedCount,
      closedWins,
      winRate,
      hasLiveForOpen,
      hasAnyPnl,
    };
  }, [portfolioPositions, livePriceMap, closedTrades]);

  // Issue 18: sector-wise holding distribution for the pie chart.
  // For each open position: value = (livePrice || buyPrice) × shares.
  // Sector is taken from position.sector (stored at add-time) or from the
  // sectorMap fetched on mount, else falls back to "Other".
  const sectorData = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of portfolioPositions) {
      const live = livePriceMap[p.symbol.toUpperCase()];
      const buy = (p.buyPrice as number) || 0;
      const price = typeof live === "number" ? live : buy;
      if (price <= 0 || p.shares <= 0) continue;
      const value = price * p.shares;
      // Issue: "don't use the Conglomerate … add that stock in other
      // category". normalizeSector() folds Conglomerate(s) + empty/missing
      // into "Others" so the donut never shows a Conglomerate slice.
      const sector = normalizeSector(
        (p.sector && p.sector.trim()) || sectorMap[p.symbol] || "Others"
      );
      m.set(sector, (m.get(sector) || 0) + value);
    }
    const total = Array.from(m.values()).reduce((s, v) => s + v, 0);
    if (total <= 0) return [] as { sector: string; value: number; pct: number }[];
    return Array.from(m.entries())
      .map(([sector, value]) => ({ sector, value, pct: (value / total) * 100 }))
      .sort((a, b) => b.value - a.value);
  }, [portfolioPositions, livePriceMap, sectorMap]);

  // ─── Task 28-C: closed trades — ONE row per stock ──────────────────────
  // Aggregate every close event of a symbol into a single row: number of
  // closes, TOTAL net P&L (green/red), total shares sold, weighted average
  // buy price (Σ buyPrice×shares / Σ shares), last sell price + last close
  // date. The individual close events remain available via the expandable
  // row detail. Per-record net P&L results are untouched — only summed.
  const [expandedClosedSymbol, setExpandedClosedSymbol] = useState<string | null>(null);
  const closedStockRows = useMemo(() => {
    const map = new Map<string, ClosedStockRowData>();
    for (const t of closedTrades) {
      const prev = map.get(t.symbol);
      map.set(
        t.symbol,
        prev
          ? {
              symbol: t.symbol,
              name: t.name || prev.name,
              closes: prev.closes + 1,
              totalNetPnl: prev.totalNetPnl + t.netPnl,
              totalBuyCost: prev.totalBuyCost + t.buyCost,
              totalSharesSold: prev.totalSharesSold + t.shares,
              lastSellPrice: t.closedAt > prev.lastClosedAt ? t.sellPrice : prev.lastSellPrice,
              lastClosedAt: t.closedAt > prev.lastClosedAt ? t.closedAt : prev.lastClosedAt,
              trades: [...prev.trades, t],
            }
          : {
              symbol: t.symbol,
              name: t.name,
              closes: 1,
              totalNetPnl: t.netPnl,
              totalBuyCost: t.buyCost,
              totalSharesSold: t.shares,
              lastSellPrice: t.sellPrice,
              lastClosedAt: t.closedAt,
              trades: [t],
            }
      );
    }
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        trades: [...g.trades].sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1)),
        avgBuy: g.totalSharesSold > 0 ? g.totalBuyCost / g.totalSharesSold : 0,
        totalNetPnlPct: g.totalBuyCost > 0 ? (g.totalNetPnl / g.totalBuyCost) * 100 : 0,
      }))
      .sort((a, b) => (a.lastClosedAt < b.lastClosedAt ? 1 : -1));
  }, [closedTrades]);

  const handleDownload = () => {
    if (!signalStats) return;
    const lines = [
      "Latent.pk — Tracker Report (Real Backtest Data)",
      "Generated: " + new Date().toISOString(),
      "Source: /api/ai-model-signals/[symbol]?refresh=1",
      "Covered: " + COVERED_SYMBOLS.join(", "),
      `Timeframe: ${timeframeLabel}`,
      "",
      `=== SIGNAL TRACKER (Last ${timeframeLabel} Backtest) ===`,
      `Total signals: ${signalStats.total}`,
      `Win rate: ${signalStats.winRate}%`,
      `Avg return: ${fmtPct(signalStats.avgReturn, true)}`,
      `Best trade: ${fmtPct(signalStats.best, true)}`,
      `Worst trade: ${fmtPct(signalStats.worst)}`,
      "",
      "=== PER-STOCK SIGNALS (FINAL CONSENSUS) ===",
      ...stockSignals.map((s) => `${s.symbol} ${s.signal} entry=${s.entry} target=${s.target} ret=${fmtPct(s.retPct, true)} conf=${s.confidence}%`),
      "",
      "=== PORTFOLIO TRACKER (OPEN POSITIONS) ===",
      ...portfolioPositions.map((p) => {
        const side = (p.status || "open") === "open" ? "open" : "closed";
        const close = typeof p.closePrice === "number" ? p.closePrice : null;
        return `${p.symbol} | ${side} | buy: ${p.buyPrice || "—"} | shares: ${p.shares}${close !== null ? ` | close: ${close}` : ""}`;
      }),
      "",
      "=== CLOSED TRADES (FROM PORTFOLIO CLOSE FLOW) ===",
      ...closedTrades.map(
        (t) =>
          `${t.symbol} | buy: ${t.buyPrice} × ${t.shares} = ${Math.round(t.buyCost)} | sell: ${t.sellPrice.toFixed(2)} × ${t.shares} = ${Math.round(t.sellValue)} | commission: ${Math.round(t.commission)} | CGT: ${Math.round(t.cgt)} (${(t.taxRate * 100).toFixed(0)}%) | net P&L: ${Math.round(t.netPnl)} (${t.netPnlPct >= 0 ? "+" : ""}${t.netPnlPct.toFixed(2)}%) | holding: ${t.holdingDays}d | closed: ${t.closedAt}`
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `latent-tracker-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Tracker report downloaded");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0E1A]">
        <div className="max-w-6xl mx-auto p-6 space-y-4">
          <Skeleton className="h-10 w-48 bg-white/[0.04]" />
          <Skeleton className="h-32 w-full bg-white/[0.04]" />
          <Skeleton className="h-64 w-full bg-white/[0.04]" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0E1A]">
      <main className="px-4 md:px-6 py-6 max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#F4F7FB]">{t("tab.tracker.title")}</h1>
            <p className="text-sm text-[#94A3B8] mt-1">
              {t("tab.tracker.sub")}
            </p>
          </div>
          <Button
            onClick={handleDownload}
            className="bg-[#00E676] text-[#0A0E1A] hover:bg-[#22E881] font-semibold"
          >
            <Download className="h-4 w-4 mr-1.5" />
            Generate report
          </Button>
        </div>

        <Tabs defaultValue="signal">
          <TabsList className="bg-[#131829] border border-white/[0.08] p-1 h-auto">
            <TabsTrigger value="signal" className="data-[state=active]:bg-[#00E676]/10 data-[state=active]:text-[#00E676] text-[#94A3B8] text-xs gap-1.5">
              <Zap className="h-3 w-3" /> Signal Tracker
            </TabsTrigger>
            <TabsTrigger value="portfolio" className="data-[state=active]:bg-[#00E676]/10 data-[state=active]:text-[#00E676] text-[#94A3B8] text-xs gap-1.5">
              <Briefcase className="h-3 w-3" /> Portfolio Tracker
            </TabsTrigger>
          </TabsList>

          {/* Signal Tracker */}
          <TabsContent value="signal" className="mt-4">
            {!signalStats ? (
              <Card className="bg-[#131829] border-white/[0.08]">
                <CardContent className="p-12 text-center">
                  <Brain className="h-12 w-12 text-[#00E676]/30 mx-auto mb-3" />
                  <h3 className="font-semibold text-[#F4F7FB] mb-1">Backtest data unavailable</h3>
                  <p className="text-xs text-[#94A3B8]">
                    Run <code className="text-[#00E676]">python3 scripts/train_all_with_backtesting.py</code> to populate model predictions.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* ─── Issue 17: Investment simulator moved to the TOP ─── */}
                <Card className="bg-[#131829] border-[#00E676]/20 mb-5">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-1.5 mb-1">
                      <Wallet className="h-3.5 w-3.5 text-[#00E676]" />
                      <h3 className="font-semibold text-[#F4F7FB] text-sm">Investment simulator</h3>
                      <Badge variant="outline" className="text-[8px] py-0 h-3.5 border-[#00E676]/30 text-[#00E676]/80 ml-1">
                        TOP
                      </Badge>
                    </div>
                    <p className="text-xs text-[#94A3B8] mb-3">
                      Enter a starting amount — we&apos;ll roll it through your chosen number of
                      trades ({simNumTrades || "—"} requested) across all actionable signals in our
                      database, compounding realized gains trade-over-trade. A monthly SIP deposits
                      at the 1st of each month after the start month (including the current partial
                      month); trades are spread evenly across the whole period so they never cluster
                      in a single day/week, and the count is always fulfilled.
                    </p>

                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 mb-2 items-end">
                      {/* Investment amount */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          Investment (PKR)
                        </label>
                        <div className="flex items-center gap-1.5 bg-[#0A0E1A] border border-white/[0.08] rounded-md px-3 py-2 focus-within:border-[#00E676]/40">
                          <span className="text-xs text-[#64748B] font-mono">Rs.</span>
                          <Input
                            value={simCapital}
                            onChange={(e) => setSimCapital(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") runSimulation();
                            }}
                            placeholder="100000"
                            inputMode="decimal"
                            className="h-7 w-full min-w-0 border-0 bg-transparent p-0 text-sm font-mono text-[#F4F7FB] focus-visible:ring-0"
                          />
                        </div>
                      </div>
                      {/* Time period: value + unit */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          Time period
                        </label>
                        <div className="flex items-center gap-1">
                          <Input
                            value={simPeriodValue}
                            onChange={(e) => setSimPeriodValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") runSimulation();
                            }}
                            placeholder="3"
                            inputMode="numeric"
                            className="h-9 w-12 shrink-0 bg-[#0A0E1A] border-white/[0.08] text-sm font-mono text-[#F4F7FB] focus-visible:ring-0 focus-visible:border-[#00E676]/40"
                          />
                          <select
                            value={simPeriodUnit}
                            onChange={(e) => setSimPeriodUnit(e.target.value as PeriodUnit)}
                            aria-label="Time period unit"
                            className="h-9 flex-1 min-w-0 bg-[#0A0E1A] border border-white/[0.08] rounded-md px-1.5 text-xs font-mono text-[#F4F7FB] focus:outline-none focus:border-[#00E676]/40"
                          >
                            {PERIOD_UNITS.map((u) => (
                              <option key={u.value} value={u.value} className="bg-[#0A0E1A]">
                                {u.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {/* Monthly SIP */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          Monthly SIP
                        </label>
                        <div className="flex items-center gap-1.5 bg-[#0A0E1A] border border-white/[0.08] rounded-md px-3 py-2 focus-within:border-[#00E676]/40">
                          <PiggyBank className="h-3 w-3 text-[#FBBF24] shrink-0" />
                          <Input
                            value={simMonthlySip}
                            onChange={(e) => setSimMonthlySip(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") runSimulation();
                            }}
                            placeholder="0"
                            inputMode="decimal"
                            className="h-7 w-full min-w-0 border-0 bg-transparent p-0 text-sm font-mono text-[#F4F7FB] focus-visible:ring-0"
                          />
                        </div>
                      </div>
                      {/* No. of trades */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          No. of trades
                        </label>
                        <Input
                          value={simNumTrades}
                          onChange={(e) => setSimNumTrades(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") runSimulation();
                          }}
                          placeholder="40"
                          inputMode="numeric"
                          className="h-9 bg-[#0A0E1A] border-white/[0.08] text-sm font-mono text-[#F4F7FB] focus-visible:ring-0 focus-visible:border-[#00E676]/40"
                        />
                      </div>
                      {/* Min confidence */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          Min confidence
                        </label>
                        <Input
                          value={simMinConfidence}
                          onChange={(e) => setSimMinConfidence(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") runSimulation();
                          }}
                          placeholder="0"
                          inputMode="numeric"
                          className="h-9 bg-[#0A0E1A] border-white/[0.08] text-sm font-mono text-[#F4F7FB] focus-visible:ring-0 focus-visible:border-[#00E676]/40"
                        />
                      </div>
                      {/* Direction toggle */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] uppercase tracking-wider text-[#64748B]">
                          Direction
                        </label>
                        <div className="flex bg-[#0A0E1A] border border-white/[0.08] rounded-md overflow-hidden">
                          {(["BOTH", "LONG", "SHORT"] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setSimDirection(d)}
                              aria-pressed={simDirection === d}
                              className={`flex-1 px-1.5 py-2 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
                                simDirection === d
                                  ? "bg-[#00E676]/15 text-[#00E676]"
                                  : "text-[#64748B] hover:text-[#94A3B8]"
                              }`}
                            >
                              {d === "BOTH" ? "Both" : d === "LONG" ? "Long" : "Short"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {/* Action row */}
                    <div className="flex flex-wrap items-center gap-2 mb-4">
                      <Button
                        onClick={runSimulation}
                        disabled={simLoading}
                        className="bg-[#00E676] text-[#0A0E1A] hover:bg-[#22E881] font-semibold h-9"
                      >
                        {simLoading ? (
                          <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5 mr-1.5" />
                        )}
                        {simLoading ? "Simulating…" : "Simulate"}
                      </Button>
                      {simResult && (
                        <Button
                          onClick={resetSimulation}
                          variant="outline"
                          className="border-white/[0.12] text-[#94A3B8] hover:text-[#F4F7FB] h-9"
                        >
                          <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                          Reset
                        </Button>
                      )}
                      <div className="text-[10px] text-[#64748B] ml-auto self-center">
                        {simDirection === "BOTH"
                          ? "Buy + Sell"
                          : simDirection === "LONG"
                            ? "Long (BUY) only"
                            : "Short (SELL) only"}
                        {parseFloat(simMinConfidence) > 0
                          ? ` · confidence ≥ ${simMinConfidence}`
                          : ""} · consecutive monthly · compounded
                      </div>
                    </div>

                    {simResult && (
                      <>
                        {/* Summary line — chronological window + compounding result */}
                        <div className="rounded-lg border border-white/[0.06] bg-[#0A0E1A] p-3 mb-3">
                          <p className="text-sm text-[#F4F7FB] leading-relaxed">
                            Starting{" "}
                            <span className="font-mono font-bold text-[#94A3B8]">
                              {simResult.startDate ? new Date(simResult.startDate).toLocaleDateString("en-PK", { year: "numeric", month: "short", day: "2-digit" }) : "—"}
                              {" → "}
                              {simResult.endDate ? new Date(simResult.endDate).toLocaleDateString("en-PK", { year: "numeric", month: "short", day: "2-digit" }) : "—"}
                            </span>{" "}
                            with{" "}
                            <span className="font-mono font-bold text-[#00E676]">{fmtPkr(simResult.initialAmount)}</span>{" "}
                            + {simResult.tradeCount} compounding trades
                            {simResult.totalSip > 0 && (
                              <> + <span className="font-mono font-semibold text-[#FBBF24]">{fmtPkr(simResult.totalSip)}</span> SIP</>
                            )}, your final amount would be{" "}
                            <span className={`font-mono font-bold ${simResult.totalPnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                              {fmtPkr(simResult.finalAmount)}
                            </span>{" "}
                            (
                            <span className={`font-mono font-bold ${simResult.totalPnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                              {simResult.totalPnl >= 0 ? "+" : ""}
                              {simResult.totalReturnPct.toFixed(2)}% {simResult.totalPnl >= 0 ? "gain" : "loss"}
                            </span>
                            )
                          </p>
                          <div className="flex flex-wrap items-center gap-4 mt-2 text-[11px]">
                            <span className="text-[#94A3B8]" title="Running sum of realized NET P&L of trades entered so far (after the simulator's commission 0.15% x2, slippage 0.15%, CGT 15% on gains). SIP deposits add PKR 0.">
                              Total gain:{" "}
                              <span className={`font-mono font-semibold ${simResult.totalGain >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                                {simResult.totalGain >= 0 ? "+" : ""}{fmtPkr(simResult.totalGain)}
                              </span>
                            </span>
                            <span className="text-[#94A3B8]">
                              Total SIP: <span className="font-mono font-semibold text-[#FBBF24]">+{fmtPkr(simResult.totalSip)}</span>
                            </span>
                            <span className="text-[#94A3B8]">
                              Total invested: <span className="font-mono font-semibold text-[#F4F7FB]">{fmtPkr(simResult.totalInvested)}</span>
                            </span>
                            <span className="text-[#94A3B8]">
                              Wins: <span className="font-mono text-[#00E676]">{simResult.wins}</span>
                            </span>
                            <span className="text-[#94A3B8]">
                              Losses: <span className="font-mono text-[#FF5C5C]">{simResult.losses}</span>
                            </span>
                            <span className="text-[#94A3B8]" title="Wins / (wins + losses). A win is NET P&L > 0 after the simulator's costs — a trade that touched TP2 then exited at SL counts as a LOSS if its net P&L is negative.">
                              Win rate:{" "}
                              <span className="font-mono text-[#F4F7FB]">
                                {simResult.wins + simResult.losses > 0
                                  ? ((simResult.wins / (simResult.wins + simResult.losses)) * 100).toFixed(1)
                                  : "0.0"}
                                %
                              </span>
                            </span>
                          </div>
                        </div>

                        {/* Trade-by-trade table — full detail per the user spec:
                            symbol, entry date/time, closing date/time, entry
                            price, closing price, HIT (what hit — SL or TP3/2/1
                            per the TP rule), SL, TP1, TP2, TP3, W/L, entry
                            amount (compounded), P&L, total gain (cumulative),
                            exit amount. Horizontal scroll on small screens. */}
                        <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-md border border-white/[0.06]">
                          <table className="w-full text-sm min-w-[1180px]">
                            <thead className="sticky top-0 bg-[#131829] z-10">
                              <tr className="text-[10px] uppercase tracking-wider text-[#64748B] border-b border-white/[0.06]">
                                <th className="text-left py-2 px-2 font-semibold sticky left-0 bg-[#131829] z-20">#</th>
                                <th className="text-left py-2 px-2 font-semibold">Symbol</th>
                                <th className="text-left py-2 px-2 font-semibold">Side</th>
                                <th className="text-left py-2 px-2 font-semibold">Entry date</th>
                                <th className="text-left py-2 px-2 font-semibold">Closing date</th>
                                <th className="text-right py-2 px-2 font-semibold">Entry price</th>
                                <th className="text-right py-2 px-2 font-semibold">Closing price</th>
                                <th className="text-center py-2 px-2 font-semibold">HIT</th>
                                <th className="text-right py-2 px-2 font-semibold">SL</th>
                                <th className="text-right py-2 px-2 font-semibold">TP1</th>
                                <th className="text-right py-2 px-2 font-semibold">TP2</th>
                                <th className="text-right py-2 px-2 font-semibold">TP3</th>
                                <th className="text-center py-2 px-2 font-semibold">W/L</th>
                                <th className="text-right py-2 px-2 font-semibold">Entry amount</th>
                                <th className="text-right py-2 px-2 font-semibold">P&amp;L</th>
                                <th className="text-right py-2 px-2 font-semibold">Total gain</th>
                                <th className="text-right py-2 px-2 font-semibold">Exit amount</th>
                              </tr>
                            </thead>
                            <tbody>
                              {simResult.rows.map((r) =>
                                r.type === "SIP" ? (
                                  <tr key={`sip-${r.tradeNo}`} className="border-b border-white/[0.04] bg-[#FBBF24]/[0.06]">
                                    <td className="py-2 px-2 font-mono text-[#64748B] sticky left-0 bg-[#131829]/95">{r.tradeNo}</td>
                                    <td className="py-2 px-2 font-mono font-semibold text-[#FBBF24]" colSpan={12}>
                                      Month {r.month} SIP deposit
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono text-[#FBBF24]">
                                      +{fmtPkr(r.entryAmount)}
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono text-[#64748B]">—</td>
                                    <td className="py-2 px-2 text-right font-mono text-[#64748B]">—</td>
                                    <td className="py-2 px-2 text-right font-mono text-[#FBBF24]">
                                      +{fmtPkr(r.exitAmount)}
                                    </td>
                                  </tr>
                                ) : (
                                  <tr key={r.tradeNo} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                                    <td className="py-2 px-2 font-mono text-[#64748B] sticky left-0 bg-[#131829]/95">{r.tradeNo}</td>
                                    <td className="py-2 px-2 font-mono font-semibold text-[#F4F7FB]">{r.symbol}</td>
                                    <td className="py-2 px-2">
                                      <Badge
                                        variant="outline"
                                        className={`text-[9px] py-0 h-4 ${r.side === "BUY" ? "border-[#00E676]/40 text-[#00E676]" : "border-[#FF5C5C]/40 text-[#FF5C5C]"}`}
                                      >
                                        {r.side}
                                      </Badge>
                                    </td>
                                    <td className="py-2 px-2 text-left font-mono text-[11px] text-[#94A3B8] whitespace-nowrap">
                                      {r.entryDate ? new Date(r.entryDate).toLocaleDateString("en-PK", { month: "short", day: "2-digit", year: "2-digit" }) : "—"}
                                    </td>
                                    <td className="py-2 px-2 text-left font-mono text-[11px] text-[#94A3B8] whitespace-nowrap">
                                      {r.exitDate ? new Date(r.exitDate).toLocaleDateString("en-PK", { month: "short", day: "2-digit", year: "2-digit" }) : "—"}
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#F4F7FB]">{r.entryPrice.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#F4F7FB]">{r.exitPrice.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-center">
                                      <Badge
                                        variant="outline"
                                        className={`text-[9px] py-0 h-4 ${
                                          r.exitReason === "SL_HIT" || r.exitReason === "SL_AFTER_TP1" || r.exitReason === "SL_AFTER_TP2"
                                            ? "border-[#FF5C5C]/40 text-[#FF5C5C]"
                                          : r.exitReason === "TP3_HIT" ? "border-[#00E676]/50 text-[#00E676]"
                                          : r.exitReason === "TIME_UP" ? "border-[#FBBF24]/40 text-[#FBBF24]"
                                          : "border-white/[0.12] text-[#64748B]"
                                        }`}
                                        title={`Exit: ${r.exitReason} · Best target reached: ${r.bestTargetReached ?? "—"} · Bars scanned: ${r.nBarsExamined ?? 0}${r.unresolved ? " · UNRESOLVED (time-up)" : ""}`}
                                      >
                                        {r.exitReason === "TIME_UP" ? "TIME" : r.exitReason}
                                      </Badge>
                                      {r.bestTargetReached && r.bestTargetReached !== "—" && r.type === "TRADE" && (
                                        <div className="text-[8px] text-[#64748B] mt-0.5">best: {r.bestTargetReached}</div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#FF5C5C]/80">{r.sl.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#FBBF24]/80">{r.tp1.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#2DD4FF]/80">{r.tp2.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#00E676]/80">{r.tp3.toFixed(2)}</td>
                                    <td className="py-2 px-2 text-center">
                                      <span className={`text-[11px] font-mono font-bold ${r.isWin ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                                        {r.isWin ? "W" : "L"}
                                      </span>
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono text-[11px] text-[#94A3B8]">{fmtPkr(r.entryAmount)}</td>
                                    <td className={`py-2 px-2 text-right font-mono text-[11px] font-semibold ${r.pnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                                      {r.pnl >= 0 ? "+" : ""}{fmtPkr(r.pnl)}
                                    </td>
                                    <td className={`py-2 px-2 text-right font-mono text-[11px] font-semibold ${r.totalGain >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                                      {r.totalGain >= 0 ? "+" : ""}{fmtPkr(r.totalGain)}
                                    </td>
                                    <td className={`py-2 px-2 text-right font-mono text-[11px] font-semibold ${r.pnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                                      {fmtPkr(r.exitAmount)}
                                    </td>
                                  </tr>
                                )
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>

                {/* Issue 13: removed the "Backtest" timeframe selector (TIMEFRAMES)
                    from the portfolio tracker — per user spec "portfolio tracker
                    remove backtest". The Investment Simulator above is the
                    replacement simulation UI. */}
                <div className="flex items-center gap-2 text-[11px] text-[#64748B] ml-auto flex-wrap">
                    <Badge variant="outline" className="text-[9px] py-0 h-4 border-[#00E676]/40 text-[#00E676]">
                      LIVE
                    </Badge>
                    <span>
                      Last {timeframeLabel} backtest · {signalStats.stocksInDb || "all"} stocks in our database · final consensus ensemble · {signalStats.total} signals ({signalStats.closed} closed){signalStatsLoading ? " · loading…" : ""}
                    </span>
                  </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
                  <Card className="bg-gradient-to-br from-[#00E676]/[0.07] to-[#131829] border-[#00E676]/20">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Total signals</span>
                        <Zap className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className="text-3xl font-bold text-[#F4F7FB] font-mono">{signalStats.total}</div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">
                        {signalStats.wins}W / {signalStats.losses}L · ensemble final consensus
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Win rate</span>
                        <Trophy className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className="text-3xl font-bold text-[#00E676] font-mono">{signalStats.winRate}%</div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">across {signalStats.closed} closed trades</div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Avg return</span>
                        <TrendingUp className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className={`text-3xl font-bold font-mono ${signalStats.avgReturn >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                        {fmtPct(signalStats.avgReturn, true)}
                      </div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">per trade, last {timeframeLabel}</div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Best / worst</span>
                        <Target className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className="flex items-baseline gap-2 font-mono">
                        <span className="text-lg font-bold text-[#00E676]">{fmtPct(signalStats.best, true)}</span>
                        <span className="text-[#64748B] text-xs">/</span>
                        <span className="text-lg font-bold text-[#FF5C5C]">{fmtPct(signalStats.worst)}</span>
                      </div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">best trade / worst trade</div>
                    </CardContent>
                  </Card>
                </div>

                {/* Issue 14: Signal History — final ensemble consensus for ALL
                    ~361 stocks (not the hardcoded 8). Fetches /api/signals/all,
                    which already overlays LIVE prices + evaluates the TP1/TP2/TP3
                    /SL outcome server-side. Filters: outcome, min confidence,
                    plus sort by R:R / confidence / live P&L. */}
                <Card className="bg-[#131829] border-white/[0.08] mb-5">
                  <CardContent className="p-0">
                    <div className="p-4 border-b border-white/[0.06]">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div>
                          <h3 className="font-semibold text-[#F4F7FB] flex items-center gap-1.5">
                            <History className="h-4 w-4 text-[#00E676]" />
                            Signal History
                          </h3>
                          <p className="text-xs text-[#94A3B8] mt-0.5">
                            Final ensemble consensus across {signalHistory.length} PSX stocks · live price overlay · TP/SL outcome evaluated
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => refreshHistory(true)}
                          disabled={historyLoading}
                          className="border-white/[0.12] text-[#94A3B8] hover:text-[#F4F7FB] h-8"
                        >
                          <RefreshCw className={`h-3 w-3 mr-1.5 ${historyLoading ? "animate-spin" : ""}`} />
                          {t("common.refresh")}
                        </Button>
                      </div>

                      {/* Filters */}
                      <div className="flex flex-wrap items-end gap-3 mt-3">
                        <div>
                          <label className="text-[10px] uppercase tracking-wider text-[#64748B] block mb-1">Outcome</label>
                          <select
                            value={outcomeFilter}
                            onChange={(e) => setOutcomeFilter(e.target.value as "ALL" | "TP" | "SL" | "ACTIVE")}
                            className="bg-[#0A0E1A] border border-white/[0.12] rounded px-2 py-1 text-[#F4F7FB] text-xs w-[110px]"
                          >
                            <option value="ALL">All</option>
                            <option value="TP">TP hit</option>
                            <option value="SL">SL hit</option>
                            <option value="ACTIVE">Active</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider text-[#64748B] block mb-1">Sort by</label>
                          <select
                            value={historySort}
                            onChange={(e) => setHistorySort(e.target.value as "rr" | "conf" | "pnl")}
                            className="bg-[#0A0E1A] border border-white/[0.12] rounded px-2 py-1 text-[#F4F7FB] text-xs w-[150px]"
                          >
                            <option value="rr">R:R (high → low)</option>
                            <option value="conf">Confidence (high → low)</option>
                            <option value="pnl">Live P&amp;L % (high → low)</option>
                          </select>
                        </div>
                        <div className="flex-1 min-w-[180px]">
                          <label className="text-[10px] uppercase tracking-wider text-[#64748B] block mb-1">
                            Min confidence: <span className="text-[#00E676] font-mono">{confFilter}%</span>
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={confFilter}
                            onChange={(e) => setConfFilter(parseInt(e.target.value))}
                            className="w-full accent-[#00E676] h-1"
                          />
                        </div>
                        <div className="text-[10px] text-[#64748B] ml-auto self-center">
                          {filteredHistory.length} of {signalHistory.length} signals
                        </div>
                      </div>
                    </div>

                    {historyError ? (
                      <div className="p-6 text-center text-xs text-[#FF5C5C]">{historyError}</div>
                    ) : historyLoading ? (
                      <div className="p-6 space-y-2">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <Skeleton key={i} className="h-8 w-full bg-white/[0.04]" />
                        ))}
                      </div>
                    ) : (
                      <div className="overflow-x-auto max-h-96 overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-[#131829]">
                            <tr className="text-[10px] uppercase tracking-wider text-[#64748B] border-b border-white/[0.06]">
                              <th className="text-left py-2 px-3 font-semibold">Symbol</th>
                              <th className="text-left py-2 px-3 font-semibold">Side</th>
                              <th className="text-right py-2 px-3 font-semibold">{t("common.entry")}</th>
                              <th className="text-right py-2 px-3 font-semibold">Live</th>
                              <th className="text-right py-2 px-3 font-semibold">SL</th>
                              <th className="text-right py-2 px-3 font-semibold">TP1</th>
                              <th className="text-right py-2 px-3 font-semibold">TP2</th>
                              <th className="text-right py-2 px-3 font-semibold">TP3</th>
                              <th className="text-right py-2 px-3 font-semibold">R:R</th>
                              <th className="text-right py-2 px-3 font-semibold">Conf.</th>
                              <th className="text-left py-2 px-3 font-semibold">Outcome</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredHistory.length === 0 && (
                              <tr>
                                <td colSpan={11} className="py-6 text-center text-[#64748B] text-xs">
                                  No signals match the current filters.
                                </td>
                              </tr>
                            )}
                            {filteredHistory.map((s) => {
                              const isBuy = s.signal === "BUY";
                              const outcomeClass =
                                s.outcome === "TP3_HIT"
                                  ? "bg-[#00E676]/15 border-[#00E676]/40 text-[#00E676]"
                                  : s.outcome === "TP2_HIT"
                                  ? "bg-[#00E676]/10 border-[#00E676]/30 text-[#00E676]"
                                  : s.outcome === "TP1_HIT"
                                  ? "bg-[#00E676]/8 border-[#00E676]/25 text-[#00E676]/90"
                                  : s.outcome === "SL_HIT"
                                  ? "bg-[#FF5C5C]/15 border-[#FF5C5C]/40 text-[#FF5C5C]"
                                  : "bg-white/[0.04] border-white/[0.12] text-[#94A3B8]";
                              const pnlColor = s.pnlPct >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]";
                              return (
                                <tr key={s.symbol} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                                  <td className="py-2.5 px-3 font-mono font-semibold text-[#F4F7FB]">
                                    {s.symbol}
                                    {s.stockName && s.stockName !== s.symbol && (
                                      <div className="text-[9px] text-[#64748B] font-normal truncate max-w-[120px]">{s.stockName}</div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <Badge variant="outline" className={`text-[9px] py-0 h-4 ${isBuy ? "border-[#00E676]/40 text-[#00E676]" : "border-[#FF5C5C]/40 text-[#FF5C5C]"}`}>
                                      {s.signal}
                                    </Badge>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#94A3B8]">{s.entry.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#F4F7FB]">
                                    {s.livePrice != null ? s.livePrice.toFixed(2) : <span className="text-[#64748B]">—</span>}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#FF5C5C]/80">{s.sl.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#00E676]/80">{s.tp1.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#00E676]/90">{s.tp2.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#00E676]">{s.tp3.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#94A3B8]">{s.riskReward.toFixed(2)}</td>
                                  <td className="py-2.5 px-3 text-right font-mono text-[#94A3B8]">{s.confidence}%</td>
                                  <td className="py-2.5 px-3">
                                    <Badge variant="outline" className={`text-[9px] py-0 h-4 border ${outcomeClass}`}>
                                      {s.outcome.replace("_", " ")}
                                      <span className={`ml-1 font-mono ${pnlColor}`}>
                                        {s.pnlPct >= 0 ? "+" : ""}{s.pnlPct.toFixed(2)}%
                                      </span>
                                    </Badge>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </TabsContent>

          {/* Portfolio Tracker */}
          <TabsContent value="portfolio" className="mt-4">
            {portfolioPositions.length === 0 && closedTrades.length === 0 ? (
              <Card className="bg-[#131829] border-white/[0.08]">
                <CardContent className="p-12 text-center">
                  <Briefcase className="h-12 w-12 text-[#00E676]/30 mx-auto mb-3" />
                  <h3 className="font-semibold text-[#F4F7FB] mb-1">No portfolio positions yet</h3>
                  <p className="text-xs text-[#94A3B8]">
                    Add stocks with buy prices and share counts to see your live P&amp;L, win rate, and ROI% here.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* Task 28-C: live-price refresh — the batch endpoint covers
                    EVERY portfolio symbol (not just the 8 covered ones) and
                    auto-refreshes every 60s. */}
                <div className="flex items-center justify-end gap-2 mb-3 flex-wrap">
                  {portfolioPricesUpdatedAt && (
                    <span className="text-[10px] text-[#64748B] font-mono">
                      Live prices updated{" "}
                      {portfolioPricesUpdatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={refreshPortfolioPrices}
                    disabled={portfolioPricesLoading}
                    className="border-white/[0.12] text-[#94A3B8] hover:text-[#F4F7FB] h-7"
                  >
                    <RefreshCw
                      className={`h-3 w-3 mr-1.5 ${portfolioPricesLoading ? "animate-spin" : ""}`}
                    />
                    {t("common.refresh")}
                  </Button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Total value</span>
                        <Briefcase className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className="text-2xl font-bold text-[#F4F7FB] font-mono">
                        {portfolioStats.hasAnyPnl ? fmtPkr(portfolioStats.totalValue) : "—"}
                      </div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">
                        invested {fmtPkr(portfolioStats.totalInvested)}
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Total P&amp;L</span>
                        {portfolioStats.totalPnl >= 0 ? (
                          <TrendingUp className="h-3 w-3 text-[#00E676]" />
                        ) : (
                          <TrendingDown className="h-3 w-3 text-[#FF5C5C]" />
                        )}
                      </div>
                      <div className={`text-2xl font-bold font-mono ${portfolioStats.totalPnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                        {portfolioStats.hasAnyPnl ? `${portfolioStats.totalPnl >= 0 ? "+" : ""}${fmtPkr(portfolioStats.totalPnl)}` : "—"}
                      </div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">
                        ROI{" "}
                        <span className={portfolioStats.roiPct >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}>
                          {portfolioStats.hasAnyPnl ? `${portfolioStats.roiPct >= 0 ? "+" : ""}${portfolioStats.roiPct.toFixed(2)}%` : "—"}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Win rate</span>
                        <Trophy className="h-3 w-3 text-[#00E676]" />
                      </div>
                      {portfolioStats.winRate !== null ? (
                        <div className="text-2xl font-bold text-[#00E676] font-mono">
                          {portfolioStats.winRate.toFixed(1)}%
                        </div>
                      ) : (
                        <div className="text-2xl font-bold text-[#94A3B8] font-mono">—</div>
                      )}
                      <div className="text-[10px] text-[#94A3B8] mt-1">
                        {portfolioStats.closedCount > 0
                          ? `${portfolioStats.closedWins}/${portfolioStats.closedCount} closed`
                          : "no closed trades yet"}
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-[#131829] border-white/[0.08]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Positions</span>
                        <Activity className="h-3 w-3 text-[#00E676]" />
                      </div>
                      <div className="text-2xl font-bold text-[#F4F7FB] font-mono">{portfolioStats.total}</div>
                      <div className="text-[10px] text-[#94A3B8] mt-1">
                        <span className="text-amber-400">{portfolioStats.openCount} open</span>
                        {" · "}
                        <span className="text-[#94A3B8]">{portfolioStats.closedCount} closed</span>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Issue 18: SVG pie chart — sector-wise holding distribution */}
                <Card className="bg-[#131829] border-white/[0.08] mb-5">
                  <CardContent className="p-5">
                    <div className="flex items-center gap-1.5 mb-3">
                      <PieChartIcon className="h-4 w-4 text-[#00E676]" />
                      <h3 className="font-semibold text-[#F4F7FB] text-sm">Sector-wise holding distribution</h3>
                    </div>
                    <p className="text-xs text-[#94A3B8] mb-4">
                      Breakdown of your open positions by sector, weighted by current market value
                      (live price × shares). Useful for spotting concentration risk (e.g., 80% Cement, 20% Oil &amp; Gas).
                    </p>
                    {sectorData.length === 0 ? (
                      <div className="text-center py-8 text-xs text-[#64748B]">
                        No open positions with a market value yet — add buy prices + share counts to populate the chart.
                      </div>
                    ) : (
                      <div className="flex flex-col md:flex-row items-center gap-6">
                        <SectorPieChart data={sectorData} />
                        <div className="flex-1 w-full space-y-2">
                          {sectorData.map((d, i) => (
                            <div key={d.sector} className="flex items-center justify-between text-xs gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="h-3 w-3 rounded-sm shrink-0"
                                  style={{ background: SECTOR_COLORS[i % SECTOR_COLORS.length] }}
                                />
                                <span className="text-[#F4F7FB] font-semibold truncate">{d.sector}</span>
                              </div>
                              <div className="flex items-center gap-3 font-mono shrink-0">
                                <span className="text-[#94A3B8]">{fmtPkr(d.value)}</span>
                                <span className="text-[#00E676] font-semibold w-14 text-right">
                                  {d.pct.toFixed(1)}%
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Issue 18: Open positions card (Close/Reopen removed — closing is now done from PortfolioTab) */}
                <Card className="bg-[#131829] border-white/[0.08] mb-5">
                  <CardContent className="p-0">
                    <div className="p-4 border-b border-white/[0.06]">
                      <h3 className="font-semibold text-[#F4F7FB]">Open positions ({portfolioPositions.length})</h3>
                      <p className="text-xs text-[#94A3B8] mt-0.5">
                        Live P&amp;L from current PSX prices for every held stock · to close a position, use the
                        wallet-icon close flow in the <span className="text-[#00E676]">Portfolio</span> tab.
                      </p>
                    </div>
                    <div className="divide-y divide-white/[0.04]">
                      {portfolioPositions.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[#64748B]">
                          No open positions yet. Add stocks with shares &gt; 0 to start tracking.
                        </div>
                      ) : (
                        portfolioPositions.map((p) => (
                          <PortfolioRow
                            key={p.symbol}
                            position={p}
                            livePrice={livePriceMap[p.symbol.toUpperCase()]}
                            sectorLabel={normalizeSector(
                              (p.sector && p.sector.trim()) ||
                              sectorMap[p.symbol] ||
                              "Others"
                            )}
                          />
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Task 28-C: closed trades — ONE row per stock (aggregated
                    across every close event). Click a row to expand the
                    individual closes. */}
                <Card className="bg-[#131829] border-white/[0.08]">
                  <CardContent className="p-0">
                    <div className="p-4 border-b border-white/[0.06]">
                      <h3 className="font-semibold text-[#F4F7FB]">
                        Closed trades ({closedStockRows.length} {closedStockRows.length === 1 ? "stock" : "stocks"} ·{" "}
                        {closedTrades.length} {closedTrades.length === 1 ? "close" : "closes"})
                      </h3>
                      <p className="text-xs text-[#94A3B8] mt-0.5">
                        One row per stock — totals across every close made via the Portfolio tab&apos;s close flow
                        (broker commission 0.15% × sell × 2, CGT 15% if ≤12mo / 0% if &gt;12mo). Click a row
                        to expand each close event.
                      </p>
                    </div>
                    <div className="divide-y divide-white/[0.04]">
                      {closedStockRows.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[#64748B]">
                          No closed trades yet. Close a position from the Portfolio tab to see it here.
                        </div>
                      ) : (
                        closedStockRows.map((row) => (
                          <ClosedStockRow
                            key={row.symbol}
                            row={row}
                            expanded={expandedClosedSymbol === row.symbol}
                            onToggle={() =>
                              setExpandedClosedSymbol((s) => (s === row.symbol ? null : row.symbol))
                            }
                          />
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </TabsContent>
        </Tabs>

        <div className="rounded-lg bg-[#0A0E1A] border border-white/[0.06] p-3 text-[11px] text-[#64748B] leading-relaxed mt-6">
          <span className="text-[#94A3B8] font-semibold">Tracker note:</span> Signal tracker
          stats are sourced live from <code className="text-[#00E676]">/api/ai-model-signals/[symbol]?refresh=1&amp;timeframe={timeframe}</code> —
          the ensemble final consensus backtest across all stocks in our database. Notifications fire
          when a tracked signal hits TP or SL. Portfolio tracker shows open positions and closed trades from the
          Portfolio tab close flow; the pie chart visualises sector concentration.
        </div>
      </main>
    </div>
  );
}

// ─── Issue 18: SVG-based donut pie chart for sector distribution ──────────
// Task 28-C: brighter, high-distinction categorical palette — 14 vivid
// colors with strong contrast on the #131829 card, alternating warm/cool
// hues so no two ADJACENT slices look similar (same-family hues such as
// yellow/amber or green/mint are spread far apart in the list). The legend
// swatches use the exact same index mapping (SECTOR_COLORS[i % len]) as the
// pie slices themselves, so a sector keeps its color in both places.
const SECTOR_COLORS = [
  "#00E676", //  1 vivid green
  "#FFD60A", //  2 bright yellow
  "#2DD4FF", //  3 electric cyan
  "#FF5C5C", //  4 coral red
  "#06D6A0", //  5 bright teal
  "#FF8C42", //  6 tangerine orange
  "#F72585", //  7 hot magenta
  "#B4F461", //  8 lime
  "#C77DFF", //  9 vivid violet
  "#FF5D8F", // 10 salmon pink
  "#FFB627", // 11 golden amber
  "#8AFFC1", // 12 mint
  "#F4F7FB", // 13 ice white
  "#FF7EDB", // 14 orchid pink
];

function SectorPieChart({ data }: { data: { sector: string; value: number; pct: number }[] }) {
  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const r = 65;
  const innerR = 30; // donut hole

  // SVG arc path for a donut slice spanning [startPct, startPct+spanPct]
  // of the ring. Cumulative angle is computed functionally from the
  // preceding slices' percentages (no mutation) to satisfy
  // react-hooks/immutability.
  const pathFor = (startPct: number, spanPct: number) => {
    const startAngle = -Math.PI / 2 + (startPct / 100) * 2 * Math.PI;
    const endAngle = -Math.PI / 2 + ((startPct + spanPct) / 100) * 2 * Math.PI;
    const angleSpan = endAngle - startAngle;

    // Outer arc endpoints
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    // Inner arc endpoints (donut)
    const xi1 = cx + innerR * Math.cos(startAngle);
    const yi1 = cy + innerR * Math.sin(startAngle);
    const xi2 = cx + innerR * Math.cos(endAngle);
    const yi2 = cy + innerR * Math.sin(endAngle);

    const largeArc = angleSpan > Math.PI ? 1 : 0;
    // Donut slice path: outer arc forward + line in + inner arc backward + close
    return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${xi2} ${yi2} A ${innerR} ${innerR} 0 ${largeArc} 0 ${xi1} ${yi1} Z`;
  };

  const slices = data.flatMap((d, i) => {
    const color = SECTOR_COLORS[i % SECTOR_COLORS.length];
    const cumulativeBeforePct = data.slice(0, i).reduce((s, x) => s + x.pct, 0);

    // Task 28-C: a single ~360° slice degenerates — the arc path has
    // start point == end point and SVG renders NOTHING (the "1 stock
    // added, graph shows nothing" bug). Render the full donut as ONE path
    // with two subpaths (outer circle + inner circle) using fill-rule
    // "evenodd", which punches a clean hole and always renders.
    if (data.length === 1 || d.pct >= 99.9) {
      const circle = (radius: number) =>
        `M ${cx - radius} ${cy} A ${radius} ${radius} 0 1 1 ${cx + radius} ${cy} A ${radius} ${radius} 0 1 1 ${cx - radius} ${cy} Z`;
      return [{ path: `${circle(r)} ${circle(innerR)}`, color, evenOdd: true, ...d }];
    }

    return [{ path: pathFor(cumulativeBeforePct, d.pct), color, evenOdd: false, ...d }];
  });

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      className="shrink-0"
      role="img"
      aria-label={`Sector distribution: ${data.map((d) => `${d.sector} ${d.pct.toFixed(0)}%`).join(", ")}`}
    >
      {slices.map((s, i) => (
        <path
          key={i}
          d={s.path}
          fill={s.color}
          fillRule={s.evenOdd ? "evenodd" : undefined}
          stroke="#0A0E1A"
          strokeWidth={1.5}
        >
          <title>{`${s.sector}: ${s.pct.toFixed(1)}% (${fmtPkr(s.value)})`}</title>
        </path>
      ))}
    </svg>
  );
}

// ─── Issue 18: Open position row (no Close/Reopen buttons) ──────────────────
// Closing is now done from PortfolioTab.tsx (Issue 13's close flow). This row
// just shows the position info + live P&L (when available).
interface PortfolioRowProps {
  position: {
    symbol: string;
    name: string;
    sector?: string | null;
    buyPrice: number | null;
    shares: number;
    status: "open" | "closed";
    closePrice?: number | null;
    closedAt?: string | null;
  };
  livePrice?: number;
  sectorLabel?: string;
}

function PortfolioRow({ position, livePrice, sectorLabel }: PortfolioRowProps) {
  // Task 28-B (parallel work): positions may carry per-lot buy history in
  // an optional `buys` field. Read it defensively — it may be absent on
  // positions persisted before that field existed.
  const lots = (position as { buys?: { price: number; shares: number; at: string }[] }).buys;
  const validLots = Array.isArray(lots)
    ? lots.filter(
        (l) =>
          l &&
          typeof l.price === "number" &&
          l.price > 0 &&
          typeof l.shares === "number" &&
          l.shares > 0
      )
    : [];
  const lotShares = validLots.reduce((s, l) => s + l.shares, 0);
  const lotAvgBuy =
    lotShares > 0 ? validLots.reduce((s, l) => s + l.price * l.shares, 0) / lotShares : null;
  const buy = (position.buyPrice as number) || lotAvgBuy || 0;
  const referencePrice: number | null = typeof livePrice === "number" ? livePrice : null;
  const positionValue = referencePrice !== null ? referencePrice * position.shares : null;
  const invested = buy * position.shares;
  const pnl = positionValue !== null ? positionValue - invested : null;
  const pnlPct = pnl !== null && invested > 0 ? (pnl / invested) * 100 : null;
  const isWin = pnl !== null && pnl > 0;
  const isLoss = pnl !== null && pnl < 0;
  // Issue: "add avg buying price when any stock buy multiple time i.e
  // buy 1 : pkr100*12=pkr 1200, buy 2: pkr 102*10=pkr 1020 and avg price
  // Rs 101*22=Pkr 2222 show like this". Multi-lot rows render EVERY lot
  // with its cost (= price × shares) on its own line, then the weighted
  // average × total shares = total cost on a highlighted line. Single-lot
  // / legacy positions keep the one-line "Buy: X × N = PKR Y" form.
  const totalLotCost = validLots.reduce((s, l) => s + l.price * l.shares, 0);
  const multiLotLines =
    validLots.length > 1
      ? validLots.map((l, i) => ({
          text: `Buy ${i + 1}: PKR ${l.price.toFixed(2)} × ${l.shares.toLocaleString()} = PKR ${(l.price * l.shares).toLocaleString()}`,
        }))
      : [];
  const avgLine =
    validLots.length > 1
      ? `Avg: Rs ${buy.toFixed(2)} × ${lotShares.toLocaleString()} = PKR ${totalLotCost.toLocaleString()}`
      : `Buy: PKR ${buy > 0 ? buy.toFixed(2) : "—"} × ${position.shares.toLocaleString()} = PKR ${(buy > 0 ? buy * position.shares : 0).toLocaleString()}`;

  return (
    <div className="p-4 hover:bg-white/[0.02]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 bg-[#00E676]/10 text-[#00E676]">
            {position.symbol.slice(0, 4)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#F4F7FB] text-sm">{position.symbol}</span>
              <Badge variant="outline" className="text-[9px] py-0 h-4 border-amber-500/40 text-amber-400">
                OPEN
              </Badge>
              {sectorLabel && (
                <Badge variant="outline" className="text-[8px] py-0 h-3.5 border-white/[0.12] text-[#94A3B8] uppercase">
                  {sectorLabel}
                </Badge>
              )}
            </div>
            <div className="mt-1">
              {multiLotLines.length > 0 ? (
                <div>
                  {multiLotLines.map((l, i) => (
                    <div
                      key={i}
                      className="text-[10px] text-[#64748B] font-mono leading-[1.55]"
                    >
                      {l.text}
                    </div>
                  ))}
                  <div className="text-[10px] font-mono font-semibold leading-[1.55] text-[#00E676]/90">
                    {avgLine}
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-[#94A3B8] font-mono">
                  {avgLine}
                </div>
              )}
              {typeof livePrice === "number" && (
                <div className="text-[10px] text-[#64748B] font-mono mt-0.5">
                  Live: PKR {livePrice.toFixed(2)}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          {pnl !== null ? (
            <>
              <div className={`text-sm font-mono font-semibold ${isWin ? "text-[#00E676]" : isLoss ? "text-[#FF5C5C]" : "text-[#94A3B8]"}`}>
                {pnl >= 0 ? "+" : ""}{fmtPkr(pnl)}
              </div>
              <div className="text-[10px] text-[#94A3B8] font-mono">
                {pnlPct !== null ? `${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%` : "—"}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-mono text-[#64748B]">—</div>
              <div className="text-[10px] text-[#64748B]">no live price</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Task 28-C: closed trades aggregated — ONE row per stock ────────────────
// Aggregate shape: everything summed across a stock's close events, plus the
// per-event records kept for the expandable detail.
interface ClosedStockRowData {
  symbol: string;
  name: string;
  closes: number;
  totalNetPnl: number;
  totalBuyCost: number;
  totalSharesSold: number;
  lastSellPrice: number;
  lastClosedAt: string;
  trades: {
    id: string;
    buyPrice: number;
    shares: number;
    sellPrice: number;
    commission: number;
    cgt: number;
    grossPnl: number;
    netPnl: number;
    netPnlPct: number;
    holdingDays: number;
    taxRate: number;
    closedAt: string;
  }[];
}

function ClosedStockRow({
  row,
  expanded,
  onToggle,
}: {
  row: ClosedStockRowData & { avgBuy: number; totalNetPnlPct: number };
  expanded: boolean;
  onToggle: () => void;
}) {
  const isWin = row.totalNetPnl > 0;
  const isLoss = row.totalNetPnl < 0;
  const pnlClass = isWin ? "text-[#00E676]" : isLoss ? "text-[#FF5C5C]" : "text-[#94A3B8]";
  return (
    <div className="hover:bg-white/[0.02]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full text-left p-4 focus:outline-none focus-visible:bg-white/[0.04] cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg flex items-center justify-center font-mono font-bold text-xs shrink-0 bg-white/[0.04] text-[#94A3B8]">
              {row.symbol.slice(0, 4)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[#F4F7FB] text-sm">{row.symbol}</span>
                {row.name && row.name !== row.symbol && (
                  <span className="text-[10px] text-[#64748B] truncate max-w-[140px] hidden sm:inline">
                    {row.name}
                  </span>
                )}
                <Badge variant="outline" className="text-[9px] py-0 h-4 border-white/[0.16] text-[#94A3B8] bg-white/[0.04]">
                  CLOSED
                </Badge>
                {row.closes > 1 && (
                  <Badge variant="outline" className="text-[9px] py-0 h-4 border-[#FBBF24]/40 text-[#FBBF24]">
                    {row.closes} closes
                  </Badge>
                )}
              </div>
              <div className="text-[11px] text-[#94A3B8] mt-0.5 truncate">
                {row.closes} {row.closes === 1 ? "close" : "closes"} · {row.totalSharesSold.toLocaleString()} shares
                sold · avg buy {row.avgBuy.toFixed(2)} · last sold {row.lastSellPrice.toFixed(2)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">
                Last close{" "}
                {new Date(row.lastClosedAt).toLocaleDateString("en-PK", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right">
              <div className={`text-sm font-mono font-semibold ${pnlClass}`}>
                {row.totalNetPnl >= 0 ? "+" : ""}{fmtPkr(row.totalNetPnl)}
              </div>
              <div className={`text-[10px] font-mono ${pnlClass}`}>
                {row.totalNetPnlPct >= 0 ? "+" : ""}{row.totalNetPnlPct.toFixed(2)}% net
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 text-[#64748B] transition-transform ${expanded ? "rotate-180" : ""}`}
              aria-hidden
            />
          </div>
        </div>
      </button>
      {expanded && (
        <div className="px-4 pb-4 space-y-1.5">
          {row.trades.map((t, idx) => (
            <div
              key={t.id}
              className="rounded-md border border-white/[0.06] bg-[#0A0E1A] px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
            >
              <span className="text-[10px] text-[#94A3B8]">
                <span className="text-[#64748B] font-mono mr-1.5">#{idx + 1}</span>
                Buy {t.buyPrice.toFixed(2)} × {t.shares.toLocaleString()} → Sell {t.sellPrice.toFixed(2)} · held{" "}
                {t.holdingDays}d
              </span>
              <span className="text-[10px] font-mono flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span className="text-[#64748B]">
                  Gross{" "}
                  <span className={t.grossPnl >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}>
                    {t.grossPnl >= 0 ? "+" : ""}{fmtPkr(t.grossPnl)}
                  </span>
                </span>
                <span className="text-[#64748B]">
                  Comm <span className="text-[#FF5C5C]">-{fmtPkr(t.commission)}</span>
                </span>
                <span className="text-[#64748B]">
                  CGT{" "}
                  <span className="text-[#FF5C5C]">
                    -{fmtPkr(t.cgt)} ({(t.taxRate * 100).toFixed(0)}%)
                  </span>
                </span>
                <span className={t.netPnl >= 0 ? "text-[#00E676] font-semibold" : "text-[#FF5C5C] font-semibold"}>
                  {t.netPnl >= 0 ? "+" : ""}{fmtPkr(t.netPnl)} net
                </span>
                <span className="text-[#475569]">
                  {new Date(t.closedAt).toLocaleDateString("en-PK", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
