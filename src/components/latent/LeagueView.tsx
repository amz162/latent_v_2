"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { StockSearch } from "./StockSearch";

/**
 * Task 152 — Monthly paper League.
 *
 * Har month har khiladi 5 stocks chunta hai (virtual, koi asal paisa
 * nahi). Score = har pick ki entry price se ab tak ki return ka
 * majmooa. Mahine ke aakhir mein sab se zyada score wala Bara Khiladi.
 */

type Pick = {
  id: string; symbol: string; entryPrice: number;
  latestPrice: number | null; returnPct: number | null; createdAt: string;
};
type LeagueData = {
  month: string;
  leaderboard: { rank: number; actorId: string; handle: string; picksCount: number; score: number }[];
  myPicks: Pick[];
  myScore: number;
  myRank: number | null;
};

const fmt = (n: number | null | undefined, d = 2) =>
  n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = (n: number | null | undefined) =>
  n == null ? "—" : `${n > 0 ? "+" : ""}${fmt(n)}%`;
const pctCls = (n: number | null | undefined) =>
  n == null ? "text-[#94A3B8]" : n > 0 ? "text-[#00E676]" : n < 0 ? "text-[#FF5252]" : "text-[#F4F7FB]";

export function LeagueView() {
  const [data, setData] = useState<LeagueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [symbol, setSymbol] = useState("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/league", { headers: actorHeaders() });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    }
  }, []);

  useEffect(() => {
    (async () => { setLoading(true); await load(); setLoading(false); })();
  }, [load]);

  const addPick = async () => {
    if (!symbol) { setMsg("Pehle stock chunein."); return; }
    setAdding(true);
    setMsg(null);
    try {
      const r = await fetch("/api/league", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ symbol }),
      });
      const j = await r.json();
      if (r.status === 409 && j.needsHandle) {
        setMsg("Pehle Community tab mein apna handle banayein, phir league mein hissa lein.");
        return;
      }
      if (!r.ok) {
        setMsg(
          j.error === "pick_limit" ? "Is month ke 5 picks mukammal ho gaye hain." :
          j.error === "duplicate_pick" ? "Ye stock is month pehle se aap ke picks mein hai." :
          j.error === "price_not_found" ? "Is stock ki price nahi mili." :
          "Pick shamil nahi ho saka, dobara koshish karein."
        );
        return;
      }
      setSymbol("");
      setMsg("Pick shamil ho gaya.");
      await load();
    } catch {
      setMsg("Network ka masla hai, dobara koshish karein.");
    } finally {
      setAdding(false);
    }
  };

  const picksUsed = data?.myPicks.length ?? 0;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">League — {data?.month ?? "…"}</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Har month 5 stocks chunein (virtual — asal paisa nahi lagta). Aap ka score aap ke picks ki majmooi return hai.
        </p>
      </div>

      {loading && <div className="text-sm text-[#94A3B8] py-8 text-center">Loading…</div>}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {data && (
        <>
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <span className="text-sm font-semibold text-[#F4F7FB]">Meray picks ({picksUsed}/5)</span>
              <span className="ms-auto flex items-center gap-4 text-sm">
                <span className="text-[#94A3B8]">Meray score: <span className={`font-semibold ${pctCls(data.myScore)}`}>{pct(data.myScore)}</span></span>
                <span className="text-[#94A3B8]">Rank: <span className="font-semibold text-[#F4F7FB]">{data.myRank ?? "—"}</span></span>
              </span>
            </div>

            {data.myPicks.length === 0 && (
              <p className="text-sm text-[#94A3B8] mb-3">Abhi koi pick nahi — neeche se pehla stock chunein.</p>
            )}
            {data.myPicks.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 mb-3">
                {data.myPicks.map((p) => (
                  <div key={p.id} className="rounded-lg bg-white/5 px-3 py-2">
                    <div className="text-sm font-semibold text-[#F4F7FB]">{p.symbol}</div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">
                      Entry Rs {fmt(p.entryPrice)} · Ab Rs {fmt(p.latestPrice)}
                    </div>
                    <div className={`text-sm font-semibold mt-0.5 ${pctCls(p.returnPct)}`}>{pct(p.returnPct)}</div>
                  </div>
                ))}
              </div>
            )}

            {picksUsed < 5 ? (
              <div className="flex flex-wrap items-center gap-2">
                <StockSearch
                  value={symbol}
                  onChange={(s) => setSymbol(s || "")}
                  placeholder="League ke liye stock chunein"
                  className="min-w-0 flex-1 sm:flex-none sm:w-80"
                />
                <button
                  onClick={addPick}
                  disabled={adding || !symbol}
                  className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40"
                >
                  {adding ? "Shamil ho raha hai…" : "Pick shamil karein"}
                </button>
              </div>
            ) : (
              <p className="text-sm text-[#FFC107]">Is month ke 5 picks mukammal hain — aglay month naye picks honge.</p>
            )}
            {msg && <p className="text-sm text-[#FFC107] mt-2">{msg}</p>}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-3">Leaderboard — {data.month}</div>
            {data.leaderboard.length === 0 && (
              <p className="text-sm text-[#94A3B8]">Is month abhi koi pick nahi — pehle khiladi aap banein.</p>
            )}
            {data.leaderboard.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                      <th className="py-2 pr-2 font-medium">Rank</th>
                      <th className="py-2 pr-2 font-medium">Khiladi</th>
                      <th className="py-2 pr-2 font-medium text-right">Picks</th>
                      <th className="py-2 font-medium text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leaderboard.map((r) => (
                      <tr key={r.actorId} className="border-b border-white/5">
                        <td className="py-2 pr-2 text-[#64748B] font-mono text-xs">{r.rank}</td>
                        <td className="py-2 pr-2 font-medium text-[#F4F7FB]">@{r.handle}</td>
                        <td className="py-2 pr-2 text-right text-[#C6D2E3]">{r.picksCount}</td>
                        <td className={`py-2 text-right font-semibold ${pctCls(r.score)}`}>{pct(r.score)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-[#64748B] mt-3">Har month naye picks — mahine ke aakhir mein Bara Khiladi decide hoga</p>
          </div>
        </>
      )}
    </div>
  );
}
