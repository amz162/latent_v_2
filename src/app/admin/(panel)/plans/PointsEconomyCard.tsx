"use client";

// Task 163 — admin control for the points economy, shown on the Plans &
// Limits page. Every earn amount / redeem price is a live-editable
// PlatformSetting (see /api/admin/points); labels come from the
// apoints.* i18n keys so the card follows the selected language like
// the rest of the app.

import { useState } from "react";
import { useAdminGet, adminPost } from "@/components/latent/admin/AdminShell";
import { useI18n } from "@/lib/latent/i18n";

interface PointsAdminData {
  config: {
    earn: Record<string, number>;
    checkinCycle: number[];
    redeem: Record<string, number>;
    proDayMonthlyCap: number;
  };
  recent: Array<{
    id: string; actorId: string; delta: number; kind: string;
    ref: string | null; note: string | null; createdAt: string;
  }>;
}

function NumberRow({
  label, value, busy, onSave,
}: {
  label: string; value: number; busy: boolean;
  onSave: (v: number) => void;
}) {
  const t = useI18n((s) => s.t);
  const [raw, setRaw] = useState<string | null>(null);
  const shown = raw ?? String(value);
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const n = parseInt(shown, 10);
        if (Number.isInteger(n) && n >= 0) onSave(n);
      }}
    >
      <label className="flex-1 text-[11px] text-[#94A3B8] font-mono truncate" title={label}>{label}</label>
      <input
        type="number" min={0} step={1} value={shown}
        onChange={(e) => setRaw(e.target.value)}
        className="w-24 rounded border border-white/10 bg-[#0A0E1A] px-2 py-1.5 text-xs font-mono"
      />
      <button disabled={busy} className="rounded bg-[#00E676] px-3 py-1.5 text-xs font-semibold text-[#0A0E1A] disabled:opacity-40">
        {t("apoints.save")}
      </button>
    </form>
  );
}

export function PointsEconomyCard() {
  const t = useI18n((s) => s.t);
  const { data, error, loading, reload } = useAdminGet<PointsAdminData>("/api/admin/points");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cycleRaw, setCycleRaw] = useState<string | null>(null);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    const r = await adminPost("/api/admin/points", body);
    setBusy(false);
    setMsg({
      ok: r.ok,
      text: r.ok ? t("apoints.saved") : `${t("apoints.failed")}: ${(r.data.error as string) ?? r.status}`,
    });
    if (r.ok) reload();
    return r.ok;
  };

  if (loading) return null;
  if (error || !data) return null;
  const cfg = data.config;

  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#111726] p-4 mb-4">
      <div className="font-semibold text-sm mb-1">{t("apoints.title")}</div>
      <p className="text-[11px] text-[#64748B] mb-3">{t("apoints.subtitle")}</p>
      {msg && (
        <div className={`mb-3 rounded-lg border px-3 py-2 text-xs ${msg.ok ? "border-[#00E676]/30 bg-[#00E676]/10 text-[#00E676]" : "border-[#FF5C5C]/30 bg-[#FF5C5C]/10 text-[#FF5C5C]"}`}>
          {msg.text}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-x-8 gap-y-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">{t("apoints.earn_title")}</div>
          <div className="space-y-1.5">
            {Object.entries(cfg.earn).map(([kind, value]) => (
              <NumberRow
                key={kind} label={`earn.${kind}`} value={value} busy={busy}
                onSave={(v) => post({ action: "set_earn", kind, value: v })}
              />
            ))}
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                post({ action: "set_checkin_cycle", value: cycleRaw ?? cfg.checkinCycle.join(",") });
              }}
            >
              <label className="flex-1 text-[11px] text-[#94A3B8]">{t("apoints.checkin_cycle")}</label>
              <input
                type="text" value={cycleRaw ?? cfg.checkinCycle.join(",")}
                onChange={(e) => setCycleRaw(e.target.value)}
                className="w-24 rounded border border-white/10 bg-[#0A0E1A] px-2 py-1.5 text-xs font-mono"
              />
              <button disabled={busy} className="rounded bg-[#00E676] px-3 py-1.5 text-xs font-semibold text-[#0A0E1A] disabled:opacity-40">
                {t("apoints.save")}
              </button>
            </form>
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">{t("apoints.redeem_title")}</div>
          <div className="space-y-1.5">
            {Object.entries(cfg.redeem).map(([offer, value]) => (
              <NumberRow
                key={offer} label={`redeem.${offer}`} value={value} busy={busy}
                onSave={(v) => post({ action: "set_redeem", offerKey: offer, value: v })}
              />
            ))}
            <NumberRow
              label={t("apoints.pro_day_cap")} value={cfg.proDayMonthlyCap} busy={busy}
              onSave={(v) => post({ action: "set_redeem", offerKey: "pro_day_monthly_cap", value: v })}
            />
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">{t("apoints.adjust_title")}</div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const delta = parseInt(String(f.get("delta") ?? ""), 10);
            const actorId = String(f.get("actorId") ?? "").trim();
            if (!actorId || !Number.isInteger(delta) || delta === 0) return;
            post({ action: "adjust", actorId, delta, note: String(f.get("note") ?? "") || undefined });
            e.currentTarget.reset();
          }}
        >
          <div className="flex-1 min-w-[220px]">
            <label className="block text-[10px] text-[#64748B]">{t("apoints.actor")}</label>
            <input name="actorId" required placeholder="profile:… / local:…"
              className="w-full rounded border border-white/10 bg-[#0A0E1A] px-2 py-1.5 text-xs font-mono" />
          </div>
          <div className="w-32">
            <label className="block text-[10px] text-[#64748B]">{t("apoints.delta")}</label>
            <input name="delta" type="number" step={1} required placeholder="+100 / -50"
              className="w-full rounded border border-white/10 bg-[#0A0E1A] px-2 py-1.5 text-xs font-mono" />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-[10px] text-[#64748B]">{t("apoints.note")}</label>
            <input name="note" className="w-full rounded border border-white/10 bg-[#0A0E1A] px-2 py-1.5 text-xs" />
          </div>
          <button disabled={busy} className="rounded bg-[#FFC107] px-4 py-1.5 text-xs font-semibold text-[#231a00] disabled:opacity-40">
            {t("apoints.adjust_btn")}
          </button>
        </form>
      </div>

      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">{t("apoints.recent")}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wide text-[#64748B] border-b border-white/10">
                <th className="py-1.5 pr-2 font-medium">{t("apoints.col_actor")}</th>
                <th className="py-1.5 pr-2 font-medium">{t("apoints.col_kind")}</th>
                <th className="py-1.5 pr-2 font-medium text-right">{t("apoints.col_delta")}</th>
                <th className="py-1.5 font-medium">{t("apoints.col_when")}</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((r) => (
                <tr key={r.id} className="border-b border-white/5">
                  <td className="py-1.5 pr-2 font-mono text-[#94A3B8] max-w-[220px] truncate" title={r.actorId}>{r.actorId}</td>
                  <td className="py-1.5 pr-2 text-[#C6D2E3]">{r.kind}{r.note ? ` — ${r.note}` : ""}</td>
                  <td className={`py-1.5 pr-2 text-right font-mono font-semibold ${r.delta >= 0 ? "text-[#00E676]" : "text-[#FF5C5C]"}`}>
                    {r.delta >= 0 ? "+" : ""}{r.delta}
                  </td>
                  <td className="py-1.5 text-[#64748B]">{new Date(r.createdAt).toLocaleString("en-PK")}</td>
                </tr>
              ))}
              {data.recent.length === 0 && (
                <tr><td colSpan={4} className="py-2 text-[#64748B]">—</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
