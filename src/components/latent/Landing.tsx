"use client";

// Task 152 — landing page rebuilt for the layman PSX investor.
// Positioning (deliberate): NO tips, NO promises — "har model ka verdict,
// saboot ke saath". One promise, a live-feel demo strip, the difference
// vs WhatsApp tip groups, PKR pricing, and an FAQ that answers the fears
// a first-time visitor actually has. Copy is Roman Urdu-first because
// that is how the target audience reads.

import { useEffect, useState } from "react";
import { useLatentStore } from "@/lib/latent/store";

type DemoRow = { symbol: string; verdict: string; detail: string };

const FALLBACK_DEMO: DemoRow[] = [
  { symbol: "OGDC", verdict: "HOLD", detail: "23 models: 3 BUY · 20 HOLD" },
  { symbol: "PRL", verdict: "MIXED", detail: "models ki aksariyat ehtiyaat par hai" },
  { symbol: "LUCK", verdict: "HOLD", detail: "bara consensus — koi taiz signal nahi" },
];

const FAQS: { q: string; a: string }[] = [
  {
    q: "Kya ye mujhe buy/sell ki tip deta hai?",
    a: "Nahi. Latent tip nahi deta. Ye 60+ AI models ka mila-jula verdict, har model ka apna record, aur market ka data aik jagah dikhata hai — taake aap apna faisla saboot ke saath kar saken. Aakhri faisla hamesha aap ka hota hai.",
  },
  {
    q: "Kya models hamesha sahi hotay hain?",
    a: "Nahi — aur jo ye daawa kare, us se bachein. Isi liye hum har model ka paper-trading record khula rakhte hain: kitni trades huin, kitni jeetien, kitna nuqsan. Jo model saboot nahi deta, us par bharosa bhi mat karein.",
  },
  {
    q: "Mera paisa yahan lagta hai kya?",
    a: "Nahi. Latent research platform hai, broker nahi. Aap ka paisa aap ke apne broker (jaise JS InvestPro, AKD waghera) ke paas rehta hai. Hum sirf maloomat aur tools dete hain.",
  },
  {
    q: "Payment kaisay hogi?",
    a: "JazzCash aur Easypaisa se — card ki zaroorat nahi. Filhal platform sab ke liye open hai; paid plans jald aa rahe hain.",
  },
  {
    q: "Main bilkul naya hun, mujhe kuch nahi aata. Mere kaam ka hai?",
    a: "Bilkul — Seekhna section mein 2-minute ki asaan lessons hain, Community mein log apne views record ke saath dete hain (kon naya hai, kon bara khiladi — sab ka score nazar aata hai), aur Paper League mein baghair paisay ke practice kar sakte hain.",
  },
];

export function Landing() {
  const setView = useLatentStore((s) => s.setView);
  const [demo, setDemo] = useState<DemoRow[]>(FALLBACK_DEMO);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Live-feel demo: pull one real verdict summary (public in open mode).
  useEffect(() => {
    let alive = true;
    fetch("/api/stock-verdicts?symbol=OGDC&horizon=21")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j?.consensus) return;
        const c = j.consensus;
        const counts = j.counts ?? {};
        setDemo([
          {
            symbol: "OGDC",
            verdict: c.verdict ?? "HOLD",
            detail: `${j.models?.length ?? 23} models: ${counts.BUY ?? 0} BUY · ${counts.HOLD ?? 0} HOLD · ${counts.NO_TRADE ?? 0} NO TRADE`,
          },
          ...FALLBACK_DEMO.slice(1),
        ]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const go = () => setView("dashboard");

  return (
    <div className="min-h-screen bg-[#0A0E1A] text-slate-100">
      {/* Header */}
      <header className="max-w-6xl mx-auto flex items-center justify-between px-5 py-5">
        <div className="text-xl font-bold tracking-tight">
          Latent<span className="text-[#00E676]">.pk</span>
        </div>
        <button
          onClick={go}
          className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-semibold hover:opacity-90"
        >
          Platform Kholein — Muft
        </button>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-5 pt-10 pb-14 text-center">
        <h1 className="text-4xl md:text-5xl font-bold leading-tight">
          PSX ka har stock.
          <br />
          <span className="text-[#00E676]">60+ AI models ka verdict.</span>
          <br />
          Saboot ke saath.
        </h1>
        <p className="mt-5 text-slate-300 max-w-2xl mx-auto text-base md:text-lg">
          WhatsApp tip groups ka zamana gaya. Latent par har model apni prediction
          record karwata hai, paper trading mein us ka hisaab hota hai, aur aap ko
          sirf wohi nazar aata hai jo saboot ke saath khara utra ho.
        </p>
        <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
          <button
            onClick={go}
            className="px-6 py-3 rounded-xl bg-[#00E676] text-[#0A0E1A] font-semibold hover:opacity-90"
          >
            Muft Shuru Karein
          </button>
          <button
            onClick={() => setView("pricing")}
            className="px-6 py-3 rounded-xl border border-slate-600 font-semibold hover:bg-slate-800"
          >
            Plans Dekhein
          </button>
        </div>
        <p className="mt-3 text-xs text-slate-500">Koi card nahi · Koi signup jhanjhat nahi · Urdu / Roman Urdu / English</p>

        {/* Demo strip */}
        <div className="mt-10 grid md:grid-cols-3 gap-3 text-left">
          {demo.map((d) => (
            <div key={d.symbol} className="rounded-xl border border-slate-700/60 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold">{d.symbol}</span>
                <span
                  className={`text-xs font-bold px-2 py-1 rounded ${
                    d.verdict === "BUY"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : d.verdict === "SELL"
                        ? "bg-red-500/15 text-red-300"
                        : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {d.verdict}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-400">{d.detail}</p>
              <p className="mt-1 text-[11px] text-slate-500">Tamam models ka mila-jula verdict — tip nahi, data hai.</p>
            </div>
          ))}
        </div>
      </section>

      {/* Difference vs tip groups */}
      <section className="max-w-6xl mx-auto px-5 pb-14">
        <h2 className="text-2xl font-bold text-center">Tip group vs Latent</h2>
        <div className="mt-6 grid md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-5">
            <h3 className="font-semibold text-red-300">WhatsApp / Telegram tip groups</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-300">
              <li>• "Kal ye stock upper lock!" — baghair saboot ke</li>
              <li>• Ghalat ho jaye to message delete, koi record nahi</li>
              <li>• Admin pehle khud khareedta hai, aap ko baad mein batata hai</li>
              <li>• Nuqsan aap ka, jawab kisi ka nahi</li>
            </ul>
          </div>
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-5">
            <h3 className="font-semibold text-emerald-300">Latent.pk</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-300">
              <li>• Har prediction pehle record hoti hai, baad mein score</li>
              <li>• 60+ models — classical ML, statistical, deep learning, AI analyst</li>
              <li>• Paper trading ka khula record: jeet, haar, sab nazar aata hai</li>
              <li>• Community mein bhi har view record + score ke saath</li>
            </ul>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto px-5 pb-14">
        <h2 className="text-2xl font-bold text-center">Kaam kaisay karta hai?</h2>
        <div className="mt-6 grid md:grid-cols-3 gap-4 text-center">
          {[
            { n: "1", t: "Stock chunein", d: "1,000+ PSX stocks mein se koi bhi — search karein aur us ki report card kholein." },
            { n: "2", t: "Verdict dekhein", d: "Tamam models ka BUY / HOLD / NO TRADE, entry, stop-loss aur targets — wajah ke saath." },
            { n: "3", t: "Record par bharosa karein", d: "Jo model saboot de, us ki sunein. Paper League mein khud practice karke apna score banayein." },
          ].map((s) => (
            <div key={s.n} className="rounded-xl border border-slate-700/60 bg-slate-900/60 p-5">
              <div className="mx-auto w-9 h-9 rounded-full bg-[#00E676] text-[#0A0E1A] font-bold flex items-center justify-center">{s.n}</div>
              <h3 className="mt-3 font-semibold">{s.t}</h3>
              <p className="mt-1 text-sm text-slate-400">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section className="max-w-6xl mx-auto px-5 pb-14">
        <h2 className="text-2xl font-bold text-center">Plans — PKR mein, JazzCash / Easypaisa se</h2>
        <p className="text-center text-slate-400 mt-2 text-sm">Filhal platform sab ke liye OPEN hai. Paid plans jald — ye un ki jhalak hai.</p>
        <div className="mt-6 grid md:grid-cols-3 gap-4">
          {[
            { name: "Free", price: "Rs 0", pts: ["Dashboard + market data", "Roz 3 stocks ke AI verdicts", "Results / Dividend calendar", "Community + Paper League"], hot: false },
            { name: "Pro", price: "Rs 499 / month", pts: ["Tamam 60+ models, baghair limit", "WhatsApp + app alerts", "Mera Portfolio Check — tafseel", "GLM AI analyst ki khulasa reports"], hot: true },
            { name: "Pro+", price: "Rs 999 / month", pts: ["Pro ki sab cheezein", "GLM ki tafseeli reports", "Watchlist par rozana brief", "Naye features sab se pehle"], hot: false },
          ].map((p) => (
            <div key={p.name} className={`rounded-xl border p-5 ${p.hot ? "border-[#00E676]/60 bg-emerald-500/5" : "border-slate-700/60 bg-slate-900/60"}`}>
              {p.hot && <div className="text-[11px] font-bold text-[#00E676] mb-1">SAB SE POPULAR</div>}
              <h3 className="font-bold text-lg">{p.name}</h3>
              <div className="mt-1 text-2xl font-bold">{p.price}</div>
              <ul className="mt-3 space-y-1.5 text-sm text-slate-300">
                {p.pts.map((x) => (
                  <li key={x}>• {x}</li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-slate-500">Saal bhar ke plan par 2 month muft.</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-3xl mx-auto px-5 pb-16">
        <h2 className="text-2xl font-bold text-center">Aam sawalat</h2>
        <div className="mt-6 space-y-2">
          {FAQS.map((f, i) => (
            <div key={f.q} className="rounded-xl border border-slate-700/60 bg-slate-900/60">
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full text-left px-4 py-3 font-medium">
                {f.q}
              </button>
              {openFaq === i && <p className="px-4 pb-4 text-sm text-slate-300">{f.a}</p>}
            </div>
          ))}
        </div>
        <div className="mt-10 text-center">
          <button onClick={go} className="px-6 py-3 rounded-xl bg-[#00E676] text-[#0A0E1A] font-semibold hover:opacity-90">
            Abhi Platform Kholein
          </button>
          <p className="mt-6 text-[11px] text-slate-500 max-w-xl mx-auto">
            Disclaimer: Latent.pk research aur education platform hai — ye financial advice nahi hai.
            Stock market mein nuqsan ka khatra hota hai; apna paisa lagane se pehle apni tehqeeq karein
            aur zaroorat paray to SECP-registered advisor se mashwara lein.
          </p>
        </div>
      </section>
    </div>
  );
}
