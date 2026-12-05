"use client";

// Task 162 — daily check-in streak card (Daraz-style escalating 7-day
// cycle). Shows the streak flame, the 7 cycle dots with their points,
// total points, and the check-in button. State comes from /api/checkin,
// keyed by the shared actor identity (see lib/latent/actor-client).

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/latent/i18n";
import { actorHeaders } from "@/lib/latent/actor-client";
import { Check, Coins } from "lucide-react";
import { fireCelebration3D } from "@/components/latent/CelebrationBurst";
import dynamic from "next/dynamic";

// Task 166 — live 3D gold coin (three.js), lazy-mounted, next to the
// points total.
const Fx3D = dynamic(() => import("./Fx3D").then((m) => m.Fx3D), {
  ssr: false,
  loading: () => null,
});

interface CycleDay {
  points: number;
  state: "done" | "today" | "upcoming";
}

interface CheckInState {
  checkedToday: boolean;
  streak: number;
  totalPoints: number;
  cycle: CycleDay[];
  nextPoints: number;
  alreadyChecked?: boolean;
  earnedPoints?: number;
}

export function CheckInCard() {
  const t = useI18n((s) => s.t);
  const [state, setState] = useState<CheckInState | null>(null);
  const [busy, setBusy] = useState(false);
  const [justEarned, setJustEarned] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/checkin", { headers: actorHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setState(d))
      .catch(() => {});
  }, []);

  async function doCheckIn() {
    if (busy || !state || state.checkedToday) return;
    setBusy(true);
    try {
      const r = await fetch("/api/checkin", {
        method: "POST",
        headers: actorHeaders(),
      });
      if (r.ok) {
        const d = (await r.json()) as CheckInState;
        setState(d);
        if (!d.alreadyChecked && d.earnedPoints) {
          setJustEarned(d.earnedPoints);
          fireCelebration3D(); // Task 168 — streak moment celebrates in 3D, not emoji
        }
      }
    } catch {
      // leave the card as-is; the user can tap again
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;

  return (
    <Card className="card-fun border-white/[0.08] mb-6">
      <CardContent className="p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          {/* Streak flame — Task 168: real animated 3D flame (Fx3D),
              replacing the flat flame icon/emoji the user rejected. */}
          <div className="flex items-center gap-3">
            <div className="w-11 shrink-0" aria-hidden="true">
              <Fx3D variant="fire" height={46} />
            </div>
            <div>
              <div className="text-xl font-bold text-[#F4F7FB] leading-none">
                {state.streak}{" "}
                <span className="text-xs font-medium text-[#94A3B8]">
                  {t("checkin.streak_label")}
                </span>
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                {t("checkin.title")}
              </div>
            </div>
          </div>

          {/* 7-day cycle dots */}
          <div className="flex items-end gap-1.5 sm:gap-2">
            {state.cycle.map((d, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div
                  className={`flex items-center justify-center h-9 w-9 rounded-full border text-[11px] font-bold ${
                    d.state === "done"
                      ? "bg-[#00E676] border-[#00E676] text-[#06230F]"
                      : d.state === "today"
                        ? "bg-[#00E676]/10 border-[#00E676] text-[#00E676] animate-pulse"
                        : "bg-white/[0.03] border-white/[0.12] text-[#94A3B8]"
                  }`}
                  title={t("checkin.day").replace("{n}", String(i + 1))}
                >
                  {d.state === "done" ? <Check className="h-4 w-4" /> : `+${d.points}`}
                </div>
                <span className="text-[9px] text-[#64748B]">
                  {t("checkin.day").replace("{n}", String(i + 1))}
                </span>
              </div>
            ))}
          </div>

          {/* Total + action */}
          <div className="flex items-center gap-4 ml-auto">
            <div className="w-10 shrink-0">
              <Fx3D variant="coin" height={40} />
            </div>
            <div className="text-right">
              <div className="flex items-center gap-1 text-[#FFC107]">
                <Coins className="h-4 w-4" />
                <span className="font-mono font-bold text-[#F4F7FB]">
                  {state.totalPoints}
                </span>
              </div>
              <div className="text-[10px] text-[#64748B]">
                {t("checkin.total_points")}
              </div>
            </div>
            {state.checkedToday ? (
              <div className="text-right">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[#00E676]">
                  <Check className="h-4 w-4" /> {t("checkin.done")}{" "}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/emoji/party.svg" alt="" className="h-[18px] w-[18px]" />
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  {justEarned
                    ? t("checkin.earned").replace("{points}", String(justEarned))
                    : t("checkin.come_tomorrow")}
                </div>
              </div>
            ) : (
              <Button
                onClick={doCheckIn}
                disabled={busy}
                className="bg-[#00E676] hover:bg-[#00C853] text-[#06230F] font-semibold min-h-[44px]"
              >
                {t("checkin.button_points").replace(
                  "{points}",
                  String(state.nextPoints),
                )}
              </Button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-[#64748B] mt-3">{t("checkin.subtitle")}</p>
      </CardContent>
    </Card>
  );
}
