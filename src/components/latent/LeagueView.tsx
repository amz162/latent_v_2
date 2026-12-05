"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { useI18n } from "@/lib/latent/i18n";
import { StockSearch } from "./StockSearch";
import { Celebration3D, fireCelebration3D } from "@/components/latent/CelebrationBurst";
import { Loader3D } from "@/components/latent/Loader3D";

// Task 168 — empty states use the curated 3D ICON pack
// (/icons3d/*.webp): the user found live 3D candles ugly in empty
// places. Pick-added celebrates with the 3D burst, not emoji.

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
  const t = useI18n((s) => s.t);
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

  const addPick = async (usePointsPick = false) => {
    if (!symbol) { setMsg(t("league.msg_pick")); return; }
    setAdding(true);
    setMsg(null);
    try {
      const r = await fetch("/api/league", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(usePointsPick ? { symbol, usePointsPick: true } : { symbol }),
      });
      const j = await r.json();
      if (r.status === 409 && j.needsHandle) {
        setMsg(t("league.msg_handle"));
        return;
      }
      if (!r.ok) {
        setMsg(
          j.error === "pick_limit" ? t("league.msg_limit") :
          j.error === "duplicate_pick" ? t("league.msg_dup") :
          j.error === "price_not_found" ? t("league.msg_no_price") :
          j.error === "insufficient_points" ? t("points.insufficient") :
          t("league.msg_fail")
        );
        return;
      }
      setSymbol("");
      setMsg(t("league.msg_added"));
      fireCelebration3D(); // Task 168 — pick-added moment celebrates in 3D
      await load();
    } catch {
      setMsg(t("league.msg_network"));
    } finally {
      setAdding(false);
    }
  };

  const picksUsed = data?.myPicks.length ?? 0;

  return (
    <div className="space-y-4 latent-view-in">
      <Celebration3D />
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-[#F4F7FB]">
          {t("league.title")} — {data?.month ?? "…"}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/emoji/rocket.svg" alt="" className="h-6 w-6" />
        </h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          {t("league.subtitle")}
        </p>
      </div>

      {loading && <Loader3D label={t("league.loading")} />}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {data && (
        <>
          <div className="card-fun p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <span className="text-sm font-semibold text-[#F4F7FB]">{t("league.my_picks")} ({picksUsed}/5)</span>
              <span className="ms-auto flex items-center gap-4 text-sm">
                <span className="text-[#94A3B8]">{t("league.my_score")} <span className={`font-semibold ${pctCls(data.myScore)}`}>{pct(data.myScore)}</span></span>
                <span className="text-[#94A3B8]">{t("league.rank")} <span className="font-semibold text-[#F4F7FB]">{data.myRank ?? "—"}</span></span>
              </span>
            </div>

            {data.myPicks.length === 0 && (
              <div className="flex items-center gap-3 mb-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons3d/target.webp" alt="" className="h-14 w-14 shrink-0" />
                <p className="text-sm text-[#94A3B8]">{t("league.no_picks")}</p>
              </div>
            )}
            {data.myPicks.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 mb-3">
                {data.myPicks.map((p) => (
                  <div key={p.id} className="rounded-lg bg-white/5 px-3 py-2">
                    <div className="text-sm font-semibold text-[#F4F7FB]">{p.symbol}</div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">
                      {t("league.entry")} Rs {fmt(p.entryPrice)} · {t("league.now")} Rs {fmt(p.latestPrice)}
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
                  placeholder={t("league.ph_pick")}
                  className="min-w-0 flex-1 sm:flex-none sm:w-80"
                />
                <button
                  onClick={() => addPick()}
                  disabled={adding || !symbol}
                  className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90 disabled:opacity-40 min-h-[44px]"
                >
                  {adding ? t("league.adding") : t("league.add_pick")}
                </button>
              </div>
            ) : picksUsed === 5 ? (
              <div className="space-y-2">
                <p className="text-sm text-[#FFC107]">{t("league.picks_full")}</p>
                {/* Task 163 — one extra pick per month, bought with points */}
                <div className="flex flex-wrap items-center gap-2">
                  <StockSearch
                    value={symbol}
                    onChange={(s) => setSymbol(s || "")}
                    placeholder={t("league.ph_pick")}
                    className="min-w-0 flex-1 sm:flex-none sm:w-80"
                  />
                  <button
                    onClick={() => addPick(true)}
                    disabled={adding || !symbol}
                    className="px-4 py-2 rounded-lg bg-[#FFC107] text-[#231a00] text-sm font-semibold hover:opacity-90 disabled:opacity-40 min-h-[44px]"
                  >
                    {t("league2.extra_pick")}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[#FFC107]">{t("league.picks_full")}</p>
            )}
            {msg && <p className="text-sm text-[#FFC107] mt-2">{msg}</p>}
          </div>

          <div className="card-fun p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-3">{t("league.leaderboard")} — {data.month}</div>
            {data.leaderboard.length === 0 && (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons3d/trophy.webp" alt="" className="h-11 w-11 shrink-0" />
                <p className="text-sm text-[#94A3B8]">{t("fun.league_empty")}</p>
              </div>
            )}
            {data.leaderboard.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                      <th className="py-2 pr-2 font-medium">{t("league.th_rank")}</th>
                      <th className="py-2 pr-2 font-medium">{t("league.th_player")}</th>
                      <th className="py-2 pr-2 font-medium text-right">{t("league.th_picks")}</th>
                      <th className="py-2 font-medium text-right">{t("league.th_score")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leaderboard.map((r) => (
                      <tr key={r.actorId} className="border-b border-white/5">
                        <td className="py-2 pr-2 text-[#64748B] font-mono text-xs">
                          <span className="inline-flex items-center gap-1.5">
                            {/* Task 168 — top-3 spots get 3D trophy/medal icons, not emoji. */}
                            {r.rank === 1 && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src="/icons3d/trophy.webp" alt="" className="h-5 w-5" />
                            )}
                            {r.rank > 1 && r.rank <= 3 && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src="/icons3d/medal.webp" alt="" className="h-5 w-5" />
                            )}
                            {r.rank}
                          </span>
                        </td>
                        <td className="py-2 pr-2 font-medium text-[#F4F7FB]">@{r.handle}</td>
                        <td className="py-2 pr-2 text-right text-[#C6D2E3]">{r.picksCount}</td>
                        <td className={`py-2 text-right font-semibold ${pctCls(r.score)}`}>{pct(r.score)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-[#64748B] mt-3">{t("league.footer_note")}</p>
          </div>
        </>
      )}
    </div>
  );
}
