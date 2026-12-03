"use client";

import { useState } from "react";
import { LESSONS, type Lesson } from "@/lib/latent/lessons";

/**
 * Task 152 — Seekhna (Learn) tab.
 *
 * Chhote, layman-tone lessons (Roman Urdu) — roz-marra ki misaal se
 * finance ka concept. Lesson cards ki grid; click karne par poora
 * lesson khulta hai, aakhir mein PSX note. Video versions jald aa rahe
 * hain (faceless channel ki videos yahin lagengi).
 */

export function LearnView() {
  const [open, setOpen] = useState<Lesson | null>(null);

  if (open) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setOpen(null)}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
        >
          ← Tamam lessons
        </button>

        <div className="rounded-xl border border-white/10 bg-[#111726] p-5">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-xl font-semibold text-[#F4F7FB]">{open.title}</h2>
            <span className="text-xs text-[#64748B]">{open.minutes} minute ka lesson</span>
          </div>
          <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">{open.summary}</p>
          <div className="mt-4 space-y-3">
            {open.body.map((para, i) => (
              <p key={i} className="text-[15px] text-[#C6D2E3] leading-relaxed">
                {para}
              </p>
            ))}
          </div>
          <div className="mt-5 rounded-lg border border-[#00E676]/30 bg-[#00E676]/5 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#00E676] mb-1">PSX mein is ka matlab</div>
            <p className="text-sm text-[#C6D2E3] leading-relaxed">{open.psxNote}</p>
          </div>
        </div>

        <button
          onClick={() => setOpen(null)}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB]"
        >
          ← Tamam lessons
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">Seekhna</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Paisa samajhna mushkil nahi — bas koi asaan zuban mein samjhaye. Har lesson roz-marra ki misaal se
          aik finance concept kholta hai, aakhir mein PSX se us ka taaluq.
        </p>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#111726] p-4 text-sm text-[#94A3B8]">
        <span className="text-[#F4F7FB] font-medium">Video lessons jald aa rahe hain</span> — yehi lessons animated
        video ki shakal mein bhi ayenge. Filhal parh kar seekhein; har lesson sirf chand minute ka hai.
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
              <span className="text-[11px] text-[#64748B]">{l.minutes} min</span>
            </div>
            <div className="mt-2.5 text-[15px] font-semibold text-[#F4F7FB] leading-snug">{l.title}</div>
            <p className="mt-1.5 text-sm text-[#94A3B8] leading-snug line-clamp-3">{l.summary}</p>
            <div className="mt-3 text-xs font-medium text-[#00E676]">Lesson parhein →</div>
          </button>
        ))}
      </div>

      <p className="text-xs text-[#64748B] leading-relaxed">
        Ye lessons aam taleem ke liye hain, kisi stock ko khareedne ya bechne ka mashwara nahi. Investment se pehle
        apni mali haalat aur risk ki had hamesha khud dekhein.
      </p>
    </div>
  );
}
