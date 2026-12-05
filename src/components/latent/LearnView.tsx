"use client";

import { useEffect, useState } from "react";
import { LESSONS, type Lesson } from "@/lib/latent/lessons";
import { useI18n } from "@/lib/latent/i18n";
import { actorHeaders } from "@/lib/latent/actor-client";
import { Check } from "lucide-react";

const DONE_KEY = "latent_lessons_done";

// Task 168 — one small OpenMoji accent per lesson (Gen-Z friendly,
// tasteful): card emoji for the credit-card trap, seedling for
// compound growth, balloon for inflation, umbrella for the emergency
// fund, basket for diversification, scales for opportunity cost.
const LESSON_EMOJI: Record<string, string> = {
  "minimum-payment-trap": "/emoji/card.svg",
  "compound-interest": "/emoji/seedling.svg",
  inflation: "/emoji/balloon.svg",
  "emergency-fund": "/emoji/umbrella.svg",
  diversification: "/emoji/basket.svg",
  "opportunity-cost": "/emoji/scales.svg",
};

/**
 * Task 152 — Seekhna (Learn) tab. Task 154d — chrome via i18n (learn.*
 * keys) and lesson content rendered in the selected language.
 *
 * Chhote, layman-tone lessons — roz-marra ki misaal se finance ka
 * concept. Lesson cards ki grid; click karne par poora lesson khulta
 * hai, aakhir mein PSX note. Video versions jald aa rahe hain (faceless
 * channel ki videos yahin lagengi).
 */

export function LearnView() {
  const t = useI18n((s) => s.t);
  const lang = useI18n((s) => s.lang);
  const [open, setOpen] = useState<Lesson | null>(null);
  // Task 163 — lesson completion (points earn). Completed slugs are
  // mirrored in localStorage for instant UI state; the server credits
  // points idempotently per lesson via /api/learn/complete.
  const [done, setDone] = useState<Set<string>>(new Set());
  const [completing, setCompleting] = useState(false);
  const [earnedMsg, setEarnedMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DONE_KEY);
      if (raw) setDone(new Set(JSON.parse(raw) as string[]));
    } catch {
      // ignore — completion still works, just without the local mirror
    }
  }, []);

  async function completeLesson(slug: string) {
    if (completing || done.has(slug)) return;
    setCompleting(true);
    try {
      const r = await fetch("/api/learn/complete", {
        method: "POST",
        headers: { ...actorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      const d = await r.json().catch(() => null);
      if (r.ok) {
        const next = new Set(done);
        next.add(slug);
        setDone(next);
        try {
          window.localStorage.setItem(DONE_KEY, JSON.stringify([...next]));
        } catch { /* ignore */ }
        if (d?.earned && d?.amount) {
          setEarnedMsg(t("learn2.earned").replace("{points}", String(d.amount)));
        }
      }
    } catch {
      // leave un-completed; the user can tap again
    } finally {
      setCompleting(false);
    }
  }

  if (open) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setOpen(null)}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
        >
          {t("learn.all_lessons")}
        </button>

        <div className="card-fun p-5">
          <div className="flex flex-wrap items-center gap-3">
            {LESSON_EMOJI[open.slug] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={LESSON_EMOJI[open.slug]} alt="" className="h-7 w-7" />
            )}
            <h2 className="text-xl font-semibold text-[#F4F7FB]">{open.title[lang]}</h2>
            <span className="text-xs text-[#64748B]">
              {open.minutes} {t("learn.minute_lesson")}
            </span>
          </div>
          <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">{open.summary[lang]}</p>
          <div className="mt-4 space-y-3">
            {open.body[lang].map((para, i) => (
              <p key={i} className="text-[15px] text-[#C6D2E3] leading-relaxed">
                {para}
              </p>
            ))}
          </div>
          <div className="mt-5 rounded-lg border border-[#00E676]/30 bg-[#00E676]/5 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#00E676] mb-1">{t("learn.psx_meaning")}</div>
            <p className="text-sm text-[#C6D2E3] leading-relaxed">{open.psxNote[lang]}</p>
          </div>
          {/* Task 163 — completion earns points (once per lesson) */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {done.has(open.slug) ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00E676]/40 bg-[#00E676]/10 px-4 py-2 text-sm font-semibold text-[#00E676] min-h-[44px]">
                <Check className="h-4 w-4" /> {t("learn2.completed")}
              </span>
            ) : (
              <button
                onClick={() => completeLesson(open.slug)}
                disabled={completing}
                className="rounded-lg bg-[#00E676] text-[#0A0E1A] px-4 py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-40 min-h-[44px]"
              >
                {t("learn2.complete")}
              </button>
            )}
            {earnedMsg && <span className="text-sm font-medium text-[#FFC107]">{earnedMsg}</span>}
          </div>
        </div>

        <button
          onClick={() => setOpen(null)}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
        >
          {t("learn.all_lessons")}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold text-[#F4F7FB]">
          {t("learn.title")}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/emoji/gradcap.svg" alt="" className="h-6 w-6" />
        </h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">{t("learn.intro")}</p>
      </div>

      <div className="card-fun p-4 text-sm text-[#94A3B8]">
        <span className="text-[#F4F7FB] font-medium">{t("learn.video_soon_title")}</span>
        {t("learn.video_soon_body")}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LESSONS.map((l, idx) => (
          <button
            key={l.slug}
            onClick={() => setOpen(l)}
            className="card-fun p-4 text-left hover:border-[#00E676]/40 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-[#00E676]/15 border border-[#00E676]/30 px-2 py-0.5 text-xs font-bold text-[#00E676]">
                {idx + 1}
              </span>
              {LESSON_EMOJI[l.slug] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={LESSON_EMOJI[l.slug]} alt="" className="h-5 w-5" />
              )}
              <span className="text-[11px] text-[#64748B]">
                {l.minutes} {t("learn.min_short")}
              </span>
              {done.has(l.slug) && (
                <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-[#00E676]">
                  <Check className="h-3.5 w-3.5" /> {t("learn2.completed")}
                </span>
              )}
            </div>
            <div className="mt-2.5 text-[15px] font-semibold text-[#F4F7FB] leading-snug">{l.title[lang]}</div>
            <p className="mt-1.5 text-sm text-[#94A3B8] leading-snug line-clamp-3">{l.summary[lang]}</p>
            <div className="mt-3 text-xs font-medium text-[#00E676]">{t("learn.read_lesson")}</div>
          </button>
        ))}
      </div>

      <p className="text-xs text-[#64748B] leading-relaxed">{t("learn.disclaimer")}</p>
    </div>
  );
}
