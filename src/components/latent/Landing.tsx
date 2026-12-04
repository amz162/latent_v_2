"use client";

// Task 155 — landing page rebuilt: attractive, sales-driven, fully i18n'd.
// Dark premium fintech look matching the app (#0B1220, white/5 panels,
// sky + emerald accents). EVERY visible string comes from t("land.*")
// so the page follows the app's language selection (en default).
// Positioning stays honest: no tips, no promises — verdicts with a
// public paper-trading record. The hero demo card pulls the real OGDC
// consensus from /api/stock-verdicts and falls back to a labelled
// sample snapshot when the fetch fails.

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/latent/i18n";

type DemoState = {
  verdict: string;
  counts: { BUY: number; HOLD: number; NO_TRADE: number };
  models: number;
  live: boolean;
};

const FALLBACK_DEMO: DemoState = {
  verdict: "HOLD",
  counts: { BUY: 3, HOLD: 20, NO_TRADE: 0 },
  models: 23,
  live: false,
};

function Icon({ d, className = "w-6 h-6" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  chart: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  pie: "M12 3a9 9 0 1 0 9 9H12V3zM15 2.8A9 9 0 0 1 21.2 9H15V2.8z",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a1 1 0 0 0-1 1c0 2 1.5 3.5 4 3.5M17 6h3a1 1 0 0 1 1 1c0 2-1.5 3.5-4 3.5",
  users: "M16 19a4 4 0 0 0-8 0M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.5 19a3.5 3.5 0 0 0-2.4-3.2M15.5 4.3a3.5 3.5 0 0 1 0 6.4",
  bell: "M6 9.5a6 6 0 0 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13.5 6 9.5M10 19a2.2 2.2 0 0 0 4 0",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  check: "M4.5 12.5l5 5 10-11",
  cross: "M6 6l12 12M18 6L6 18",
  shield: "M12 3l7 2.5V11c0 4.8-3 8.1-7 10-4-1.9-7-5.2-7-10V5.5L12 3z",
};

function verdictBadge(verdict: string) {
  if (verdict === "BUY") return "bg-emerald-400/15 text-emerald-300 border border-emerald-400/30";
  if (verdict === "SELL") return "bg-red-400/15 text-red-300 border border-red-400/30";
  return "bg-amber-400/15 text-amber-300 border border-amber-400/30";
}

export function Landing() {
  const t = useI18n((s) => s.t);
  const [demo, setDemo] = useState<DemoState>(FALLBACK_DEMO);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Live demo: one real verdict summary (public in open mode).
  useEffect(() => {
    let alive = true;
    fetch("/api/stock-verdicts?symbol=OGDC&horizon=21")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j?.consensus) return;
        const counts = j.counts ?? {};
        setDemo({
          verdict: j.consensus.verdict ?? "HOLD",
          counts: {
            BUY: counts.BUY ?? 0,
            HOLD: counts.HOLD ?? 0,
            NO_TRADE: counts.NO_TRADE ?? 0,
          },
          models: j.models?.length ?? FALLBACK_DEMO.models,
          live: true,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const demoTotal = Math.max(1, demo.counts.BUY + demo.counts.HOLD + demo.counts.NO_TRADE);
  const demoRows: { label: string; n: number; bar: string; text: string }[] = [
    { label: "BUY", n: demo.counts.BUY, bar: "bg-emerald-400", text: "text-emerald-300" },
    { label: "HOLD", n: demo.counts.HOLD, bar: "bg-amber-400", text: "text-amber-300" },
    { label: "NO TRADE", n: demo.counts.NO_TRADE, bar: "bg-slate-400", text: "text-slate-300" },
  ];

  const features: { icon: string; title: string; desc: string }[] = [
    { icon: ICONS.chart, title: t("land.feat.verdicts.title"), desc: t("land.feat.verdicts.desc") },
    { icon: ICONS.pie, title: t("land.feat.portfolio.title"), desc: t("land.feat.portfolio.desc") },
    { icon: ICONS.trophy, title: t("land.feat.league.title"), desc: t("land.feat.league.desc") },
    { icon: ICONS.users, title: t("land.feat.community.title"), desc: t("land.feat.community.desc") },
    { icon: ICONS.bell, title: t("land.feat.alerts.title"), desc: t("land.feat.alerts.desc") },
    { icon: ICONS.book, title: t("land.feat.learn.title"), desc: t("land.feat.learn.desc") },
  ];

  const cmpRows: { label: string; tips: string; latent: string }[] = [1, 2, 3, 4, 5].map((i) => ({
    label: t(`land.cmp.row${i}.label`),
    tips: t(`land.cmp.row${i}.tips`),
    latent: t(`land.cmp.row${i}.latent`),
  }));

  const plans: { name: string; tag: string; price: string; perMonth: boolean; hot: boolean; feats: string[] }[] = [
    {
      name: t("land.plan.free.name"),
      tag: t("land.plan.free.tag"),
      price: "Rs 0",
      perMonth: false,
      hot: false,
      feats: [1, 2, 3, 4].map((i) => t(`land.plan.free.f${i}`)),
    },
    {
      name: t("land.plan.pro.name"),
      tag: t("land.plan.pro.tag"),
      price: "Rs 499",
      perMonth: true,
      hot: true,
      feats: [1, 2, 3, 4, 5].map((i) => t(`land.plan.pro.f${i}`)),
    },
    {
      name: t("land.plan.plus.name"),
      tag: t("land.plan.plus.tag"),
      price: "Rs 999",
      perMonth: true,
      hot: false,
      feats: [1, 2, 3, 4, 5].map((i) => t(`land.plan.plus.f${i}`)),
    },
  ];

  const faqs: { q: string; a: string }[] = [1, 2, 3, 4, 5].map((i) => ({
    q: t(`land.faq.q${i}`),
    a: t(`land.faq.a${i}`),
  }));

  const stats: { value: string; label: string }[] = [1, 2, 3, 4].map((i) => ({
    value: t(`land.stat${i}.value`),
    label: t(`land.stat${i}.label`),
  }));

  return (
    <div className="min-h-screen bg-[#0B1220] text-slate-100 antialiased">
      {/* Sticky top bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B1220]/85 backdrop-blur">
        <div className="max-w-6xl mx-auto flex items-center justify-between px-5 py-3.5">
          <div className="text-xl font-bold tracking-tight">
            Latent<span className="text-sky-400">.pk</span>
          </div>
          <a
            href="/dashboard"
            className="px-4 py-2 rounded-lg bg-sky-500 text-white text-sm font-semibold hover:bg-sky-400 transition-colors"
          >
            {t("land.nav.cta")}
          </a>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[720px] h-[420px] rounded-full bg-sky-500/15 blur-3xl" />
        <div className="pointer-events-none absolute top-40 -left-40 w-[380px] h-[380px] rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="relative max-w-6xl mx-auto px-5 pt-16 pb-16 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              {t("land.hero.badge")}
            </span>
            <h1 className="mt-6 text-4xl md:text-[3.4rem] font-extrabold leading-[1.08] tracking-tight">
              {t("land.hero.title1")}
              <br />
              <span className="text-sky-400">{t("land.hero.title2")}</span>
              <br />
              <span className="text-emerald-400">{t("land.hero.title3")}</span>
            </h1>
            <p className="mt-5 text-slate-300/90 text-base md:text-lg leading-relaxed max-w-xl">
              {t("land.hero.sub")}
            </p>
            <div className="mt-8 flex items-center gap-3 flex-wrap">
              <a
                href="/dashboard"
                className="px-7 py-3.5 rounded-xl bg-sky-500 text-white font-semibold shadow-lg shadow-sky-500/25 hover:bg-sky-400 transition-colors"
              >
                {t("land.hero.cta_explore")}
              </a>
              <a
                href="#pricing"
                className="px-7 py-3.5 rounded-xl border border-white/15 bg-white/5 font-semibold hover:bg-white/10 transition-colors"
              >
                {t("land.hero.cta_plans")}
              </a>
            </div>
            <div className="mt-7 flex flex-wrap gap-2">
              {[t("land.hero.chip1"), t("land.hero.chip2"), t("land.hero.chip3")].map((chip) => (
                <span key={chip} className="inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/10 px-3 py-1.5 text-xs text-slate-300">
                  <Icon d={ICONS.check} className="w-3.5 h-3.5 text-emerald-400" />
                  {chip}
                </span>
              ))}
            </div>
          </div>

          {/* Live verdict demo card */}
          <div className="relative">
            <div className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-sky-500/25 via-transparent to-emerald-500/20 blur-2xl" />
            <div className="relative rounded-2xl border border-white/10 bg-white/5 backdrop-blur p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                  {t("land.demo.title")}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                    demo.live ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-slate-300"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${demo.live ? "bg-emerald-400 animate-pulse" : "bg-slate-400"}`} />
                  {demo.live ? t("land.demo.live") : t("land.demo.sample")}
                </span>
              </div>
              <div className="mt-5 flex items-end justify-between gap-4 flex-wrap">
                <div>
                  <div className="font-mono text-4xl font-extrabold tracking-tight">OGDC</div>
                  <div className="mt-1 text-sm text-slate-400">
                    {t("land.demo.consensus")} · {demo.models} {t("land.demo.models")}
                  </div>
                </div>
                <span className={`text-lg font-extrabold px-4 py-2 rounded-xl ${verdictBadge(demo.verdict)}`}>
                  {demo.verdict}
                </span>
              </div>
              <div className="mt-6 space-y-3">
                {demoRows.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className={row.text}>{row.label}</span>
                      <span className="text-slate-300">{row.n}</span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.bar} transition-all duration-700`}
                        style={{ width: `${Math.round((row.n / demoTotal) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-6 flex gap-2 text-xs leading-relaxed text-slate-400 border-t border-white/10 pt-4">
                <Icon d={ICONS.shield} className="w-4 h-4 shrink-0 text-sky-400" />
                {t("land.demo.note")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Stats band */}
      <section className="border-y border-white/10 bg-white/[0.03]">
        <div className="max-w-6xl mx-auto px-5 py-10 grid grid-cols-2 lg:grid-cols-4 gap-8">
          {stats.map((s) => (
            <div key={s.label} className="text-center lg:text-left">
              <div className="text-3xl md:text-4xl font-extrabold text-sky-400">{s.value}</div>
              <div className="mt-1 text-sm text-slate-400">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="max-w-6xl mx-auto px-5 py-20">
        <h2 className="text-3xl md:text-4xl font-bold text-center tracking-tight">{t("land.features.title")}</h2>
        <p className="mt-3 text-center text-slate-400 max-w-2xl mx-auto">{t("land.features.sub")}</p>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {features.map((f) => (
            <div key={f.title} className="rounded-2xl border border-white/10 bg-white/5 p-6 hover:border-sky-400/40 hover:bg-white/[0.07] transition-colors">
              <div className="w-11 h-11 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                <Icon d={f.icon} />
              </div>
              <h3 className="mt-4 font-semibold text-lg">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="max-w-6xl mx-auto px-5 pb-20">
        <h2 className="text-3xl md:text-4xl font-bold text-center tracking-tight">{t("land.cmp.title")}</h2>
        <p className="mt-3 text-center text-slate-400">{t("land.cmp.sub")}</p>
        <div className="mt-10 rounded-2xl border border-white/10 overflow-hidden">
          <div className="hidden md:grid grid-cols-[0.8fr_1.1fr_1.1fr] bg-white/[0.07] text-sm font-bold">
            <div className="px-5 py-4" />
            <div className="px-5 py-4 text-red-300">{t("land.cmp.col.tips")}</div>
            <div className="px-5 py-4 text-emerald-300">{t("land.cmp.col.latent")}</div>
          </div>
          {cmpRows.map((row, i) => (
            <div
              key={row.label}
              className={`grid md:grid-cols-[0.8fr_1.1fr_1.1fr] gap-3 md:gap-0 px-5 py-4 ${i % 2 ? "bg-white/[0.02]" : "bg-transparent"} border-t border-white/5`}
            >
              <div className="font-semibold text-slate-200">{row.label}</div>
              <div className="flex gap-2 text-sm text-slate-400 md:pr-6">
                <Icon d={ICONS.cross} className="w-4 h-4 mt-0.5 shrink-0 text-red-400" />
                <span><span className="md:hidden font-semibold text-red-300">{t("land.cmp.col.tips")}: </span>{row.tips}</span>
              </div>
              <div className="flex gap-2 text-sm text-slate-200">
                <Icon d={ICONS.check} className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
                <span><span className="md:hidden font-semibold text-emerald-300">{t("land.cmp.col.latent")}: </span>{row.latent}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-white/10 bg-white/[0.03]">
        <div className="max-w-6xl mx-auto px-5 py-20">
          <h2 className="text-3xl md:text-4xl font-bold text-center tracking-tight">{t("land.how.title")}</h2>
          <p className="mt-3 text-center text-slate-400">{t("land.how.sub")}</p>
          <div className="mt-10 grid md:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="rounded-2xl border border-white/10 bg-[#0B1220] p-6 text-center">
                <div className="mx-auto w-11 h-11 rounded-full bg-sky-500 text-white text-lg font-extrabold flex items-center justify-center shadow-lg shadow-sky-500/30">
                  {n}
                </div>
                <h3 className="mt-4 font-semibold text-lg">{t(`land.how.s${n}.title`)}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{t(`land.how.s${n}.desc`)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="max-w-6xl mx-auto px-5 py-20 scroll-mt-20">
        <h2 className="text-3xl md:text-4xl font-bold text-center tracking-tight">{t("land.price.title")}</h2>
        <p className="mt-3 text-center text-slate-400">{t("land.price.sub")}</p>
        <div className="mt-10 grid md:grid-cols-3 gap-4 items-stretch">
          {plans.map((p) => (
            <div
              key={p.name}
              className={`relative rounded-2xl border p-6 flex flex-col ${
                p.hot
                  ? "border-sky-400/60 bg-sky-500/[0.07] shadow-xl shadow-sky-500/10 md:-my-2 md:py-8"
                  : "border-white/10 bg-white/5"
              }`}
            >
              {p.hot && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-[11px] font-extrabold uppercase tracking-wider bg-sky-500 text-white px-3 py-1 rounded-full">
                  {t("land.price.popular")}
                </span>
              )}
              <h3 className="font-bold text-lg">{p.name}</h3>
              <p className="text-sm text-slate-400">{p.tag}</p>
              <div className="mt-4 text-4xl font-extrabold tracking-tight">
                {p.price}
                {p.perMonth && <span className="text-base font-medium text-slate-400"> {t("land.price.per_month")}</span>}
              </div>
              <ul className="mt-5 space-y-2.5 text-sm text-slate-300 flex-1">
                {p.feats.map((x) => (
                  <li key={x} className="flex gap-2">
                    <Icon d={ICONS.check} className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
                    {x}
                  </li>
                ))}
              </ul>
              <a
                href="/dashboard"
                className={`mt-6 text-center px-5 py-3 rounded-xl font-semibold transition-colors ${
                  p.hot ? "bg-sky-500 text-white hover:bg-sky-400" : "border border-white/15 bg-white/5 hover:bg-white/10"
                }`}
              >
                {t("land.price.cta")}
              </a>
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-slate-500">{t("land.price.note")}</p>
      </section>

      {/* FAQ */}
      <section className="max-w-3xl mx-auto px-5 pb-20">
        <h2 className="text-3xl md:text-4xl font-bold text-center tracking-tight">{t("land.faq.title")}</h2>
        <div className="mt-8 space-y-3">
          {faqs.map((f, i) => (
            <div key={f.q} className="rounded-2xl border border-white/10 bg-white/5 overflow-hidden">
              <button
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-medium hover:bg-white/[0.04] transition-colors"
              >
                {f.q}
                <span className={`text-sky-400 text-xl leading-none transition-transform ${openFaq === i ? "rotate-45" : ""}`}>+</span>
              </button>
              {openFaq === i && <p className="px-5 pb-5 text-sm leading-relaxed text-slate-300">{f.a}</p>}
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="max-w-6xl mx-auto px-5 pb-20">
        <div className="relative overflow-hidden rounded-3xl border border-sky-400/30 bg-gradient-to-br from-sky-500/15 via-white/[0.04] to-emerald-500/10 px-6 py-14 text-center">
          <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight">{t("land.final.title")}</h2>
          <p className="mt-3 text-slate-300 max-w-xl mx-auto">{t("land.final.sub")}</p>
          <a
            href="/dashboard"
            className="inline-block mt-8 px-8 py-3.5 rounded-xl bg-sky-500 text-white font-semibold shadow-lg shadow-sky-500/30 hover:bg-sky-400 transition-colors"
          >
            {t("land.final.cta")}
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10">
        <div className="max-w-6xl mx-auto px-5 py-10">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="text-lg font-bold tracking-tight">
              Latent<span className="text-sky-400">.pk</span>
            </div>
            <p className="text-sm text-slate-400">{t("land.footer.tag")}</p>
          </div>
          <p className="mt-6 text-[11px] leading-relaxed text-slate-500 max-w-3xl">{t("land.footer.disclaimer")}</p>
          <p className="mt-4 text-[11px] text-slate-600">© 2026 Latent.pk</p>
        </div>
      </footer>
    </div>
  );
}
