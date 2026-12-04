"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/latent/i18n";
import { InviteRewards } from "./InviteRewards";

/**
 * Task 152 — Plans (pricing) tab. Task 154d — all UI text via i18n
 * (price.* keys); plan names and prices stay literal.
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
  monthly: number; // Rs per month (0 for Free) — yearly totals derive from this
  periodKey: string; // i18n key
  taglineKey: string; // i18n key
  featureKeys: string[]; // i18n keys
  popular?: boolean;
};

const PLANS: PlanCard[] = [
  {
    key: "BASIC",
    name: "Free",
    price: "Rs 0",
    monthly: 0,
    periodKey: "price.free_period",
    taglineKey: "price.free_tagline",
    featureKeys: ["price.free_f1", "price.free_f2", "price.free_f3", "price.free_f4", "price.free_f5"],
  },
  {
    key: "STANDARD",
    name: "Pro",
    price: "Rs 499",
    monthly: 499,
    periodKey: "price.period_month",
    taglineKey: "price.pro_tagline",
    popular: true,
    featureKeys: ["price.pro_f1", "price.pro_f2", "price.pro_f3", "price.pro_f4", "price.pro_f5"],
  },
  {
    key: "PREMIUM",
    name: "Pro+",
    price: "Rs 999",
    monthly: 999,
    periodKey: "price.period_month",
    taglineKey: "price.plus_tagline",
    featureKeys: ["price.plus_f1", "price.plus_f2", "price.plus_f3", "price.plus_f4", "price.plus_f5"],
  },
];

export function PricingView() {
  const t = useI18n((s) => s.t);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [currentLabel, setCurrentLabel] = useState<string | null>(null);
  // Task 158b — Monthly/Yearly toggle. The yearly discount (free months)
  // is admin-configurable, so it is fetched from /api/pricing-config;
  // yearly price = monthly × (12 − freeMonths). Default 2 until loaded.
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  const [freeMonths, setFreeMonths] = useState(2);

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

  useEffect(() => {
    fetch("/api/pricing-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const m = j?.annualFreeMonths;
        if (typeof m === "number" && Number.isInteger(m) && m >= 0 && m <= 6) setFreeMonths(m);
      })
      .catch(() => {});
  }, []);

  const yearlyFor = (monthly: number) => monthly * (12 - freeMonths);
  const fmtRs = (n: number) => `Rs ${n.toLocaleString("en-US")}`;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">{t("price.title")}</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">{t("price.intro")}</p>
      </div>

      <div className="rounded-xl border border-[#00E676]/30 bg-[#00E676]/5 p-4 text-sm text-[#C6D2E3]">
        <span className="font-semibold text-[#00E676]">{t("price.open_banner_title")}</span>
        {t("price.open_banner_body")}
        {currentLabel && (
          <span className="block mt-1 text-[#94A3B8]">
            {t("price.current_plan_label")} <span className="text-[#F4F7FB] font-medium">{currentLabel}</span>
          </span>
        )}
      </div>

      <PlanSwitchCard currentKey={currentKey} />

      <div className="flex items-center gap-3">
        <div className="inline-flex rounded-full border border-white/10 bg-[#111726] p-1">
          <button
            onClick={() => setBilling("monthly")}
            className={`px-4 py-1.5 rounded-full text-sm font-medium ${
              billing === "monthly" ? "bg-[#00E676] text-[#0A0E1A]" : "text-[#C6D2E3] hover:bg-white/5"
            }`}
          >
            {t("price2.toggle_monthly")}
          </button>
          <button
            onClick={() => setBilling("yearly")}
            className={`px-4 py-1.5 rounded-full text-sm font-medium ${
              billing === "yearly" ? "bg-[#00E676] text-[#0A0E1A]" : "text-[#C6D2E3] hover:bg-white/5"
            }`}
          >
            {t("price2.toggle_yearly")}
            {freeMonths > 0 && (
              <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                billing === "yearly" ? "bg-[#0A0E1A]/15 text-[#0A0E1A]" : "bg-[#00E676]/15 text-[#00E676]"
              }`}>
                {freeMonths} {t("price2.months_free")}
              </span>
            )}
          </button>
        </div>
      </div>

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
                  {t("price.popular_badge")}
                </span>
              )}
              {isCurrent && (
                <span className="absolute -top-2.5 right-4 rounded-full border border-[#00E676]/40 bg-[#0A0E1A] px-2.5 py-0.5 text-[11px] font-semibold text-[#00E676]">
                  {t("price.current_badge")}
                </span>
              )}
              <div className="text-sm font-semibold text-[#94A3B8] uppercase tracking-wide">{p.name}</div>
              {billing === "yearly" && p.monthly > 0 ? (
                <>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-3xl font-bold text-[#F4F7FB]">{fmtRs(yearlyFor(p.monthly))}</span>
                    <span className="text-xs text-[#64748B]">{t("price2.period_year")}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-[#94A3B8]">
                      ≈ {fmtRs(p.monthly)} {t("price2.effective_note")}
                    </span>
                    {freeMonths > 0 && (
                      <span className="rounded-full bg-[#00E676]/15 px-2 py-0.5 text-[11px] font-semibold text-[#00E676]">
                        {freeMonths} {t("price2.months_free")} · {t("price2.save")} {fmtRs(p.monthly * freeMonths)}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-[#F4F7FB]">{p.price}</span>
                  <span className="text-xs text-[#64748B]">{t(p.periodKey)}</span>
                </div>
              )}
              <p className="mt-1.5 text-sm text-[#94A3B8] leading-snug">{t(p.taglineKey)}</p>
              <ul className="mt-4 space-y-2 flex-1">
                {p.featureKeys.map((f) => (
                  <li key={f} className="flex gap-2 text-sm text-[#C6D2E3] leading-snug">
                    <span className="text-[#00E676] mt-0.5">✓</span>
                    <span>{t(f)}</span>
                  </li>
                ))}
              </ul>
              <button
                disabled
                className="mt-5 w-full rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-[#94A3B8] cursor-not-allowed"
              >
                {t("price.open_access_btn")}
              </button>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-white/10 bg-[#111726] p-4 text-sm text-[#94A3B8]">
        <span className="text-[#F4F7FB] font-medium">{t("price.annual_label")}</span> {t("price.annual_before")}{" "}
        <span className="text-[#00E676] font-medium">{freeMonths} {t("price2.months_free")}</span>{" "}
        (Pro {fmtRs(yearlyFor(499))} / {t("price2.year_word")}, Pro+ {fmtRs(yearlyFor(999))} / {t("price2.year_word")}).{" "}
        {t("price2.payment_methods")}:{" "}
        <span className="text-[#F4F7FB]">{t("price.annual_payment")}</span> {t("price.annual_after")}
      </div>

      <p className="text-xs text-[#64748B] leading-relaxed">{t("price.disclaimer")}</p>

      <InviteRewards />
    </div>
  );
}

/**
 * Task 153 — operator switch: flip the (kiosk/open) identity between the
 * three plans and reload, so the tier's feature locks can be checked
 * immediately. Server-gated to open-access mode / admins.
 */
function PlanSwitchCard({ currentKey }: { currentKey: string | null }) {
  const t = useI18n((s) => s.t);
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
      setErr(t("price.switch_error"));
      setBusy(null);
    }
  };
  return (
    <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
      <div className="text-sm font-semibold text-[#F4F7FB]">{t("price.switch_title")}</div>
      <p className="text-xs text-[#94A3B8] mt-0.5">{t("price.switch_desc")}</p>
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
            {busy === o.key ? t("price.switch_busy") : o.label}
          </button>
        ))}
      </div>
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
      <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-[#94A3B8]">{t("price.admin_text")}</p>
        <a
          href="/admin"
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-sm font-medium text-[#F4F7FB]"
        >
          {t("price.admin_button")}
        </a>
      </div>
    </div>
  );
}
