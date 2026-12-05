"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/latent/i18n";
import { actorHeaders } from "@/lib/latent/actor-client";

/**
 * Task 158c — Invite & rewards section (rendered at the bottom of the
 * Plans tab). Shows the actor's personal invite link, progress toward
 * the two free-Pro milestones (7 invites → +15 days, 10 → +15 more),
 * the active-trial banner when a grant is running, and the three
 * social-follow claims (Facebook / Reddit / Instagram). Data comes from
 * GET /api/invite; claims post to /api/invite/social.
 */

type SocialRow = {
  platform: string; // FB | REDDIT | INSTA
  claimed: boolean;
  url: string;
  countsAsInvite: boolean;
};

type InviteStats = {
  code: string;
  link: string;
  invites: number;
  socialFilled: number;
  effectiveInvites: number;
  milestones: { at: number; days: number; granted: boolean }[];
  trial: { active: boolean; expiresAt: string } | null;
  social: SocialRow[];
};

const PLATFORM_LABELS: Record<string, string> = {
  FB: "Facebook",
  REDDIT: "Reddit",
  INSTA: "Instagram",
};

const MILESTONE_LABEL_KEYS: Record<number, string> = {
  7: "invite.milestone_7",
  10: "invite.milestone_10",
};

export function InviteRewards() {
  const t = useI18n((s) => s.t);
  const lang = useI18n((s) => s.lang);
  const [stats, setStats] = useState<InviteStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [claiming, setClaiming] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/invite", { headers: actorHeaders(), cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setStats((await r.json()) as InviteStats);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const fullLink =
    stats && typeof window !== "undefined" ? `${window.location.origin}${stats.link}` : "";

  const copyLink = async () => {
    if (!fullLink) return;
    try {
      await navigator.clipboard.writeText(fullLink);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = fullLink;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const claim = async (platform: string) => {
    setClaiming(platform);
    try {
      const r = await fetch("/api/invite/social", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...actorHeaders() },
        body: JSON.stringify({ platform }),
      });
      if (r.ok) setStats((await r.json()) as InviteStats);
    } catch {
      /* the row simply stays unclaimed; the user can retry */
    } finally {
      setClaiming(null);
    }
  };

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString(lang === "urdu" ? "ur-PK" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  return (
    <div className="rounded-xl border border-white/10 bg-[#111726] p-4 sm:p-5">
      <div className="flex items-center gap-2 text-base font-semibold text-[#F4F7FB]">
        {t("invite.title")}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/emoji/gift.svg" alt="" className="h-5 w-5" />
      </div>
      <p className="text-sm text-[#94A3B8] mt-0.5">{t("invite.sub")}</p>

      {!stats ? (
        <p className="mt-4 text-sm text-[#94A3B8]">{failed ? t("invite.error") : t("invite.loading")}</p>
      ) : (
        <>
          {stats.trial?.active && (
            <div className="mt-4 rounded-lg border border-[#00E676]/30 bg-[#00E676]/5 px-3 py-2 text-sm text-[#C6D2E3]">
              🎁 {t("invite.trial_active")}{" "}
              <span className="font-semibold text-[#00E676]">{fmtDate(stats.trial.expiresAt)}</span>
            </div>
          )}

          <div className="mt-4">
            <div className="text-xs font-medium text-[#94A3B8] uppercase tracking-wide">
              {t("invite.your_link")}
            </div>
            <div className="mt-1.5 flex gap-2">
              <input
                readOnly
                value={fullLink}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-[#F4F7FB] outline-none"
              />
              <button
                onClick={copyLink}
                className="shrink-0 px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90"
              >
                {copied ? t("invite.copied") : t("invite.copy")}
              </button>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium text-[#F4F7FB]">{t("invite.invites_label")}</span>
              <span className="text-lg font-bold text-[#00E676]">{stats.effectiveInvites ?? stats.invites}</span>
            </div>
            {stats.socialFilled > 0 && (
              <p className="mt-1 text-xs text-[#94A3B8]">
                {stats.invites} + {stats.socialFilled} {t("invite.from_follows")}
              </p>
            )}
            <div className="mt-3 space-y-4">
              {stats.milestones.map((m) => {
                const eff = stats.effectiveInvites ?? stats.invites;
                const pct = Math.min(100, Math.round((eff / m.at) * 100));
                return (
                  <div key={m.at}>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-[#C6D2E3]">
                        {t(MILESTONE_LABEL_KEYS[m.at] ?? "invite.milestone_7")}
                      </span>
                      {m.granted ? (
                        <span className="shrink-0 rounded-full bg-[#00E676] px-2.5 py-0.5 text-[11px] font-bold text-[#0A0E1A]">
                          {t("invite.granted")}
                        </span>
                      ) : (
                        <span className="shrink-0 text-xs text-[#94A3B8]">
                          {eff} / {m.at}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#00E676] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10">
            <div className="text-sm font-semibold text-[#F4F7FB]">{t("invite.social_title")}</div>
            <p className="text-xs text-[#94A3B8] mt-0.5">{t("invite.social_sub")}</p>
            <div className="mt-3 space-y-2">
              {stats.social.map((s) => (
                <div
                  key={s.platform}
                  className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5"
                >
                  <span className="text-sm font-medium text-[#F4F7FB]">
                    {PLATFORM_LABELS[s.platform] ?? s.platform}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {s.url ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-white/15 text-xs font-medium text-[#C6D2E3] hover:bg-white/5"
                      >
                        {t("invite.follow")}
                      </a>
                    ) : (
                      <button
                        disabled
                        className="px-3 py-1.5 rounded-lg border border-white/10 text-xs font-medium text-[#64748B] cursor-not-allowed"
                      >
                        {t("invite.soon")}
                      </button>
                    )}
                    {s.claimed ? (
                      <span className="rounded-full border border-[#00E676]/40 bg-[#0A0E1A] px-2.5 py-1 text-[11px] font-semibold text-[#00E676]">
                        {t("invite.claimed")}
                      </span>
                    ) : (
                      <button
                        onClick={() => claim(s.platform)}
                        disabled={claiming !== null}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F4F7FB] disabled:opacity-50"
                      >
                        {claiming === s.platform ? t("invite.claiming") : t("invite.claim")}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
