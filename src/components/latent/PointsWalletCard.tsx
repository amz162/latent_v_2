"use client";

// Task 163 — points wallet card (dashboard, next to the check-in card).
// Balance (big, mono), level chip + progress to the next level, streak
// freezes, a redeem panel with LIVE prices from /api/points, the last
// 5 wallet movements and a mini monthly leaderboard (top 5). All text
// via points.* i18n keys (en / roman_urdu / urdu).

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/latent/i18n";
import { actorHeaders } from "@/lib/latent/actor-client";
import { fireCelebration } from "@/components/latent/CelebrationBurst";
import { Coins, Snowflake, Trophy, ChevronDown, Check } from "lucide-react";
import dynamic from "next/dynamic";

// Task 166 — live 3D (three.js), lazy-mounted. Task 168 — the balance
// visual is now the real 3D WALLET variant (the user did not want the
// coin repeated here: "wallet wali jagah wallet 3D dikhao").
const Fx3D = dynamic(() => import("./Fx3D").then((m) => m.Fx3D), {
  ssr: false,
  loading: () => null,
});

interface WalletState {
  balance: number;
  lifetimeEarned: number;
  level: { name: string; threshold: number; nextName: string | null; nextThreshold: number | null; progressPct: number };
  freezes: number;
  offers: { key: string; price: number }[];
  lockableTabs: string[];
  recent: { kind: string; delta: number; ref: string | null; note: string | null; createdAt: string }[];
}

interface Leader { rank: number; displayName: string; points: number }

export function PointsWalletCard() {
  const t = useI18n((s) => s.t);
  const [state, setState] = useState<WalletState | null>(null);
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<{ offer: string; price: number; tab: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [w, lb] = await Promise.all([
        fetch("/api/points", { headers: actorHeaders() }).then((r) => (r.ok ? r.json() : null)),
        fetch("/api/points/leaderboard").then((r) => (r.ok ? r.json() : null)),
      ]);
      if (w) setState(w as WalletState);
      if (lb?.leaders) setLeaders((lb.leaders as Leader[]).slice(0, 5));
    } catch {
      // card simply stays hidden/empty on network failure
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function confirmRedeem() {
    if (!pending || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/points/redeem", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ offerKey: pending.offer, tabKey: pending.tab || undefined }),
      });
      const d = await r.json().catch(() => null);
      if (r.ok && d?.ok) {
        setState(d as WalletState);
        setPending(null);
        setMsg({ ok: true, text: t("points.done") });
        fireCelebration();
        load();
      } else {
        setMsg({
          ok: false,
          text: d?.error === "insufficient_points" ? t("points.insufficient") : (d?.message ?? d?.error ?? "Error"),
        });
      }
    } catch {
      setMsg({ ok: false, text: "Network error" });
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;
  const lvl = state.level;

  return (
    <Card className="card-fun border-white/[0.08] mb-6">
      <CardContent className="p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          {/* Balance */}
          <div className="flex items-center gap-3">
            <div className="w-14 shrink-0">
              <Fx3D variant="wallet" height={44} />
            </div>
            <div>
              <div className="text-xl font-bold text-[#F4F7FB] leading-none font-mono">
                {state.balance.toLocaleString()}{" "}
                <span className="text-xs font-medium text-[#94A3B8]">{t("points.pts")}</span>
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">{t("points.title")}</div>
            </div>
          </div>

          {/* Level */}
          <div className="min-w-[170px] flex-1 max-w-xs">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FFC107]/40 bg-[#FFC107]/10 px-2 py-0.5 text-[11px] font-bold text-[#FFC107]">
                <Trophy className="h-3 w-3" /> {lvl.name}
              </span>
              <span className="text-[11px] text-[#64748B]">
                {t("points.lifetime")}: <span className="font-mono text-[#94A3B8]">{state.lifetimeEarned.toLocaleString()}</span>
              </span>
            </div>
            <div className="h-1.5 bg-white/[0.06] rounded-full mt-2 overflow-hidden">
              <div className="h-full bg-[#FFC107] rounded-full" style={{ width: `${lvl.progressPct}%` }} />
            </div>
            <div className="text-[10px] text-[#64748B] mt-1">
              {lvl.nextName
                ? t("points.next_level").replace("{name}", lvl.nextName).replace("{n}", String(lvl.nextThreshold))
                : t("points.max_level")}
            </div>
          </div>

          {/* Freezes + redeem toggle */}
          <div className="flex items-center gap-4 ml-auto">
            <div className="text-right">
              <div className="flex items-center gap-1 text-[#7DD3FC]">
                <Snowflake className="h-4 w-4" />
                <span className="font-mono font-bold text-[#F4F7FB]">{state.freezes}</span>
              </div>
              <div className="text-[10px] text-[#64748B]">{t("points.freezes")}</div>
            </div>
            <Button
              onClick={() => setOpen((v) => !v)}
              className="bg-[#FFC107] hover:bg-[#FFB300] text-[#231a00] font-semibold min-h-[44px]"
            >
              <Coins className="h-4 w-4 mr-1.5" />
              {t("points.redeem")}
              <ChevronDown className={`h-4 w-4 ml-1 transition-transform ${open ? "rotate-180" : ""}`} />
            </Button>
          </div>
        </div>

        {open && (
          <div className="mt-4 border-t border-white/[0.07] pt-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">{t("points.offers")}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.offers.map((o) => (
                <div key={o.key} className="flex items-center gap-2 rounded-xl bg-[#0A0E1A]/60 border border-white/[0.06] px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-[#F4F7FB] font-medium truncate">{t(`points.offer.${o.key}`)}</div>
                    <div className="text-[11px] text-[#FFC107] font-mono">{o.price} {t("points.pts")}</div>
                  </div>
                  {o.key === "league_extra_pick" ? (
                    <span className="text-[10px] text-[#64748B] text-right max-w-[110px]">{t("points.in_league")}</span>
                  ) : o.key === "tab_pass" ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        id="points-tab-picker"
                        className="bg-[#131829] border border-white/[0.12] rounded-md text-xs text-[#F4F7FB] px-2 min-h-[40px] max-w-[130px]"
                        defaultValue=""
                      >
                        <option value="" disabled>{t("points.choose_tab")}</option>
                        {state.lockableTabs.map((v) => (
                          <option key={v} value={v}>{t(`points.tab.${v}`)}</option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={busy}
                        className="bg-[#00E676] hover:bg-[#00C853] text-[#06230F] font-semibold min-h-[40px]"
                        onClick={() => {
                          const sel = document.getElementById("points-tab-picker") as HTMLSelectElement | null;
                          if (sel?.value) setPending({ offer: o.key, price: o.price, tab: sel.value });
                        }}
                      >
                        {t("points.redeem")}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy}
                      className="bg-[#00E676] hover:bg-[#00C853] text-[#06230F] font-semibold min-h-[40px]"
                      onClick={() => setPending({ offer: o.key, price: o.price, tab: "" })}
                    >
                      {t("points.redeem")}
                    </Button>
                  )}
                </div>
              ))}
            </div>

            {pending && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[#FFC107]/30 bg-[#FFC107]/5 px-3 py-2.5">
                <span className="text-sm text-[#F4F7FB]">
                  {t(`points.offer.${pending.offer}`)} — {t("points.redeem_q").replace("{price}", String(pending.price))}
                </span>
                <span className="ml-auto flex gap-2">
                  <Button size="sm" disabled={busy} onClick={confirmRedeem} className="bg-[#00E676] hover:bg-[#00C853] text-[#06230F] font-semibold min-h-[40px]">
                    <Check className="h-4 w-4 mr-1" /> {t("points.confirm")}
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setPending(null)} className="border-white/[0.12] text-[#94A3B8] min-h-[40px]">
                    {t("points.cancel")}
                  </Button>
                </span>
              </div>
            )}
            {msg && (
              <p className={`mt-2 text-sm ${msg.ok ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>{msg.text}</p>
            )}

            <div className="grid gap-4 md:grid-cols-2 mt-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">{t("points.recent")}</div>
                <div className="space-y-1.5">
                  {state.recent.slice(0, 5).map((r, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-[#94A3B8]">{t(`points.kind.${r.kind}`)}</span>
                      <span className={`font-mono font-semibold ${r.delta >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                        {r.delta >= 0 ? "+" : ""}{r.delta}
                      </span>
                    </div>
                  ))}
                  {state.recent.length === 0 && <p className="text-xs text-[#64748B]">—</p>}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                  {t("points.leaderboard")}{" "}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/emoji/moneybag.svg" alt="" className="h-3.5 w-3.5" />
                </div>
                <div className="space-y-1.5">
                  {leaders.map((l) => (
                    <div key={l.rank} className="flex items-center justify-between text-xs">
                      <span className="flex items-center text-[#94A3B8]">
                        {l.rank <= 3 ? (
                          // Task 168 — top-3 spots get the 3D medal icon, not an emoji.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src="/icons3d/medal.webp" alt="" className="h-[18px] w-[18px] mr-1.5" />
                        ) : (
                          <span className="font-mono text-[#FFC107] mr-1.5">#{l.rank}</span>
                        )}
                        {l.displayName}
                      </span>
                      <span className="font-mono font-semibold text-[#F4F7FB]">{l.points.toLocaleString()}</span>
                    </div>
                  ))}
                  {leaders.length === 0 && <p className="text-xs text-[#64748B]">—</p>}
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
