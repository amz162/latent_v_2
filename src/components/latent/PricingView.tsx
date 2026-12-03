"use client";

import { useEffect, useState } from "react";

/**
 * Task 152 — Plans (pricing) tab.
 *
 * Display-only for now: the platform is in OPEN_ACCESS_MODE, tiers are
 * assigned (BASIC | STANDARD | PREMIUM in AccessPlan) but NOT enforced,
 * and JazzCash / Easypaisa checkout is not live yet — so there are no
 * fake buy buttons. The current plan comes from /api/me
 * (plan: { key, label, limits }); if it is absent (e.g. admin session)
 * the cards simply render without a "current plan" marker.
 */

type PlanCard = {
  key: string; // AccessPlan key this card represents
  name: string;
  price: string;
  period: string;
  tagline: string;
  features: string[];
  popular?: boolean;
};

const PLANS: PlanCard[] = [
  {
    key: "BASIC",
    name: "Free",
    price: "Rs 0",
    period: "hamesha muft",
    tagline: "Shuruaat ke liye — bazaar ko samajhna shuru karein.",
    features: [
      "Dashboard aur market ka khulasa",
      "15-minute delayed data",
      "Roz 3 stocks ke AI verdicts",
      "Community parhna + post karna",
      "Results aur dividend calendar",
    ],
  },
  {
    key: "STANDARD",
    name: "Pro",
    price: "Rs 499",
    period: "per month",
    tagline: "Baqaida investor ke liye — tamam models, tamam alerts.",
    popular: true,
    features: [
      "Tamam 60+ models ke verdicts, baghair limit",
      "WhatsApp + in-app alerts (price, result, dividend)",
      "Mera Portfolio Check — tafseel ke saath",
      "Paper trading league — premium inaam pool",
      "GLM AI analyst ki khulasa reports",
    ],
  },
  {
    key: "PREMIUM",
    name: "Pro+",
    price: "Rs 999",
    period: "per month",
    tagline: "San jeeda khiladi ke liye — sab kuch, sab se pehle.",
    features: [
      "Pro ki tamam cheezein",
      "GLM AI analyst ki tafseeli reports",
      "Apni watchlist par rozana brief",
      "Naye features sab se pehle",
      "Report downloads ki zyada limit",
    ],
  },
];

export function PricingView() {
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.plan?.key) {
          setCurrentKey(String(j.plan.key));
          setCurrentLabel(j.plan.label ? String(j.plan.label) : null);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">Plans</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Apni zaroorat ke hisaab se plan chunein. Qeematein Pakistani sarfeen ke lehaaz se rakhi gayi hain —
          Pro plan roz aik chai ki qeemat se bhi kam hai.
        </p>
      </div>

      <div className="rounded-xl border border-[#00E676]/30 bg-[#00E676]/5 p-4 text-sm text-[#C6D2E3]">
        <span className="font-semibold text-[#00E676]">Filhal platform sab ke liye OPEN hai</span> — koi feature band nahi,
        koi payment nahi li ja rahi. JazzCash / Easypaisa jald aa raha hai; jab subscriptions live hongi to yahin se
        plan badla ja sakay ga.
        {currentLabel && (
          <span className="block mt-1 text-[#94A3B8]">
            Aap ka mojooda plan: <span className="text-[#F4F7FB] font-medium">{currentLabel}</span>
          </span>
        )}
      </div>

      <PlanSwitchCard currentKey={currentKey} />

      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => {
          const isCurrent = currentKey === p.key;
          return (
            <div
              key={p.key}
              className={`relative rounded-xl border p-5 flex flex-col ${
                p.popular ? "border-[#00E676]/40 bg-[#111726]" : "border-white/10 bg-[#111726]"
              }`}
            >
              {p.popular && (
                <span className="absolute -top-2.5 left-4 rounded-full bg-[#00E676] px-2.5 py-0.5 text-[11px] font-bold text-[#0A0E1A]">
                  Sab se popular
                </span>
              )}
              {isCurrent && (
                <span className="absolute -top-2.5 right-4 rounded-full border border-[#00E676]/40 bg-[#0A0E1A] px-2.5 py-0.5 text-[11px] font-semibold text-[#00E676]">
                  Mojooda plan
                </span>
              )}
              <div className="text-sm font-semibold text-[#94A3B8] uppercase tracking-wide">{p.name}</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-bold text-[#F4F7FB]">{p.price}</span>
                <span className="text-xs text-[#64748B]">{p.period}</span>
              </div>
              <p className="mt-1.5 text-sm text-[#94A3B8] leading-snug">{p.tagline}</p>
              <ul className="mt-4 space-y-2 flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2 text-sm text-[#C6D2E3] leading-snug">
                    <span className="text-[#00E676] mt-0.5">✓</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <button
                disabled
                className="mt-5 w-full rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-[#94A3B8] cursor-not-allowed"
              >
                Filhal Open Access
              </button>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#111726] p-4 text-sm text-[#94A3B8]">
        <span className="text-[#F4F7FB] font-medium">Saal bhar wala plan:</span> saal bhar ki subscription par{" "}
        <span className="text-[#00E676] font-medium">2 month muft</span> milenge (Pro Rs 4,990 / saal, Pro+ Rs 9,990 / saal).
        Payment ke tareeqay: <span className="text-[#F4F7FB]">JazzCash / Easypaisa jald aa raha hai</span> — card ki zaroorat nahi hogi.
      </div>

      <p className="text-xs text-[#64748B] leading-relaxed">
        Note: Latent.pk research aur taleem ka platform hai — ye koi tip service nahi. Koi plan bhi munafay ki guarantee
        nahi deta; har model ka verified record platform par khula dikhaya jata hai taake aap saboot dekh kar faisla karein.
      </p>
    </div>
  );
}

/**
 * Task 153 — operator switch: flip the (kiosk/open) identity between the
 * three plans and reload, so the tier's feature locks can be checked
 * immediately. Server-gated to open-access mode / admins.
 */
function PlanSwitchCard({ currentKey }: { currentKey: string | null }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const options = [
    { key: "BASIC", label: "Free" },
    { key: "STANDARD", label: "Pro" },
    { key: "PREMIUM", label: "Pro+" },
  ];
  const flip = async (planKey: string) => {
    setBusy(planKey);
    setErr(null);
    try {
      const r = await fetch("/api/plan-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planKey }),
      });
      if (!r.ok) throw new Error(String(r.status));
      window.location.reload();
    } catch {
      setErr("Switch nahi ho saka — dobara koshish karein.");
      setBusy(null);
    }
  };
  return (
    <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
      <div className="text-sm font-semibold text-[#F4F7FB]">Plan Switch — test karein</div>
      <p className="text-xs text-[#94A3B8] mt-0.5">
        Jo plan chunein ge, platform ke features usi hisaab se khulenge/band honge. Ye switch sirf
        testing ke liye hai (open-access mode).
      </p>
      <div className="mt-3 flex gap-2 flex-wrap">
        {options.map((o) => (
          <button
            key={o.key}
            onClick={() => flip(o.key)}
            disabled={busy !== null}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              currentKey === o.key
                ? "bg-[#00E676] text-[#0A0E1A]"
                : "border border-white/15 text-[#C6D2E3] hover:bg-white/5"
            } disabled:opacity-50`}
          >
            {busy === o.key ? "Ho raha hai…" : o.label}
          </button>
        ))}
      </div>
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
      <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-[#94A3B8]">
          Admin panel: users, plans, permissions, tabs, models, monitoring aur audit — sab options wahan hain.
          Open mode mein baghair login khul jata hai.
        </p>
        <a
          href="/admin"
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-medium text-[#F4F7FB]"
        >
          Admin Panel Kholein →
        </a>
      </div>
    </div>
  );
}
