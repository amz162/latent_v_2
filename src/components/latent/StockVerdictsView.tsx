"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/latent/i18n";
import { StockSearch } from "./StockSearch";
import { Loader3D } from "@/components/latent/Loader3D";

/**
 * Task 146 — AI Verdicts tab (replaces the Golden Cross tab in the UI;
 * the Golden Cross paper strategy keeps running in the daemon).
 *
 * Pick one stock: every model shows its call — BUY / SELL / HOLD —
 * with the trade plan (entry, SL, TP1-3) from the standard ATR policy
 * and each target's R:R shown for information (no R:R gate), plus a
 * confidence score. Above the models: the consensus judge, the real
 * GLM-4.6 decision when one exists, the market regime, the trend gate,
 * live order-flow and recent announcements — roadmap points 3/4/5.
 */

type ModelRow = {
  modelId: string;
  signal: string;
  verdict: string;
  verdictReason: string | null;
  predictedReturn: number | null;
  confidence: number | null;
  confidenceBasis: "probability" | "relative" | null;
  plan: { entry: number; sl: number; tp1: number; tp2: number; tp3: number; rr1: number; rr2: number; rr3: number } | null;
};

type VerdictData = {
  symbol: string;
  cutoff: string;
  horizon: number;
  price: number | null;
  models: ModelRow[];
  consensus?: string;
  consensusScore?: number;
  counts?: { BUY: number; SELL: number; HOLD: number; NO_TRADE: number };
  trend?: { state: string; sma7: number; sma30: number } | null;
  regime?: { label: string; kse100: number | null; policyRate: number | null; policyDirection: string | null };
  orderFlow?: { price: number; bid: number | null; offer: number | null; spreadPct: number | null; changePct: number | null; volume: number | null; volumeSurge: number | null } | null;
  announcements?: { kind: string; title: string; date: string | null }[];
  glm?: { decision: string; conviction: number | null; reason: string | null; dataCutoff: string; timestamp: string } | null;
  note?: string;
  error?: string;
};

function verdictStyle(v: string): string {
  switch (v) {
    case "BUY": return "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30";
    case "SELL": return "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30";
    case "HOLD": return "bg-[#FFC107]/15 text-[#FFC107] border-[#FFC107]/30";
    default: return "bg-white/5 text-[#94A3B8] border-white/10";
  }
}
function Badge({ v, big }: { v: string; big?: boolean }) {
  return (
    <span className={`inline-block rounded-md border font-semibold ${verdictStyle(v)} ${big ? "px-3 py-1 text-base" : "px-2 py-0.5 text-xs"}`}>
      {v.replace("_", " ")}
    </span>
  );
}
const fmt = (n: number | null | undefined, d = 2) => (n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));

export function StockVerdictsView() {
  const t = useI18n((s) => s.t);
  const [symbol, setSymbol] = useState("OGDC");
  const [horizon, setHorizon] = useState(21);
  const [verdictFilter, setVerdictFilter] = useState<string>("all");
  const [data, setData] = useState<VerdictData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (sym: string, hz: number) => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/stock-verdicts?symbol=${encodeURIComponent(sym)}&horizon=${hz}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j);
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(symbol, horizon); }, [symbol, horizon, load]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">{t("tab.stock_verdicts.title")}</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">{t("tab.stock_verdicts.sub")}</p>
      </div>

      {/* Stock picker — shared StockSearch (all 1,076 listed stocks) */}
      <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StockSearch
            value={symbol}
            onChange={(s) => { if (s) setSymbol(s); }}
            placeholder={t("sv.select")}
            className="min-w-0 flex-1 sm:flex-none sm:w-80"
          />
          <div className="flex items-center gap-1 ms-auto">
            {[5, 10, 21].map((h) => (
              <button
                key={h}
                onClick={() => setHorizon(h)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium border ${horizon === h ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
              >
                {h} {t("sv.horizon")}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && <Loader3D label={t("common.loading")} />}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}
      {data?.note && <div className="rounded-xl border border-white/10 bg-[#111726] text-sm text-[#94A3B8] p-4">{data.note}</div>}

      {data && data.models.length > 0 && (
        <>
          {/* Consensus + regime + trend */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="text-xs text-[#94A3B8] mb-1">{t("sv.consensus")}</div>
                <Badge v={data.consensus || "NO_TRADE"} big />
              </div>
              <div className="text-sm text-[#94A3B8]">
                {data.symbol} · Rs {fmt(data.price)} · data {data.cutoff}
                {data.counts && (
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <span className="text-[#00E676]">BUY {data.counts.BUY}</span>
                    <span className="text-[#FF5252]">SELL {data.counts.SELL}</span>
                    <span className="text-[#FFC107]">HOLD {data.counts.HOLD}</span>
                    <span>NO TRADE {data.counts.NO_TRADE}</span>
                  </div>
                )}
              </div>
              <div className="ms-auto flex flex-col gap-1 text-xs text-[#94A3B8]">
                {data.regime && (
                  <span>{t("sv.regime")}: <span className="text-[#F4F7FB] font-medium">{data.regime.label}</span>
                    {data.regime.policyRate != null && <> · SBP rate {data.regime.policyRate}%{data.regime.policyDirection === "up" ? " ↑" : data.regime.policyDirection === "down" ? " ↓" : ""}</>}
                  </span>
                )}
                {data.trend && (
                  <span>{t("sv.trend")}: <span className={data.trend.state === "bullish" ? "text-[#00E676] font-medium" : "text-[#FF5252] font-medium"}>{data.trend.state}</span>
                    <span className="text-[#64748B]"> (7: {fmt(data.trend.sma7, 1)} · 30: {fmt(data.trend.sma30, 1)})</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* GLM judge */}
          {data.glm && (
            <div className="rounded-xl border border-[#7C4DFF]/30 bg-[#7C4DFF]/5 p-4">
              <div className="flex flex-wrap items-center gap-3 mb-2">
                <span className="text-sm font-semibold text-[#F4F7FB]">{t("sv.glm_judge")}</span>
                <Badge v={data.glm.decision} />
                {data.glm.conviction != null && <span className="text-xs text-[#94A3B8]">conviction {data.glm.conviction}/100 · data {data.glm.dataCutoff}</span>}
              </div>
              {data.glm.reason && <p className="text-sm text-[#C6D2E3] leading-relaxed line-clamp-4">{data.glm.reason}</p>}
            </div>
          )}

          {/* Evidence: order flow + announcements */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB] mb-2">{t("sv.orderflow")}</div>
              {data.orderFlow ? (
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ["Price", fmt(data.orderFlow.price)],
                    ["Bid / Offer", `${fmt(data.orderFlow.bid)} / ${fmt(data.orderFlow.offer)}`],
                    ["Change", data.orderFlow.changePct == null ? "—" : `${data.orderFlow.changePct > 0 ? "+" : ""}${fmt(data.orderFlow.changePct)}%`],
                    ["Spread", data.orderFlow.spreadPct == null ? "—" : `${fmt(data.orderFlow.spreadPct)}%`],
                    ["Volume", data.orderFlow.volume == null ? "—" : data.orderFlow.volume.toLocaleString("en-US")],
                    ["Vol vs avg", data.orderFlow.volumeSurge == null ? "—" : `${fmt(data.orderFlow.volumeSurge)}×`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-white/5 px-2 py-2">
                      <div className="text-[11px] text-[#94A3B8]">{k}</div>
                      <div className="text-sm font-semibold text-[#F4F7FB] mt-0.5">{v}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#94A3B8]">{t("common.no_data")}</p>
              )}
            </div>
            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB] mb-2">{t("sv.announcements")}</div>
              {data.announcements && data.announcements.length > 0 ? (
                <ul className="space-y-2">
                  {data.announcements.map((a, i) => (
                    <li key={i} className="text-sm">
                      <span className="text-[11px] uppercase tracking-wide text-[#64748B]">{a.kind} · {a.date ?? ""}</span>
                      <div className="text-[#C6D2E3] leading-snug">{a.title}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#94A3B8]">{t("common.no_data")}</p>
              )}
            </div>
          </div>

          {/* Verdict filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              ["all", `All (${data.models.length})`],
              ["BUY", `BUY (${data.counts?.BUY ?? 0})`],
              ["SELL", `SELL (${data.counts?.SELL ?? 0})`],
              ["HOLD", `HOLD (${data.counts?.HOLD ?? 0})`],
              ["NO_TRADE", `NO TRADE (${data.counts?.NO_TRADE ?? 0})`],
            ].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setVerdictFilter(k)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium border ${verdictFilter === k ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Per-model verdicts */}
          <div className="space-y-3">
            {data.models.filter((m) => verdictFilter === "all" || m.verdict === verdictFilter).length === 0 && (
              <p className="text-sm text-[#94A3B8] py-4 text-center">{t("common.no_data")}</p>
            )}
            {data.models.filter((m) => verdictFilter === "all" || m.verdict === verdictFilter).map((m) => (
              <div key={m.modelId} className="rounded-xl border border-white/10 bg-[#111726] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#F4F7FB] text-sm">{m.modelId}</span>
                  <Badge v={m.verdict} />
                  <span className="ms-auto flex items-center gap-4 text-xs text-[#94A3B8]">
                    <span>{t("sv.predicted")}: <span className={m.predictedReturn != null && m.predictedReturn > 0 ? "text-[#00E676]" : m.predictedReturn != null && m.predictedReturn < 0 ? "text-[#FF5252]" : "text-[#F4F7FB]"}>
                      {m.predictedReturn == null ? "—" : `${m.predictedReturn > 0 ? "+" : ""}${(m.predictedReturn * 100).toFixed(1)}%`}
                    </span></span>
                    <span>{t("sv.confidence")}: <span className="text-[#F4F7FB] font-medium">{m.confidence == null ? "—" : `${m.confidence}/100`}</span>
                      {m.confidenceBasis === "relative" && <span className="text-[#64748B]"> (relative)</span>}
                      {m.confidenceBasis === "probability" && <span className="text-[#64748B]"> (probability)</span>}
                    </span>
                  </span>
                </div>
                {m.plan && (
                  <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                    {[
                      ["Entry", fmt(m.plan.entry), ""],
                      ["Stop loss", fmt(m.plan.sl), "text-[#FF5252]"],
                      ["TP1", fmt(m.plan.tp1), ""],
                      ["TP2", fmt(m.plan.tp2), ""],
                      ["TP3", fmt(m.plan.tp3), ""],
                      ["R:R (TP2/TP3)", `${m.plan.rr2} / ${m.plan.rr3}`, "text-[#00E676]"],
                    ].map(([k, v, cls]) => (
                      <div key={k} className="rounded-lg bg-white/5 px-2 py-2 min-w-0">
                        <div className="text-[11px] text-[#94A3B8]">{k}</div>
                        <div className={`text-sm font-semibold mt-0.5 ${cls || "text-[#F4F7FB]"}`}>{v}</div>
                      </div>
                    ))}
                  </div>
                )}
                {m.verdictReason && <p className="mt-2 text-xs text-[#FFC107]">{m.verdictReason}</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
