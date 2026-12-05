"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { useI18n } from "@/lib/latent/i18n";
import { StockSearch } from "./StockSearch";
import { Loader3D } from "@/components/latent/Loader3D";
import { Celebration3D, fireCelebration3D } from "@/components/latent/CelebrationBurst";

/**
 * Task 152 — "Mera Portfolio Check": the layman portfolio tool.
 * Apni holdings likho, platform batata hai kul value, munafa/nuqsan,
 * sab se bari position ka wazan (concentration warning > 25%),
 * dividend yield aur har stock par tamam models ka majmoi rujhan
 * (consensus). Ye aap ke apne numbers hain — koi mashwara nahi.
 */

type SuggestionAction = "HOLD" | "AVERAGE" | "ADD" | "REDUCE" | "SELL";

type Holding = {
  symbol: string;
  sector: string;
  qty: number;
  avgPrice: number;
  latestPrice: number | null;
  marketValue: number | null;
  cost: number;
  pnl: number | null;
  pnlPct: number | null;
  weightPct: number;
  dividendYieldPct: number | null;
  consensus: { BUY: number; SELL: number; HOLD: number; majority: string | null };
  suggestion: { action: SuggestionAction; reasons: string[] };
};

type PlanRow = {
  symbol: string;
  currentPct: number;
  targetPct: number;
  action: SuggestionAction;
};

type ModelPlanPick = {
  symbol: string;
  sector: string;
  targetPct: number;
  consensus: { BUY: number; SELL: number; HOLD: number; majority: string | null } | null;
  dividendYieldPct: number | null;
};

type ModelPlan = {
  sectors: { sector: string; targetPct: number }[];
  picks: ModelPlanPick[];
};

type PortfolioData = {
  holdings: Holding[];
  summary: {
    totalValue: number;
    totalCost: number;
    totalPnl: number;
    totalPnlPct: number;
    holdingCount: number;
    topSymbol: string | null;
    topWeightPct: number;
  };
  cutoff: string | null;
  sectors: { sector: string; weightPct: number }[];
  plan: PlanRow[];
  modelPlan: ModelPlan | null;
  error?: string;
};

const fmt = (n: number | null | undefined, d = 2) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtInt = (n: number | null | undefined) =>
  n == null ? "—" : Math.round(n).toLocaleString("en-US");

function consensusStyle(v: string | null): string {
  switch (v) {
    case "BUY": return "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30";
    case "SELL": return "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30";
    case "HOLD": return "bg-[#FFC107]/15 text-[#FFC107] border-[#FFC107]/30";
    default: return "bg-white/5 text-[#94A3B8] border-white/10";
  }
}

/* ---- Task 159: suggestion chips, allocation donut, target plan ---- */

const ACTION_STYLE: Record<SuggestionAction, string> = {
  HOLD: "bg-[#94A3B8]/15 text-[#C6D2E3] border-[#94A3B8]/30",
  AVERAGE: "bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30",
  ADD: "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30",
  REDUCE: "bg-[#FFC107]/15 text-[#FFC107] border-[#FFC107]/30",
  SELL: "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30",
};

const ACTION_KEY: Record<SuggestionAction, string> = {
  HOLD: "port2.act_hold",
  AVERAGE: "port2.act_average",
  ADD: "port2.act_add",
  REDUCE: "port2.act_reduce",
  SELL: "port2.act_sell",
};

function ActionChip({ action }: { action: SuggestionAction }) {
  const t = useI18n((s) => s.t);
  return (
    <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${ACTION_STYLE[action] ?? ACTION_STYLE.HOLD}`}>
      {t(ACTION_KEY[action] ?? "port2.act_hold")}
    </span>
  );
}

const PALETTE = [
  "#00E676", "#38BDF8", "#FFC107", "#FF7043", "#BA68C8",
  "#4DB6AC", "#EF5350", "#7986CB", "#AED581", "#F06292",
];

const fmtCompact = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M`
  : n >= 10_000 ? `${(n / 1_000).toFixed(1)}K`
  : `${Math.round(n)}`;

/**
 * Hand-rolled SVG donut (stroke-dasharray segments) — no chart lib.
 * Centre labels use inline-style fills on purpose: the Tailwind fill-*
 * classes previously used here did not take effect on the SVG <text>
 * elements, so the total fell back to the default SVG fill (black) and
 * was unreadable on the dark card. Inline style always wins.
 */
function DonutChart({
  slices,
  centerTop,
  centerBottom,
}: {
  slices: { key: string; color: string; frac: number }[];
  centerTop: string;
  centerBottom: string;
}) {
  const R = 44;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const segments = slices.map((s) => {
    const dash = Math.max(s.frac * C - (slices.length > 1 ? 1.5 : 0), 0.5);
    const seg = { ...s, dash, offset: -acc * C };
    acc += s.frac;
    return seg;
  });
  return (
    <svg width="168" height="168" viewBox="0 0 120 120" className="shrink-0" role="img">
      <g transform="rotate(-90 60 60)">
        {segments.map((s) => (
          <circle
            key={s.key}
            cx="60" cy="60" r={R}
            fill="none"
            stroke={s.color}
            strokeWidth="20"
            strokeDasharray={`${s.dash} ${C - s.dash}`}
            strokeDashoffset={s.offset}
          />
        ))}
      </g>
      <text x="60" y="59" textAnchor="middle" style={{ fill: "#F4F7FB" }} fontSize="12" fontWeight="700">
        {centerTop}
      </text>
      <text x="60" y="72" textAnchor="middle" style={{ fill: "#C6D2E3" }} fontSize="8">
        {centerBottom}
      </text>
    </svg>
  );
}

function AllocationChart({ holdings, totalValue }: { holdings: Holding[]; totalValue: number }) {
  const t = useI18n((s) => s.t);
  const slices = holdings
    .filter((h) => (h.marketValue ?? 0) > 0)
    .slice()
    .sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0))
    .map((h, i) => ({ h, color: PALETTE[i % PALETTE.length] }));
  if (slices.length === 0 || totalValue <= 0) return null;

  return (
    <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
      <div className="text-sm font-semibold text-[#F4F7FB] mb-3">{t("port2.chart_title")}</div>
      <div className="flex flex-wrap items-center gap-5">
        <DonutChart
          slices={slices.map(({ h, color }) => ({
            key: h.symbol,
            color,
            frac: (h.marketValue ?? 0) / totalValue,
          }))}
          centerTop={`Rs ${fmtCompact(totalValue)}`}
          centerBottom={t("port2.chart_total")}
        />
        <div className="flex-1 min-w-[200px] space-y-1.5">
          {slices.map(({ h, color }) => (
            <div key={h.symbol} className="flex items-center gap-2 text-sm">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
              <span className="font-semibold text-[#F4F7FB] w-20 truncate">{h.symbol}</span>
              <span className="text-[#C6D2E3]">{fmt(h.weightPct, 1)}%</span>
              <span className="text-[#64748B] text-xs ms-auto">Rs {fmtInt(h.marketValue)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MyPortfolioView() {
  const t = useI18n((s) => s.t);
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [symbol, setSymbol] = useState("");
  const [qty, setQty] = useState("");
  const [avgPrice, setAvgPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch("/api/my-portfolio", { headers: actorHeaders(), cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const addHolding = async () => {
    setFormError(null);
    const q = Number(qty), p = Number(avgPrice);
    if (!symbol) { setFormError(t("port.err_pick")); return; }
    if (!Number.isFinite(q) || q <= 0) { setFormError(t("port.err_qty")); return; }
    if (!Number.isFinite(p) || p <= 0) { setFormError(t("port.err_price")); return; }
    setSaving(true);
    try {
      const r = await fetch("/api/my-portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...actorHeaders() },
        body: JSON.stringify({ symbol, qty: q, avgPrice: p }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setSymbol(""); setQty(""); setAvgPrice("");
      fireCelebration3D(); // Task 168 — stock-added moment celebrates in 3D, not emoji
      await load();
    } catch (e: any) {
      setFormError(String(e?.message ?? e));
    } finally {
      setSaving(false);
    }
  };

  const removeHolding = async (sym: string) => {
    try {
      await fetch("/api/my-portfolio", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...actorHeaders() },
        body: JSON.stringify({ symbol: sym }),
      });
      await load();
    } catch { /* load() on next visit reflects the state */ }
  };

  const s = data?.summary;
  const concentrated = s != null && s.topWeightPct > 25 && s.topSymbol != null;

  return (
    <div className="space-y-4">
      <Celebration3D />
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-[#F4F7FB]">
          {t("port.title")}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/emoji/chart.svg" alt="" className="h-6 w-6" />
        </h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          {t("port.subtitle")}
        </p>
      </div>

      {loading && <Loader3D label={t("port.loading")} />}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {data && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              [t("port.total_value"), `Rs ${fmtInt(s?.totalValue)}`, "text-[#F4F7FB]"],
              [t("port.total_cost"), `Rs ${fmtInt(s?.totalCost)}`, "text-[#F4F7FB]"],
              [
                t("port.pnl"),
                `${(s?.totalPnl ?? 0) >= 0 ? "+" : "−"} Rs ${fmtInt(Math.abs(s?.totalPnl ?? 0))} (${fmt(s?.totalPnlPct)}%)`,
                (s?.totalPnl ?? 0) >= 0 ? "text-[#00E676]" : "text-[#FF5252]",
              ],
              [t("port.top_position"), s?.topSymbol ? `${s.topSymbol} · ${fmt(s?.topWeightPct, 1)}%` : "—", "text-[#F4F7FB]"],
            ].map(([k, v, cls]) => (
              <div key={k} className="rounded-xl border border-white/10 bg-[#111726] p-4">
                <div className="text-[11px] text-[#94A3B8]">{k}</div>
                <div className={`text-lg font-semibold mt-1 ${cls}`}>{v}</div>
              </div>
            ))}
          </div>

          {/* Concentration warning */}
          {concentrated && (
            <div className="rounded-xl border border-[#FFC107]/40 bg-[#FFC107]/10 p-4 text-sm text-[#FFC107]">
              {t("port.conc_1")} {fmt(s!.topWeightPct, 1)}{t("port.conc_2")} ({s!.topSymbol}){t("port.conc_3")}
            </div>
          )}

          {/* Allocation donut (Task 159) */}
          <AllocationChart holdings={data.holdings} totalValue={s?.totalValue ?? 0} />

          {/* Holdings table */}
          {data.holdings.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#111726] p-6 text-center">
              <p className="text-sm text-[#C6D2E3]">
                {t("port.empty_holdings")}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#111726] overflow-x-auto">
              <table className="w-full text-sm min-w-[1100px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                    <th className="px-4 py-3 font-medium">{t("port.th_stock")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_qty")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_buy_avg")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_price")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_value")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.pnl")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_weight")}</th>
                    <th className="px-3 py-3 font-medium text-right">{t("port.th_div_yield")}</th>
                    <th className="px-3 py-3 font-medium">{t("port.th_consensus")}</th>
                    <th className="px-3 py-3 font-medium">{t("port2.th_suggestion")}</th>
                    <th className="px-3 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {data.holdings.map((h) => (
                    <tr key={h.symbol} className="border-b border-white/5 last:border-0">
                      <td className="px-4 py-3 font-semibold text-[#F4F7FB]">{h.symbol}</td>
                      <td className="px-3 py-3 text-right text-[#C6D2E3]">{fmtInt(h.qty)}</td>
                      <td className="px-3 py-3 text-right text-[#C6D2E3]">{fmt(h.avgPrice)}</td>
                      <td className="px-3 py-3 text-right text-[#C6D2E3]">{fmt(h.latestPrice)}</td>
                      <td className="px-3 py-3 text-right text-[#F4F7FB] font-medium">{fmtInt(h.marketValue)}</td>
                      <td className={`px-3 py-3 text-right font-medium ${(h.pnl ?? 0) >= 0 ? "text-[#00E676]" : "text-[#FF5252]"}`}>
                        {h.pnl == null ? "—" : `${h.pnl >= 0 ? "+" : "−"}${fmtInt(Math.abs(h.pnl))} (${fmt(h.pnlPct)}%)`}
                      </td>
                      <td className="px-3 py-3 text-right text-[#C6D2E3]">{fmt(h.weightPct, 1)}%</td>
                      <td className="px-3 py-3 text-right text-[#C6D2E3]">
                        {h.dividendYieldPct == null ? "—" : `${fmt(h.dividendYieldPct)}%`}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${consensusStyle(h.consensus.majority)}`}>
                          {h.consensus.majority ?? "—"}
                        </span>
                        <span className="ms-2 text-[11px] text-[#64748B]">
                          B {h.consensus.BUY} · S {h.consensus.SELL} · H {h.consensus.HOLD}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <ActionChip action={h.suggestion.action} />
                        <div className="mt-1 space-y-0.5 max-w-[220px]">
                          {h.suggestion.reasons.map((r) => (
                            <div key={r} className="text-[11px] leading-snug text-[#64748B]">{t(r)}</div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          onClick={() => removeHolding(h.symbol)}
                          className="text-xs text-[#FF5252] hover:underline"
                          aria-label={`${h.symbol} ${t("port.remove")}`}
                        >
                          {t("port.remove")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.cutoff && (
                <p className="px-4 py-2 text-[11px] text-[#64748B] border-t border-white/5">
                  {t("port.cutoff_1")} {data.cutoff} {t("port.cutoff_2")}
                </p>
              )}
            </div>
          )}

          {/* Suggested plan (Task 159) */}
          {data.plan.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB]">{t("port2.plan_title")}</div>
              {data.sectors.length > 0 && (
                <p className="text-sm text-[#94A3B8] mt-1">
                  {t("port2.interest_label")}{" "}
                  <span className="text-[#C6D2E3]">
                    {data.sectors
                      .map((x) => `${x.sector === "" ? t("port2.sector_unknown") : x.sector} ${fmt(x.weightPct, 1)}%`)
                      .join(" · ")}
                  </span>
                </p>
              )}
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm min-w-[520px]">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                      <th className="px-3 py-2 font-medium">{t("port.th_stock")}</th>
                      <th className="px-3 py-2 font-medium text-right">{t("port2.th_current")}</th>
                      <th className="px-3 py-2 font-medium text-right">{t("port2.th_target")}</th>
                      <th className="px-3 py-2 font-medium">{t("port2.th_suggestion")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.plan.map((p) => (
                      <tr key={p.symbol} className="border-b border-white/5 last:border-0">
                        <td className="px-3 py-2.5 font-semibold text-[#F4F7FB]">{p.symbol}</td>
                        <td className="px-3 py-2.5 text-right text-[#C6D2E3]">{fmt(p.currentPct, 1)}%</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#F4F7FB]">{p.targetPct}%</td>
                        <td className="px-3 py-2.5"><ActionChip action={p.action} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] text-[#64748B]">{t("port2.plan_note")}</p>
              <p className="mt-1 text-[11px] text-[#64748B]">{t("port2.disclaimer")}</p>
            </div>
          )}

          {/* Model plan (Task 160) — interest-based picked portfolio */}
          {data.modelPlan && data.modelPlan.picks.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB]">{t("port3.title")}</div>
              <p className="text-sm text-[#94A3B8] mt-1">{t("port3.intro")}</p>
              {data.modelPlan.sectors.length > 0 && (
                <p className="text-sm text-[#94A3B8] mt-1">
                  {t("port3.sectors_label")}{" "}
                  <span className="text-[#C6D2E3]">
                    {data.modelPlan.sectors
                      .map((x) => `${x.sector === "" ? t("port2.sector_unknown") : x.sector} ${x.targetPct}%`)
                      .join(" · ")}
                  </span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-5 mt-3">
                <DonutChart
                  slices={data.modelPlan.picks.map((p, i) => ({
                    key: p.symbol,
                    color: PALETTE[i % PALETTE.length],
                    frac: p.targetPct / 100,
                  }))}
                  centerTop="100%"
                  centerBottom={t("port3.chart_caption")}
                />
                <div className="flex-1 min-w-[200px] space-y-1.5">
                  {data.modelPlan.picks.map((p, i) => (
                    <div key={p.symbol} className="flex items-center gap-2 text-sm">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: PALETTE[i % PALETTE.length] }}
                      />
                      <span className="font-semibold text-[#F4F7FB] w-20 truncate">{p.symbol}</span>
                      <span className="text-[#64748B] text-xs truncate">
                        {p.sector === "" ? t("port2.sector_unknown") : p.sector}
                      </span>
                      <span className="text-[#C6D2E3] ms-auto">{p.targetPct}%</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto mt-3">
                <table className="w-full text-sm min-w-[620px]">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                      <th className="px-3 py-2 font-medium">{t("port.th_stock")}</th>
                      <th className="px-3 py-2 font-medium">{t("port3.th_sector")}</th>
                      <th className="px-3 py-2 font-medium text-right">{t("port2.th_target")}</th>
                      <th className="px-3 py-2 font-medium">{t("port.th_consensus")}</th>
                      <th className="px-3 py-2 font-medium text-right">{t("port.th_div_yield")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.modelPlan.picks.map((p) => (
                      <tr key={p.symbol} className="border-b border-white/5 last:border-0">
                        <td className="px-3 py-2.5 font-semibold text-[#F4F7FB]">{p.symbol}</td>
                        <td className="px-3 py-2.5 text-[#C6D2E3]">
                          {p.sector === "" ? t("port2.sector_unknown") : p.sector}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#F4F7FB]">{p.targetPct}%</td>
                        <td className="px-3 py-2.5">
                          {p.consensus ? (
                            <>
                              <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${consensusStyle(p.consensus.majority)}`}>
                                {p.consensus.majority ?? "—"}
                              </span>
                              <span className="ms-2 text-[11px] text-[#64748B]">
                                B {p.consensus.BUY} · S {p.consensus.SELL} · H {p.consensus.HOLD}
                              </span>
                            </>
                          ) : (
                            <span className="text-[#64748B]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#C6D2E3]">
                          {p.dividendYieldPct == null ? "—" : `${fmt(p.dividendYieldPct)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] text-[#64748B]">{t("port2.disclaimer")}</p>
            </div>
          )}

          {/* Add holding form */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-3">{t("port.add_title")}</div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 sm:flex-none sm:w-72">
                <label className="block text-[11px] text-[#94A3B8] mb-1">{t("port.th_stock")}</label>
                <StockSearch value={symbol} onChange={(v) => setSymbol(v)} placeholder={t("port.ph_stock")} />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">{t("port.f_qty")}</label>
                <input
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  inputMode="decimal"
                  placeholder={t("port.ph_qty")}
                  className="w-32 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#64748B] focus:outline-none focus:border-[#00E676]/50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">{t("port.f_avg")}</label>
                <input
                  value={avgPrice}
                  onChange={(e) => setAvgPrice(e.target.value)}
                  inputMode="decimal"
                  placeholder={t("port.ph_avg")}
                  className="w-36 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#64748B] focus:outline-none focus:border-[#00E676]/50"
                />
              </div>
              <button
                onClick={addHolding}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {saving ? t("port.adding") : t("port.add")}
              </button>
            </div>
            {formError && <p className="mt-2 text-xs text-[#FF5252]">{formError}</p>}
            <p className="mt-3 text-[11px] text-[#64748B]">
              {t("port.disclaimer")}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
