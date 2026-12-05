"use client";

import { useCallback, useEffect, useState } from "react";
import { actorHeaders } from "@/lib/latent/actor-client";
import { useI18n } from "@/lib/latent/i18n";
import { StockSearch } from "./StockSearch";
import { Loader3D } from "@/components/latent/Loader3D";

/**
 * Task 152 — Alerts tab.
 *
 * Price alerts (stock oopar/neeche kisi qeemat par jaye), announcement
 * alerts (kisi stock ki PSX announcement aye) aur in-app notifications.
 * Sab kuch /api/alerts se, actor header ke saath (open-access mode mein
 * har visitor ka apna local actor). WhatsApp alerts abhi nahi — jab
 * alert trigger hoga to notification yahin app mein milegi.
 */

type PriceAlert = {
  id: string;
  symbol: string;
  direction: "ABOVE" | "BELOW" | string;
  targetPrice: number;
  status: string;
  createdAt: string;
  triggeredAt: string | null;
};
type AnnouncementAlert = { id: string; symbol: string; createdAt: string };
type AppNotification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  symbol: string | null;
  isRead: boolean;
  createdAt: string;
};
type AlertsData = {
  priceAlerts: PriceAlert[];
  announcementAlerts: AnnouncementAlert[];
  notifications: AppNotification[];
  unreadCount: number;
};

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

export function AlertsView() {
  const t = useI18n((s) => s.t);
  const [data, setData] = useState<AlertsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // price alert form
  const [priceSymbol, setPriceSymbol] = useState("");
  const [direction, setDirection] = useState<"ABOVE" | "BELOW">("ABOVE");
  const [targetPrice, setTargetPrice] = useState("");
  // announcement alert form
  const [annSymbol, setAnnSymbol] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/alerts", { headers: { ...actorHeaders() } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j);
      setError(null);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const post = useCallback(
    async (body: Record<string, unknown>, okMsg: string) => {
      setBusy(true);
      setMsg(null);
      try {
        const r = await fetch("/api/alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...actorHeaders() },
          body: JSON.stringify(body),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setData(j);
        setMsg(okMsg);
      } catch (e: any) {
        setError(String(e?.message ?? e));
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const createPriceAlert = () => {
    const tp = Number(targetPrice);
    if (!priceSymbol) return setError(t("alerts.err_pick_stock"));
    if (!Number.isFinite(tp) || tp <= 0) return setError(t("alerts.err_target_price"));
    setError(null);
    post({ kind: "price", symbol: priceSymbol, direction, targetPrice: tp }, `${priceSymbol}${t("alerts.price_alert_set_suffix")}`);
  };

  const active = data?.priceAlerts.filter((a) => a.status === "ACTIVE") ?? [];
  const history = data?.priceAlerts.filter((a) => a.status !== "ACTIVE") ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[#F4F7FB]">{t("alerts.title")}</h2>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          {t("alerts.subtitle")}
        </p>
      </div>

      <div className="rounded-xl border border-white/10 bg-[#111726] p-4 text-sm text-[#94A3B8]">
        {t("alerts.whatsapp_soon")} <span className="text-[#F4F7FB]">{t("alerts.whatsapp_here")}</span>{t("alerts.whatsapp_below")}
      </div>

      {error && <div className="rounded-xl border border-[#FF5252]/30 bg-[#FF5252]/10 text-[#FF5252] text-sm p-4">{error}</div>}
      {msg && <div className="rounded-xl border border-[#00E676]/30 bg-[#00E676]/10 text-[#00E676] text-sm p-4">{msg}</div>}
      {loading && <Loader3D label={t("alerts.loading")} />}

      {data && (
        <>
          {/* Notifications */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-sm font-semibold text-[#F4F7FB]">{t("alerts.notifications")}</span>
              {data.unreadCount > 0 && (
                <span className="rounded-full bg-[#00E676] px-2 py-0.5 text-[11px] font-bold text-[#0A0E1A]">
                  {data.unreadCount} {t("alerts.new_count")}
                </span>
              )}
              {data.notifications.length > 0 && (
                <button
                  onClick={() => post({ kind: "read" }, t("alerts.marked_read"))}
                  disabled={busy}
                  className="ms-auto rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F4F7FB] disabled:opacity-50"
                >
                  {t("alerts.mark_all_read")}
                </button>
              )}
            </div>
            {data.notifications.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">{t("alerts.no_notifications")}</p>
            ) : (
              <ul className="space-y-2">
                {data.notifications.map((n) => (
                  <li
                    key={n.id}
                    className={`rounded-lg border px-3 py-2.5 ${
                      n.isRead ? "border-white/[0.06] bg-white/[0.02]" : "border-[#00E676]/30 bg-[#00E676]/5"
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className={`text-sm font-medium ${n.isRead ? "text-[#C6D2E3]" : "text-[#F4F7FB]"}`}>{n.title}</span>
                      {n.symbol && <span className="font-mono text-xs text-[#00E676]">{n.symbol}</span>}
                      <span className="ms-auto text-[11px] text-[#64748B]">{fmtDate(n.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 text-sm text-[#94A3B8] leading-snug">{n.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Create alerts */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB] mb-1">{t("alerts.price_alert_title")}</div>
              <p className="text-xs text-[#94A3B8] mb-3">{t("alerts.price_alert_desc")}</p>
              <StockSearch
                value={priceSymbol}
                onChange={(s) => { if (s) setPriceSymbol(s); }}
                placeholder={t("alerts.pick_stock")}
                className="w-full"
              />
              <div className="mt-3 flex items-center gap-2">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setDirection("ABOVE")}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border ${direction === "ABOVE" ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
                  >
                    {t("alerts.above_btn")}
                  </button>
                  <button
                    onClick={() => setDirection("BELOW")}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border ${direction === "BELOW" ? "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30" : "bg-white/5 text-[#94A3B8] border-white/10"}`}
                  >
                    {t("alerts.below_btn")}
                  </button>
                </div>
                <div className="relative flex-1">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-[#64748B]">Rs</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={targetPrice}
                    onChange={(e) => setTargetPrice(e.target.value)}
                    placeholder={t("alerts.target_price_ph")}
                    className="w-full rounded-md border border-white/[0.12] bg-[#0A0E1A] py-2 pl-8 pr-2 text-sm text-[#F4F7FB] placeholder:text-[#64748B]"
                  />
                </div>
              </div>
              <button
                onClick={createPriceAlert}
                disabled={busy}
                className="mt-3 w-full rounded-lg bg-[#00E676] px-4 py-2.5 text-sm font-semibold text-[#0A0E1A] hover:opacity-90 disabled:opacity-50"
              >
                {t("alerts.create_alert")}
              </button>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
              <div className="text-sm font-semibold text-[#F4F7FB] mb-1">{t("alerts.ann_alert_title")}</div>
              <p className="text-xs text-[#94A3B8] mb-3">{t("alerts.ann_alert_desc")}</p>
              <StockSearch
                value={annSymbol}
                onChange={(s) => { if (s) setAnnSymbol(s); }}
                placeholder={t("alerts.pick_stock")}
                className="w-full"
              />
              <button
                onClick={() => {
                  if (!annSymbol) return setError(t("alerts.err_pick_stock"));
                  setError(null);
                  post({ kind: "announcement", symbol: annSymbol }, `${annSymbol}${t("alerts.ann_alert_set_suffix")}`);
                }}
                disabled={busy}
                className="mt-3 w-full rounded-lg border border-[#00E676]/40 bg-[#00E676]/10 px-4 py-2.5 text-sm font-semibold text-[#00E676] hover:bg-[#00E676]/15 disabled:opacity-50"
              >
                {t("alerts.create_ann_alert")}
              </button>
              {data.announcementAlerts.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs text-[#94A3B8] mb-2">{t("alerts.your_ann_alerts")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {data.announcementAlerts.map((a) => (
                      <span key={a.id} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 font-mono text-xs text-[#F4F7FB]">
                        {a.symbol}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* My price alerts */}
          <div className="rounded-xl border border-white/10 bg-[#111726] p-4">
            <div className="text-sm font-semibold text-[#F4F7FB] mb-3">{t("alerts.my_price_alerts")}</div>
            {active.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">{t("alerts.no_active_alerts")}</p>
            ) : (
              <ul className="space-y-2">
                {active.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-2.5">
                    <span className="font-mono text-sm font-semibold text-[#F4F7FB]">{a.symbol}</span>
                    <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${a.direction === "ABOVE" ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/30" : "bg-[#FF5252]/15 text-[#FF5252] border-[#FF5252]/30"}`}>
                      {a.direction === "ABOVE" ? t("alerts.dir_above") : t("alerts.dir_below")} · Rs {fmt(a.targetPrice)}
                    </span>
                    <span className="text-[11px] text-[#64748B]">{fmtDate(a.createdAt)}{t("alerts.set_suffix")}</span>
                    <button
                      onClick={() => post({ kind: "cancel", id: a.id }, `${a.symbol}${t("alerts.alert_cancelled_suffix")}`)}
                      disabled={busy}
                      className="ms-auto rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#FF5252] disabled:opacity-50"
                    >
                      {t("alerts.cancel")}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {history.length > 0 && (
              <div className="mt-4">
                <div className="text-xs text-[#94A3B8] mb-2">{t("alerts.history_title")}</div>
                <ul className="space-y-1.5">
                  {history.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm text-[#94A3B8]">
                      <span className="font-mono text-[#C6D2E3]">{a.symbol}</span>
                      <span>{a.direction === "ABOVE" ? t("alerts.dir_above_lower") : t("alerts.dir_below_lower")} Rs {fmt(a.targetPrice)}</span>
                      <span className={a.status === "TRIGGERED" ? "text-[#00E676]" : "text-[#64748B]"}>
                        {a.status === "TRIGGERED" ? `· ${t("alerts.triggered_on")} ${fmtDate(a.triggeredAt)}` : t("alerts.history_cancelled")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
