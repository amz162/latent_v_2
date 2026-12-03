"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { StockSearch } from "./StockSearch";

/**
 * Task 152 — "Mera Portfolio Check": the layman portfolio tool.
 * Apni holdings likho, platform batata hai kul value, munafa/nuqsan,
 * sab se bari position ka wazan (concentration warning > 25%),
 * dividend yield aur har stock par tamam models ka majmoi rujhan
 * (consensus). Ye aap ke apne numbers hain — koi mashwara nahi.
 */

type Holding = {
  symbol: string;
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

export function MyPortfolioView() {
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
    if (!symbol) { setFormError("Pehle stock chunein."); return; }
    if (!Number.isFinite(q) || q <= 0) { setFormError("Quantity sahi likhein (0 se zyada)."); return; }
    if (!Number.isFinite(p) || p <= 0) { setFormError("Khareed qeemat sahi likhein (0 se zyada)."); return; }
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
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">Mera Portfolio Check</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Apni holdings likhein — kul value, munafa/nuqsan, dividend yield aur har stock par tamam models ka majmoi rujhan aik jagah.
        </p>
      </div>

      {loading && <div className="text-sm text-[#94A3B8] py-8 text-center">Load ho raha hai…</div>}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {data && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["Kul Value", `Rs ${fmtInt(s?.totalValue)}`, "text-[#F4F7FB]"],
              ["Kul Laagat (Cost)", `Rs ${fmtInt(s?.totalCost)}`, "text-[#F4F7FB]"],
              [
                "Munafa / Nuqsan",
                `${(s?.totalPnl ?? 0) >= 0 ? "+" : "−"} Rs ${fmtInt(Math.abs(s?.totalPnl ?? 0))} (${fmt(s?.totalPnlPct)}%)`,
                (s?.totalPnl ?? 0) >= 0 ? "text-[#00E676]" : "text-[#FF5252]",
              ],
              ["Sab se bari position", s?.topSymbol ? `${s.topSymbol} · ${fmt(s?.topWeightPct, 1)}%` : "—", "text-[#F4F7FB]"],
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
              ⚠ Aik hi stock mein {fmt(s!.topWeightPct, 1)}% paisa hai ({s!.topSymbol}) — risk zyada hai.
              Aam usool ye hai ke aik stock kul portfolio ke 25% se zyada na ho.
            </div>
          )}

          {/* Holdings table */}
          {data.holdings.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#111726] p-6 text-center">
              <p className="text-sm text-[#C6D2E3]">
                Abhi koi holding nahi likhi. Neeche apna pehla stock add karein — platform us ki mojooda qeemat,
                aap ka munafa/nuqsan aur models ka rujhan foran dikha dega.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#111726] overflow-x-auto">
              <table className="w-full text-sm min-w-[880px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                    <th className="px-4 py-3 font-medium">Stock</th>
                    <th className="px-3 py-3 font-medium text-right">Qty</th>
                    <th className="px-3 py-3 font-medium text-right">Khareed (Avg)</th>
                    <th className="px-3 py-3 font-medium text-right">Mojooda Qeemat</th>
                    <th className="px-3 py-3 font-medium text-right">Value</th>
                    <th className="px-3 py-3 font-medium text-right">Munafa / Nuqsan</th>
                    <th className="px-3 py-3 font-medium text-right">Wazan</th>
                    <th className="px-3 py-3 font-medium text-right">Dividend Yield</th>
                    <th className="px-3 py-3 font-medium">Models ka Rujhan</th>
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
                      <td className="px-3 py-3 text-right">
                        <button
                          onClick={() => removeHolding(h.symbol)}
                          className="text-xs text-[#FF5252] hover:underline"
                          aria-label={`${h.symbol} hataein`}
                        >
                          Hataein
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.cutoff && (
                <p className="px-4 py-2 text-[11px] text-[#64748B] border-t border-white/5">
                  Models ka rujhan {data.cutoff} ke data par hai (21 din horizon).
                </p>
              )}
            </div>
          )}

          {/* Add holding form */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-3">Holding add karein</div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 sm:flex-none sm:w-72">
                <label className="block text-[11px] text-[#94A3B8] mb-1">Stock</label>
                <StockSearch value={symbol} onChange={(v) => setSymbol(v)} placeholder="Stock chunein…" />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">Quantity</label>
                <input
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  inputMode="decimal"
                  placeholder="Misal 500"
                  className="w-32 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#64748B] focus:outline-none focus:border-[#00E676]/50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">Khareed qeemat (Avg, Rs)</label>
                <input
                  value={avgPrice}
                  onChange={(e) => setAvgPrice(e.target.value)}
                  inputMode="decimal"
                  placeholder="Misal 250.50"
                  className="w-36 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#64748B] focus:outline-none focus:border-[#00E676]/50"
                />
              </div>
              <button
                onClick={addHolding}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Add ho raha hai…" : "Add karein"}
              </button>
            </div>
            {formError && <p className="mt-2 text-xs text-[#FF5252]">{formError}</p>}
            <p className="mt-3 text-[11px] text-[#64748B]">
              Wazehat: ye sirf aap ke apne numbers ka hisaab hai — ye khareed/farokht ka mashwara nahi hai.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
