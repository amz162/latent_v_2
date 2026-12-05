"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useLatentStore } from "@/lib/latent/store";
import { useI18n } from "@/lib/latent/i18n";
import { TrackRecordStats } from "@/lib/latent/types";
import { TrendingUp, Target, Activity, Zap, ArrowRight, Sparkles, LineChart, SlidersHorizontal, ArrowUp, ArrowDown, Eye, EyeOff, RotateCcw, Check } from "lucide-react";
import { CheckInCard } from "@/components/latent/CheckInCard";
import { PointsWalletCard } from "@/components/latent/PointsWalletCard";
import { CelebrationBurst, Celebration3D } from "@/components/latent/CelebrationBurst";
import { Loader3D } from "@/components/latent/Loader3D";
import dynamic from "next/dynamic";

// Task 166 — live 3D (three.js) is mounted lazily so it never enters
// the dashboard's static bundle.
const Fx3D = dynamic(() => import("@/components/latent/Fx3D").then((m) => m.Fx3D), {
  ssr: false,
  loading: () => null,
});

// Shape returned by /api/signals/all (batch endpoint that filters the CL
// Ensemble consensus across all 361 PSX stocks to BUY/SELL signals with
// R:R ≥ 1:2 — same source of truth the SignalSection uses).
interface DashboardSignal {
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
  riskReward: number;
  avgReturn: number;
}

interface MarketPulse {
  available: boolean;
  close?: number;
  date?: string;
  changePct?: number;
  marketOpen?: boolean;
}

export function Dashboard() {
  const t = useI18n((s) => s.t);
  const setView = useLatentStore((s) => s.setView);
  const selectSymbol = useLatentStore((s) => s.selectSymbol);
  const plan = useLatentStore((s) => s.plan);
  const userName = useLatentStore((s) => s.userName);
  const riskProfile = useLatentStore((s) => s.riskProfile);
  const [signals, setSignals] = useState<DashboardSignal[]>([]);
  const [stats, setStats] = useState<TrackRecordStats | null>(null);
  const [pulse, setPulse] = useState<MarketPulse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      // Same data source as SignalSection → counts always match (Issue 1)
      fetch("/api/signals/all").then((r) => r.json()),
      fetch("/api/track-record").then((r) => r.json()),
      fetch("/api/market-pulse").then((r) => r.json()).catch(() => null),
    ])
      .then(([sigs, track, p]) => {
        setSignals(sigs.signals || []);
        setStats(track.stats);
        setPulse(p);
      })
      .finally(() => setLoading(false));
  }, []);

  // Build a symbol→signal lookup so the Plan card can show "See Signal" only
  // when a signal actually exists for that stock (Issue 4).
  const signalBySymbol = useMemo(() => {
    const m = new Map<string, DashboardSignal>();
    for (const s of signals) m.set(s.symbol, s);
    return m;
  }, [signals]);

  const activeSignals = signals;
  const firstNames = (userName || "investor").split(" ")[0];

  // Task 163 (Phase 4) — "Apna Dashboard": the top-level sections are
  // registered blocks the user can reorder / show / hide. Preferences
  // persist in localStorage ("latent_dash_prefs"); with no prefs saved
  // the dashboard renders exactly the default layout. Ordering is done
  // with flex `order` on <main>'s children, so the blocks' own markup
  // is untouched.
  type DashBlockId = "market" | "checkin" | "points" | "kpi" | "main";
  const DASH_BLOCKS: DashBlockId[] = ["market", "checkin", "points", "kpi", "main"];
  const [dashPrefs, setDashPrefs] = useState<{ order: DashBlockId[]; hidden: DashBlockId[] }>({
    order: DASH_BLOCKS,
    hidden: [],
  });
  const [customizing, setCustomizing] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("latent_dash_prefs");
      if (!raw) return;
      const p = JSON.parse(raw) as { order?: unknown; hidden?: unknown };
      const order = DASH_BLOCKS.filter((id) => Array.isArray(p.order) && (p.order as string[]).includes(id));
      for (const id of DASH_BLOCKS) if (!order.includes(id)) order.push(id);
      const hidden = Array.isArray(p.hidden)
        ? (p.hidden as string[]).filter((h): h is DashBlockId => DASH_BLOCKS.includes(h as DashBlockId))
        : [];
      setDashPrefs({ order, hidden });
    } catch {
      // malformed prefs → defaults
    }
  }, []);
  const saveDashPrefs = (next: { order: DashBlockId[]; hidden: DashBlockId[] }) => {
    setDashPrefs(next);
    try {
      window.localStorage.setItem("latent_dash_prefs", JSON.stringify(next));
    } catch {
      // storage unavailable — prefs apply to this session only
    }
  };
  const blockOrder = (id: DashBlockId) => dashPrefs.order.indexOf(id);
  const blockHidden = (id: DashBlockId) => dashPrefs.hidden.includes(id);
  const moveBlock = (id: DashBlockId, dir: -1 | 1) => {
    const order = [...dashPrefs.order];
    const i = order.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    saveDashPrefs({ ...dashPrefs, order });
  };
  const toggleBlock = (id: DashBlockId) => {
    const hidden = blockHidden(id)
      ? dashPrefs.hidden.filter((h) => h !== id)
      : [...dashPrefs.hidden, id];
    saveDashPrefs({ ...dashPrefs, hidden });
  };

  return (
    <div className="min-h-screen bg-[#0A0E1A] latent-view-in">
      <main className="px-4 md:px-6 py-6 max-w-7xl mx-auto flex flex-col">
        {/* Greeting */}
        <div className="mb-6 flex flex-wrap items-start gap-3" style={{ order: -2 }}>
          <div className="flex-1 min-w-[220px]">
            <h1 className="text-2xl md:text-3xl font-bold text-[#F4F7FB]">
              Assalam-o-Alaikum, {firstNames} 👋
            </h1>
            <p className="text-sm text-[#94A3B8] mt-1">
              {plan
                ? `${t("dash.your_plan")}: ${plan.profileBucket} · ${activeSignals.length} ${t("dash.active_signals")}`
                : t("dash.no_plan")}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCustomizing((v) => !v)}
            className="border-white/[0.12] text-[#94A3B8] hover:text-[#F4F7FB] min-h-[40px]"
          >
            {customizing ? <Check className="h-3.5 w-3.5 mr-1.5" /> : <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" />}
            {customizing ? t("dash2.done") : t("dash2.customize")}
          </Button>
        </div>

        {/* Customize panel (Task 163 Phase 4) — per-block order + visibility */}
        {customizing && (
          <div className="mb-6 rounded-2xl border border-[#00E676]/25 bg-[#00E676]/[0.04] p-3" style={{ order: -1 }}>
            <div className="space-y-1.5">
              {dashPrefs.order.map((id, idx) => (
                <div key={id} className="flex items-center gap-2 rounded-lg bg-[#0A0E1A]/60 px-3 py-2">
                  <span className="text-sm text-[#F4F7FB] flex-1">{t(`dash2.block.${id}`)}</span>
                  <button
                    onClick={() => moveBlock(id, -1)}
                    disabled={idx === 0}
                    title={t("dash2.move_up")}
                    className="p-2 rounded-md border border-white/10 text-[#94A3B8] hover:text-[#F4F7FB] disabled:opacity-30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => moveBlock(id, 1)}
                    disabled={idx === dashPrefs.order.length - 1}
                    title={t("dash2.move_down")}
                    className="p-2 rounded-md border border-white/10 text-[#94A3B8] hover:text-[#F4F7FB] disabled:opacity-30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => toggleBlock(id)}
                    title={blockHidden(id) ? t("dash2.show") : t("dash2.hide")}
                    className="p-2 rounded-md border border-white/10 text-[#94A3B8] hover:text-[#F4F7FB] min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    {blockHidden(id) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => saveDashPrefs({ order: DASH_BLOCKS, hidden: [] })}
              className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-[#00E676] hover:underline min-h-[40px] px-1"
            >
              <RotateCcw className="h-3.5 w-3.5" /> {t("dash2.reset")}
            </button>
          </div>
        )}

        {/* Market today strip (Task 140 — the first thing a layman asks:
            "aaj market kaisa hai?") — dashboard block: market */}
        <div style={{ order: blockOrder("market") }} className={blockHidden("market") ? "hidden" : ""}>
        {pulse?.available && (
          <Card className="bg-[#131829] border-white/[0.08] mb-6">
            <CardContent className="p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#64748B]">
                  {t("dash.market_today")} · KSE-100
                </div>
                <div className="text-xl font-bold text-[#F4F7FB] font-mono">
                  {pulse.close?.toLocaleString("en-PK", { maximumFractionDigits: 0 })}{" "}
                  <span className={(pulse.changePct ?? 0) >= 0 ? "text-[#00E676] text-sm" : "text-[#FF5C5C] text-sm"}>
                    {(pulse.changePct ?? 0) >= 0 ? "+" : ""}{pulse.changePct?.toFixed(2)}%
                  </span>
                </div>
              </div>
              <div className="text-xs text-[#94A3B8]">
                <span className={pulse.marketOpen ? "text-[#00E676]" : "text-[#FFC107]"}>
                  ● {pulse.marketOpen ? t("dash.market_open") : t("dash.market_closed")}
                </span>
                <span className="text-[#64748B]"> · {pulse.date}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Task 166 — slim live-3D market card (three.js candlesticks).
            Lives inside the "market" block, so Apna Dashboard prefs
            (reorder / hide) apply to it like the strip above. */}
        <Card className="bg-[#131829] border-white/[0.08] mb-6 overflow-hidden">
          <CardContent className="p-0">
            <div className="flex items-center justify-between px-4 pt-3">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#64748B]">
                {t("dash3d.title")}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/emoji/chart.svg" alt="" className="h-3.5 w-3.5" />
              </div>
              <div className="text-[10px] text-[#64748B]">{t("dash3d.subtitle")}</div>
            </div>
            <Fx3D variant="candles" height={132} />
          </CardContent>
        </Card>

        </div>

        {/* Daily check-in streak (Task 162) — dashboard block: checkin */}
        <div style={{ order: blockOrder("checkin") }} className={blockHidden("checkin") ? "hidden" : ""}>
          <CheckInCard />
        </div>

        {/* Points wallet (Task 163) — dashboard block: points */}
        <div style={{ order: blockOrder("points") }} className={blockHidden("points") ? "hidden" : ""}>
          <PointsWalletCard />
        </div>

        {/* KPI strip — dashboard block: kpi */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" style={{ order: blockOrder("kpi"), display: blockHidden("kpi") ? "none" : undefined }}>
          <Card className="bg-[#131829] border-white/[0.08]">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B]">{t("dash.portfolio_value")}</span>
                <TrendingUp className="h-3 w-3 text-[#00E676]" />
              </div>
              {loading ? (
                <Skeleton className="h-8 w-24 bg-white/[0.04]" />
              ) : (
                <div className="text-2xl font-bold text-[#F4F7FB] font-mono">PKR 0</div>
              )}
              <div className="text-[10px] text-[#64748B] mt-1">{t("dash.no_positions")}</div>
            </CardContent>
          </Card>
          <Card className="bg-[#131829] border-white/[0.08]">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B]">Active signals</span>
                <Zap className="h-3 w-3 text-[#00E676]" />
              </div>
              {loading ? (
                <Skeleton className="h-8 w-12 bg-white/[0.04]" />
              ) : (
                <div className="text-2xl font-bold text-[#00E676] font-mono">{activeSignals.length}</div>
              )}
              <div className="text-[10px] text-[#64748B] mt-1">{t("dash.across_horizons")}</div>
            </CardContent>
          </Card>
          <Card className="bg-[#131829] border-white/[0.08]">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B]">{t("dash.your_plan")}</span>
                <Target className="h-3 w-3 text-[#00E676]" />
              </div>
              {plan ? (
                <>
                  <div className="text-2xl font-bold text-[#F4F7FB] capitalize">{plan.profileBucket}</div>
                  <div className="text-[10px] text-[#64748B] mt-1">{plan.expectedReturnPct}% {t("dash.target_annualized")}</div>
                </>
              ) : (
                <>
                  <div className="text-2xl font-bold text-[#64748B]">—</div>
                  <Button
                    size="sm"
                    variant="link"
                    className="h-auto p-0 text-[10px] text-[#00E676]"
                    onClick={() => setView("onboarding")}
                  >
                    {t("dash.build_plan")} →
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
          <Card className="bg-[#131829] border-white/[0.08]">
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] uppercase tracking-wider text-[#64748B]">{t("dash.win_rate")}</span>
                <Activity className="h-3 w-3 text-[#00E676]" />
              </div>
              {loading || !stats ? (
                <Skeleton className="h-8 w-16 bg-white/[0.04]" />
              ) : (
                <div className="text-2xl font-bold text-[#F4F7FB] font-mono">{stats.winRate}%</div>
              )}
              <div className="text-[10px] text-[#64748B] mt-1">
                {stats ? `${stats.wins}/${stats.wins + stats.losses} ${t("dash.closed_trades")}` : ""}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 2-column main content — dashboard block: main */}
        <div className="grid lg:grid-cols-3 gap-4" style={{ order: blockOrder("main"), display: blockHidden("main") ? "none" : undefined }}>
          {/* Active signals (left, 2 cols) */}
          <Card className="lg:col-span-2 bg-[#131829] border-white/[0.08]">
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-semibold text-[#F4F7FB]">{t("dash.active_signals")}</h2>
                  <p className="text-xs text-[#94A3B8]">{t("dash.latest_recs")}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setView("signals_v2")}
                  className="border-white/[0.12] text-[#94A3B8] hover:text-[#F4F7FB]"
                >
                  {t("dash.see_all")}
                  <ArrowRight className="h-3 w-3 ml-1" />
                </Button>
              </div>

              {loading ? (
                <Loader3D height={110} />
              ) : activeSignals.length === 0 ? (
                <div className="text-center py-8">
                  <Zap className="h-8 w-8 text-[#00E676]/30 mx-auto mb-2" />
                  <p className="text-xs text-[#94A3B8]">
                    {t("dash.no_signals")}
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => setView("signals_v2")}
                    className="text-[10px] text-[#00E676] mt-2"
                  >
                    {t("dash.open_signals")} →
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {activeSignals.slice(0, 4).map((sig) => {
                    const isBuy = sig.signal === "BUY";
                    const accent = isBuy ? "text-[#00E676]" : "text-[#FF5C5C]";
                    const accentBg = isBuy
                      ? "bg-[#00E676]/10 border-[#00E676]/40 text-[#00E676]"
                      : "bg-[#FF5C5C]/10 border-[#FF5C5C]/40 text-[#FF5C5C]";
                    const upsidePct = sig.entry > 0
                      ? ((sig.tp2 - sig.entry) / sig.entry) * 100
                      : 0;
                    return (
                      <button
                        key={sig.symbol}
                        onClick={() => {
                          selectSymbol(sig.symbol);
                          setView("ai_model_signals");
                        }}
                        className="w-full flex items-center gap-4 p-3 rounded-lg bg-[#0A0E1A] border border-white/[0.06] hover:border-[#00E676]/30 hover:bg-white/[0.02] transition-colors text-left"
                      >
                        <div className="flex-shrink-0 h-10 w-10 rounded-lg bg-[#00E676]/10 flex items-center justify-center font-mono font-bold text-[#00E676] text-sm">
                          {sig.symbol.slice(0, 4)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#F4F7FB] text-sm">{sig.symbol}</span>
                            <Badge variant="outline" className={`text-[9px] py-0 h-4 ${accentBg}`}>
                              {sig.signal}
                            </Badge>
                            <Badge variant="outline" className="text-[9px] py-0 h-4 border-white/[0.08] text-[#64748B]">
                              R:R 1:{sig.riskReward.toFixed(1)}
                            </Badge>
                          </div>
                          <div className="text-xs text-[#94A3B8] truncate mt-0.5">
                            Entry {sig.entry.toFixed(2)} · Target {sig.tp2.toFixed(2)} · SL {sig.sl.toFixed(2)}
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className={`text-sm font-mono font-bold ${accent}`}>
                            {isBuy ? "+" : ""}{upsidePct.toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-[#64748B]">
                            conf {sig.confidence}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right column: Plan summary + Track record teaser */}
          <div className="space-y-4">
            <Card className="bg-[#131829] border-white/[0.08]">
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold text-[#F4F7FB]">{t("dash.your_plan")}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setView("plan")}
                    className="h-7 text-[#00E676] hover:bg-[#00E676]/10"
                  >
                    View →
                  </Button>
                </div>
                {plan ? (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <Badge className="bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30 capitalize">
                        {plan.profileBucket}
                      </Badge>
                      <span className="text-xs text-[#94A3B8]">{plan.allocation.length} positions</span>
                    </div>
                    <div className="space-y-1.5">
                      {plan.allocation.slice(0, 5).map((a) => {
                        // Issue 4: only show "See Signal" if a signal actually
                        // exists for this stock in the signals list (the same
                        // /api/signals/all source the SignalSection uses).
                        const sig = signalBySymbol.get(a.symbol);
                        const sigColor = sig
                          ? sig.signal === "BUY"
                            ? "text-[#00E676]"
                            : "text-[#FF5C5C]"
                          : "text-[#64748B]";
                        return (
                          <div key={a.symbol} className="flex items-center justify-between text-xs">
                            <span className="font-mono text-[#F4F7FB]">{a.symbol}</span>
                            <div className="flex items-center gap-2 flex-1 mx-3">
                              <div className="h-1.5 bg-white/[0.06] rounded-full flex-1 overflow-hidden">
                                <div
                                  className="h-full bg-[#00E676]"
                                  style={{ width: `${a.allocationPct}%` }}
                                />
                              </div>
                            </div>
                            <span className="font-mono text-[#94A3B8] w-10 text-right">
                              {a.allocationPct.toFixed(1)}%
                            </span>
                            {sig ? (
                              <button
                                onClick={() => {
                                  selectSymbol(a.symbol);
                                  setView("signals_v2");
                                }}
                                className={`ml-2 flex items-center gap-1 text-[10px] font-semibold ${sigColor} hover:underline shrink-0`}
                                title={`${sig.signal} · R:R 1:${sig.riskReward.toFixed(1)}`}
                              >
                                <LineChart className="h-3 w-3" />
                                {sig.signal}
                              </button>
                            ) : (
                              <span
                                className="ml-2 text-[10px] text-[#64748B] shrink-0"
                                title="No actionable signal for this stock"
                              >
                                No signal
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-6">
                    <Sparkles className="h-8 w-8 text-[#00E676]/40 mx-auto mb-2" />
                    <p className="text-xs text-[#94A3B8] mb-3">
                      Take 4 quick steps to generate your personalized PSX investment plan.
                    </p>
                    <Button
                      size="sm"
                      onClick={() => setView("onboarding")}
                      className="bg-[#00E676] text-[#0A0E1A] hover:bg-[#22E881]"
                    >
                      Build my plan
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="bg-[#131829] border-white/[0.08]">
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold text-[#F4F7FB]">{t("dash.track_record")}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setView("track_record")}
                    className="h-7 text-[#00E676] hover:bg-[#00E676]/10"
                  >
                    View →
                  </Button>
                </div>
                {stats && (
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-lg bg-[#0A0E1A] border border-white/[0.06] p-2.5">
                      <div className="text-lg font-bold text-[#00E676] font-mono">{stats.winRate}%</div>
                      <div className="text-[10px] text-[#64748B] uppercase">{t("dash.win_rate")}</div>
                    </div>
                    <div className="rounded-lg bg-[#0A0E1A] border border-white/[0.06] p-2.5">
                      <div className="text-lg font-bold text-[#F4F7FB] font-mono">{stats.totalTrades}</div>
                      <div className="text-[10px] text-[#64748B] uppercase">Total trades</div>
                    </div>
                    <div className="rounded-lg bg-[#0A0E1A] border border-white/[0.06] p-2.5">
                      <div className="text-lg font-bold text-[#F4F7FB] font-mono">{stats.avgWinPct.toFixed(1)}%</div>
                      <div className="text-[10px] text-[#64748B] uppercase">Avg win</div>
                    </div>
                    <div className="rounded-lg bg-[#0A0E1A] border border-white/[0.06] p-2.5">
                      <div className="text-lg font-bold text-[#F4F7FB] font-mono">{stats.profitFactor}</div>
                      <div className="text-[10px] text-[#64748B] uppercase">Profit factor</div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {riskProfile && (
              <Card className="bg-[#131829] border-white/[0.08]">
                <CardContent className="p-5">
                  <h3 className="text-base font-semibold text-[#F4F7FB] mb-3">{t("dash.your_goal")}</h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Goal</span>
                      <span className="text-[#F4F7FB]">{riskProfile.goalLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Target</span>
                      <span className="text-[#F4F7FB] font-mono">PKR {riskProfile.goalTargetAmount.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">By</span>
                      <span className="text-[#F4F7FB]">
                        {new Date(riskProfile.goalDate).toLocaleDateString("en-PK", { year: "numeric", month: "short" })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Monthly</span>
                      <span className="text-[#00E676] font-mono">PKR {riskProfile.monthlyContribution.toLocaleString()}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
        <CelebrationBurst />
        {/* Task 168 — 3D celebration overlay (check-in streak fires this one). */}
        <Celebration3D />
      </main>
    </div>
  );
}
