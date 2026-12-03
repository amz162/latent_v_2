"use client";

import { useEffect, useState } from "react";

/**
 * Task 152 — Calendar tab: aanay wale aur haal ke company RESULTS
 * aur DIVIDEND announcements, date ke hisaab se group kiye hue —
 * taake layman ko pehle se pata ho kis company ka result/dividend
 * kab aa raha hai.
 */

type ResultRow = {
  symbol: string | null;
  company: string | null;
  title: string;
  publishedAt: string | null;
  url: string;
};
type DividendRow = {
  symbol: string;
  company: string | null;
  announcement: string;
  announcedDate: string | null;
  bookClosure: string | null;
};
type CalendarData = { results: ResultRow[]; dividends: DividendRow[]; error?: string };

function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const arr = map.get(k) ?? [];
    arr.push(r);
    map.set(k, arr);
  }
  return [...map.entries()];
}

const dayLabel = (iso: string) => {
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

export function CalendarView() {
  const [data, setData] = useState<CalendarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/calendar", { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setData(j);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const resultGroups = data ? groupBy(data.results, (r) => (r.publishedAt ?? "").slice(0, 10) || "—") : [];
  const dividendGroups = data ? groupBy(data.dividends, (d) => d.announcedDate ?? "—") : [];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">Calendar</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Kis company ka result kab aa raha hai aur dividend kab announce hua — sab aik nazar mein.
        </p>
      </div>

      {loading && <div className="text-sm text-[#94A3B8] py-8 text-center">Load ho raha hai…</div>}
      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}

      {data && (
        <div className="grid gap-4 lg:grid-cols-2 items-start">
          {/* Results */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-1">Results</div>
            <p className="text-[11px] text-[#64748B] mb-3">Haal ke aur aanay wale financial results (pichle 7 din se agle 30 din tak)</p>
            {data.results.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">Is period mein koi result record nahi hai.</p>
            ) : (
              <div className="space-y-4">
                {resultGroups.map(([day, rows]) => (
                  <div key={day}>
                    <div className="text-[11px] uppercase tracking-wide text-[#00E676] font-semibold mb-1.5">{dayLabel(day)}</div>
                    <ul className="space-y-1.5">
                      {rows.map((r, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          {r.symbol && (
                            <span className="shrink-0 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-semibold text-[#F4F7FB]">
                              {r.symbol}
                            </span>
                          )}
                          <a
                            href={r.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#C6D2E3] leading-snug hover:text-[#00E676] hover:underline"
                          >
                            {r.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Dividends */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-1">Dividends</div>
            <p className="text-[11px] text-[#64748B] mb-3">Dividend announcements aur book closure dates (pichle 30 din se agle 60 din tak)</p>
            {data.dividends.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">Is period mein koi dividend announcement record nahi hai.</p>
            ) : (
              <div className="space-y-4">
                {dividendGroups.map(([day, rows]) => (
                  <div key={day}>
                    <div className="text-[11px] uppercase tracking-wide text-[#00E676] font-semibold mb-1.5">{dayLabel(day)}</div>
                    <ul className="space-y-1.5">
                      {rows.map((d, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="shrink-0 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-semibold text-[#F4F7FB]">
                            {d.symbol}
                          </span>
                          <span className="text-[#C6D2E3]">{d.announcement}</span>
                          {d.bookClosure && (
                            <span className="text-[11px] text-[#64748B]">Book closure: {d.bookClosure}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
