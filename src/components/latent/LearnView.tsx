"use client";

import { useState } from "react";
import { LESSONS, type Lesson } from "@/lib/latent/lessons";
import { useI18n } from "@/lib/latent/i18n";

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

  if (open) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setOpen(null)}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
        >
          {t("learn.all_lessons")}
        </button>

        <div className="rounded-xl border border-white/10 bg-[#111726] p-5">
          <div className="flex flex-wrap items-baseline gap-3">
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
        <h2 className="text-xl font-semibold text-[#F4F7FB]">{t("learn.title")}</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">{t("learn.intro")}</p>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#111726] p-4 text-sm text-[#94A3B8]">
        <span className="text-[#F4F7FB] font-medium">{t("learn.video_soon_title")}</span>
        {t("learn.video_soon_body")}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LESSONS.map((l, idx) => (
          <button
            key={l.slug}
            onClick={() => setOpen(l)}
            className="rounded-xl border border-white/10 bg-[#111726] p-4 text-left hover:border-[#00E676]/40 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-[#00E676]/15 border border-[#00E676]/30 px-2 py-0.5 text-xs font-bold text-[#00E676]">
                {idx + 1}
              </span>
              <span className="text-[11px] text-[#64748B]">
                {l.minutes} {t("learn.min_short")}
              </span>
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
