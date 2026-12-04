"use client";

// AppBottomNav — mobile bottom navigation (Task 161).
//
// Below lg the desktop sidebar becomes an off-canvas sheet; this fixed
// bottom bar is the primary navigation on phones/tablets so the app
// feels like a mobile app instead of a shrunk desktop site. It carries
// the four most important destinations (Dashboard, AI Verdicts,
// Signals, Portfolio) plus a "View all" button that opens a bottom
// sheet with the FULL nav list — same NAV_ITEMS, labels, icons and
// plan-lock treatment as the desktop sidebar (Task 158: locked tabs
// still navigate; the shell renders the lock screen). Everything routes
// through the existing setView store — no new routing.

import { useState } from "react";
import { LayoutGrid, X } from "lucide-react";
import { useLatentStore, type LatentView } from "@/lib/latent/store";
import { useI18n } from "@/lib/latent/i18n";
import { VIEW_PERMISSION } from "@/lib/latent/view-acl";
import { NAV_ITEMS, LockGlyph } from "./AppSidebar";

const PRIMARY_VIEWS: LatentView[] = ["dashboard", "stock_verdicts", "signals_v2", "portfolio"];

export function AppBottomNav() {
  const view = useLatentStore((s) => s.view);
  const setView = useLatentStore((s) => s.setView);
  const auth = useLatentStore((s) => s.auth);
  const t = useI18n((s) => s.t);
  const [moreOpen, setMoreOpen] = useState(false);

  // Same lock semantics as AppNav/AppSidebar: locks are only marked once
  // /api/me has answered; admins never see locks.
  const lockedFor = (itemView: LatentView) => {
    if (!auth.loaded) return false;
    const key = VIEW_PERMISSION[itemView];
    return !!key && !auth.isAdmin && !auth.permissions.includes(key);
  };

  const isActive = (itemView: LatentView) =>
    view === itemView ||
    (view === "signal_detail" && itemView === "signals_v2") ||
    (view === "execute" && itemView === "signals_v2");

  const primaries = PRIMARY_VIEWS.map((v) => NAV_ITEMS.find((i) => i.view === v)).filter(
    (i): i is (typeof NAV_ITEMS)[number] => !!i
  );
  const moreActive = !PRIMARY_VIEWS.includes(view as LatentView);

  const go = (v: LatentView) => {
    setView(v);
    setMoreOpen(false);
  };

  const signOut = async () => {
    try {
      await fetch("/api/user/logout", { method: "POST" });
    } catch {
      // cookie clearing happens server-side; proceed either way
    }
    window.location.href = "/";
  };

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 lg:hidden border-t border-white/[0.06] bg-[#0A0E1A]/95 backdrop-blur-md"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary"
      >
        <div className="flex items-stretch">
          {primaries.map((item) => {
            const Icon = item.icon;
            const locked = lockedFor(item.view);
            const active = isActive(item.view);
            return (
              <button
                key={item.view}
                onClick={() => go(item.view)}
                className={`flex flex-1 flex-col items-center justify-center gap-1 min-h-[56px] px-1 py-1.5 ${
                  active ? "text-[#00E676]" : "text-[#94A3B8]"
                }${locked ? " opacity-60" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="flex items-center gap-1 text-[10px] leading-tight text-center">
                  {t(item.key)}
                  {locked && <LockGlyph className="h-2.5 w-2.5 shrink-0" />}
                </span>
              </button>
            );
          })}
          <button
            onClick={() => setMoreOpen(true)}
            className={`flex flex-1 flex-col items-center justify-center gap-1 min-h-[56px] px-1 py-1.5 ${
              moreOpen || moreActive ? "text-[#00E676]" : "text-[#94A3B8]"
            }`}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
          >
            <LayoutGrid className="h-5 w-5 shrink-0" />
            <span className="text-[10px] leading-tight text-center">{t("common.view_all")}</span>
          </button>
        </div>
      </nav>

      {/* Full nav sheet — every tab, with the sidebar footer's plan chip,
          profile link and sign-out kept reachable. */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setMoreOpen(false)}
            aria-hidden
          />
          <div
            className="absolute inset-x-0 bottom-0 max-h-[78vh] flex flex-col rounded-t-2xl border-t border-white/10 bg-[#0D1220]"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            <div className="flex items-center justify-between px-4 pt-3 pb-2">
              <span className="text-sm font-semibold text-[#F4F7FB]">{t("common.view_all")}</span>
              <button
                onClick={() => setMoreOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/[0.04] hover:text-[#F4F7FB]"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="overflow-y-auto px-2 pb-2">
              {auth.loaded &&
                NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const locked = lockedFor(item.view);
                  const active = isActive(item.view);
                  return (
                    <button
                      key={item.view}
                      onClick={() => go(item.view)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 min-h-[44px] py-2 text-left text-sm ${
                        active
                          ? "bg-[#00E676]/10 text-[#00E676]"
                          : "text-[#C6D2E3] hover:bg-white/[0.04]"
                      }${locked ? " opacity-60" : ""}`}
                    >
                      <Icon className="h-4.5 w-4.5 shrink-0" />
                      <span className="flex-1">{t(item.key)}</span>
                      {locked && <LockGlyph className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
            </div>
            {auth.loaded && auth.authenticated && !auth.isAdmin && (
              <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3">
                <span className="text-[10px] font-mono text-[#00E676] border border-[#00E676]/30 rounded px-1.5 py-0.5">
                  {auth.planLabel ?? auth.planKey ?? "user"}
                </span>
                <a href="/beta/onboarding" className="text-xs text-[#94A3B8]">
                  Profile
                </a>
                <button onClick={signOut} className="text-xs text-[#94A3B8]">
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
