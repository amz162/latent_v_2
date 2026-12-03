"use client";

import { useEffect } from "react";
import { useLatentStore } from "@/lib/latent/store";
import { permissionForView } from "@/lib/latent/view-acl";
import { AppFrame } from "./AppFrame";
import { Dashboard } from "./Dashboard";
import dynamic from "next/dynamic";

// Task 145 — every non-default view is lazy-loaded. Before this, AppShell
// statically imported all 22 views, so the landing/dashboard bundle
// carried the ENTIRE app (Calculators, AiModelSignals, chart stacks, …)
// and first load on a phone paid for tabs the user may never open. Now
// each view's JS downloads only when that view is first opened.
function ViewLoading() {
  return (
    <div className="min-h-[50vh] flex items-center justify-center text-sm text-[#94A3B8]">
      Loading…
    </div>
  );
}
// Task 149 — chunk-load resilience. Through the flaky test tunnel a
// view's JS chunk can fail mid-download; an unretried dynamic import
// then throws and Next shows its generic "Application error" screen.
// Two defences: (1) every lazy import retries up to 3 times, (2) after
// the first screen settles, ALL view chunks are prefetched quietly in
// the background, so tab switches are served from the browser cache
// and never touch the network at click time.
function retryImport<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  return fn().catch((e) =>
    tries > 1
      ? new Promise<void>((res) => setTimeout(res, 900)).then(() => retryImport(fn, tries - 1))
      : Promise.reject(e)
  );
}

const reg = <T,>(loader: () => Promise<T>) => { VIEW_LOADERS.push(loader as () => Promise<unknown>); return loader; };

const lazyView = <T extends Record<string, React.ComponentType<any>>>(
  loader: () => Promise<T>,
  name: keyof T
) =>
  dynamic(() => retryImport(loader).then((m) => m[name] as React.ComponentType<any>), {
    ssr: false,
    loading: ViewLoading,
  });

const VIEW_LOADERS: (() => Promise<unknown>)[] = [];

const HomeV2 = lazyView(() => import("./HomeV2"), "HomeV2");
const Onboarding = lazyView(reg(() => import("./Onboarding")), "Onboarding");
const FundamentalNews = lazyView(reg(() => import("./FundamentalNews")), "FundamentalNews");
const TechnicalAnalysis = lazyView(reg(() => import("./TechnicalAnalysis")), "TechnicalAnalysis");
const SignalSection = lazyView(reg(() => import("./SignalSection")), "SignalSection");
const PortfolioTab = lazyView(reg(() => import("./PortfolioTab")), "PortfolioTab");
const InvestmentStrategy = lazyView(reg(() => import("./InvestmentStrategy")), "InvestmentStrategy");
const Dividends = lazyView(reg(() => import("./Dividends")), "Dividends");
const Tracker = lazyView(reg(() => import("./Tracker")), "Tracker");
const SignalDetail = lazyView(reg(() => import("./SignalDetail")), "SignalDetail");
const ExecuteFlow = lazyView(reg(() => import("./ExecuteFlow")), "ExecuteFlow");
const AiModelSignals = lazyView(reg(() => import("./AiModelSignals")), "AiModelSignals");
const Calculators = lazyView(reg(() => import("./Calculators")), "Calculators");
const PatternFinder = lazyView(reg(() => import("./PatternFinder")), "PatternFinder");
const PricePatternFinder = lazyView(reg(() => import("./PricePatternFinder")), "PricePatternFinder");
const PaperTradeMonitor = lazyView(reg(() => import("./PaperTradeMonitor")), "PaperTradeMonitor");
const StockVerdictsView = lazyView(reg(() => import("./StockVerdictsView")), "StockVerdictsView");
const CommunityView = lazyView(reg(() => import("./CommunityView")), "CommunityView"); // Task 152
const LeagueView = lazyView(reg(() => import("./LeagueView")), "LeagueView");
const MyPortfolioView = lazyView(reg(() => import("./MyPortfolioView")), "MyPortfolioView");
const CalendarView = lazyView(reg(() => import("./CalendarView")), "CalendarView");
const AlertsView = lazyView(reg(() => import("./AlertsView")), "AlertsView");
const LearnView = lazyView(reg(() => import("./LearnView")), "LearnView");
const PricingView = lazyView(reg(() => import("./PricingView")), "PricingView");
const AiStockAnalysisView = lazyView(reg(() => import("./AiStockAnalysisView")), "AiStockAnalysisView");
const LlmSignalsView = lazyView(reg(() => import("./LlmSignalsView")), "LlmSignalsView");
const ModelPerformanceReportView = lazyView(reg(() => import("./ModelPerformanceReportView")), "ModelPerformanceReportView");
const ModelMView = lazyView(reg(() => import("./ModelMView")), "ModelMView"); // Task 129
const VolatilityAnalyticsView = lazyView(reg(() => import("./VolatilityAnalyticsView")), "VolatilityAnalyticsView");
import { useI18n } from "@/lib/latent/i18n";

// Task 121: the view switch is presentation-only. On mount (and every 5
// minutes) the shell re-derives the server-resolved auth context from
// /api/me; a view whose backing permission is not in the effective set
// renders an access notice INSTEAD of the feature. The same permissions are
// enforced by every backing API, so editing this client code or localStorage
// cannot expose restricted data.

function AccessNotice({ view, authenticated }: { view: string; authenticated: boolean }) {
  const t = useI18n((s) => s.t);
  const setView = useLatentStore((s) => s.setView);
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl border border-white/10 bg-[#111726] p-6 text-center">
        <div className="text-3xl mb-3" aria-hidden>🔒</div>
        <h2 className="text-lg font-semibold text-[#F4F7FB] mb-2">
          {authenticated ? "Feature not available on your plan" : "Section unavailable"}
        </h2>
        <p className="text-sm text-[#94A3B8] mb-5">
          {authenticated
            ? "Your account does not have permission for this section. Ask your administrator to enable it."
            : "Open-access mode is active — return to the dashboard to continue using the platform."}
        </p>
        <div className="flex items-center justify-center gap-3">
          {/* Open-access mode: no sign-in option is offered (user directive).
              Every fallback routes back into the open platform. */}
          <button
            onClick={() => setView("dashboard")}
            className="px-4 py-2 rounded-lg bg-[#00E676] text-[#0A0E1A] text-sm font-medium hover:opacity-90"
          >
            {t("nav.dashboard")}
          </button>
        </div>
        <p className="mt-4 text-[10px] font-mono text-[#64748B]">view: {view}</p>
      </div>
    </div>
  );
}

export function AppShell({ initialView }: { initialView?: string }) {
  const view = useLatentStore((s) => s.view);
  const setView = useLatentStore((s) => s.setView);
  const auth = useLatentStore((s) => s.auth);
  const setAuth = useLatentStore((s) => s.setAuth);

  // Task 149 — after the first screen settles, quietly prefetch every
  // view's JS chunk (staggered, failures ignored — the lazy loader
  // retries on demand anyway). Tab switches then render from cache
  // instead of waiting on the network, and a flaky connection can no
  // longer crash a tab switch with a failed chunk download.
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    VIEW_LOADERS.forEach((loader, i) => {
      timers.push(setTimeout(() => { retryImport(loader).catch(() => {}); }, 2500 + i * 500));
    });
    return () => timers.forEach(clearTimeout);
  }, []);

  // Resolve the server-side auth context; re-check periodically so admin
  // permission revocations take effect without a re-login.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        const d = await res.json();
        if (alive) {
          setAuth({
            loaded: true,
            authenticated: !!d.authenticated,
            isAdmin: !!d.isAdmin,
            status: d.status ?? null,
            planKey: d.plan?.key ?? null,
            planLabel: d.plan?.label ?? null,
            permissions: Array.isArray(d.permissions) ? d.permissions : [],
            usage: d.usage ?? null,
          });
        }
      } catch {
        if (alive) setAuth({ loaded: true });
      }
    };
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [setAuth]);

  useEffect(() => {
    if (initialView) setView(initialView as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const perm = permissionForView(view);
  const allow =
    !auth.loaded ||
    auth.isAdmin ||
    perm === null ||
    (auth.authenticated && auth.status === "ACTIVE" && auth.permissions.includes(perm));

  const content = (() => {
    switch (view) {
      case "landing":
        return <HomeV2 />;
      case "onboarding":
        return <Onboarding />;
      case "dashboard":
        return <Dashboard />;
      case "fundamental_news":
        return <FundamentalNews />;
      case "technical_analysis":
        return <TechnicalAnalysis />;
      case "signals_v2":
        return <SignalSection />;
      case "portfolio":
        return <PortfolioTab />;
      case "strategy":
        return <InvestmentStrategy />;
      case "dividends":
        return <Dividends />;
      case "tracker":
        return <Tracker />;
      case "signal_detail":
        return <SignalDetail />;
      case "execute":
        return <ExecuteFlow />;
      case "ai_model_signals":
        return <AiModelSignals />;
      case "paper_monitor":
        return <PaperTradeMonitor />;
      case "stock_verdicts":
        return <StockVerdictsView />;
      case "community":
        return <CommunityView />;
      case "league":
        return <LeagueView />;
      case "my_portfolio":
        return <MyPortfolioView />;
      case "calendar":
        return <CalendarView />;
      case "alerts":
        return <AlertsView />;
      case "learn":
        return <LearnView />;
      case "pricing":
        return <PricingView />;
      case "volatility_analytics":
        return <VolatilityAnalyticsView />;
      case "ai_analysis":
        return <AiStockAnalysisView />;
      case "llm_signals":
        return <LlmSignalsView />;
      case "model_report":
        return <ModelPerformanceReportView />;
      case "model_m":
        return <ModelMView />; // Task 129
      case "calculators":
        return <Calculators />;
      case "pattern_finder":
        return <PricePatternFinder />;
      case "pattern_finder_financial":
        return <PatternFinder />;
      default:
        return <HomeV2 />;
    }
  })();

  return (
    <AppFrame>
      {allow ? content : <AccessNotice view={view} authenticated={auth.authenticated} />}
    </AppFrame>
  );
}
