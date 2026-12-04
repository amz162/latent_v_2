import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { LanguageDirSync } from "@/components/latent/LanguageDirSync";

// Task 161 — explicit viewport: without it phones can fall back to a
// ~980px desktop layout viewport and render the app shrunk.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "Latent.pk — AI-Driven Investment Intelligence for PSX",
  description: "Turning 'what stock should I buy' into 'here's the plan to reach your goal.' AI-driven, goal-based investment intelligence for the Pakistan Stock Exchange.",
  keywords: ["Latent.pk", "PSX", "Pakistan Stock Exchange", "investment", "AI signals", "robo-advisor"],
  authors: [{ name: "Latent.pk" }],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Fonts (Task 140): Inter (EN/Roman Urdu) + JetBrains Mono (numbers)
            + Noto Nastaliq Urdu (Urdu script). Loaded at runtime so the
            production build never depends on Google Fonts being reachable
            from the build sandbox. The CSS variables are defined in
            globals.css :root. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600;700&family=Noto+Nastaliq+Urdu:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased bg-background text-foreground">
        <LanguageDirSync />
        {children}
        <Toaster />
        {/* Sonner Toaster — components across the app call toast.success /
            toast.error / toast.info from "sonner" (PortfolioTab, Tracker,
            Pattern Finder, Onboarding, …). Without this mount every one of
            those notifications was silently invisible — including the
            "already in your watchlist" duplicate alert. */}
        <SonnerToaster
          position="top-center"
          richColors
          closeButton
          theme="dark"
          toastOptions={{
            style: {
              background: "#131829",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#F4F7FB",
            },
          }}
        />
      </body>
    </html>
  );
}
