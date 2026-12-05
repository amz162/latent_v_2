"use client";

// Task 166 — Loader3D: the app's shared 3D loading state (spinning gold
// coin + orbiting particles, from Fx3D's "loader" variant) with a label.
// Fx3D itself is mounted through next/dynamic (ssr:false), so neither
// the Fx3D code nor the three.js library ever enters a static bundle —
// this loader is safe to use from AppShell's lazy-view fallback.

import dynamic from "next/dynamic";
import { useI18n } from "@/lib/latent/i18n";

const Fx3D = dynamic(() => import("./Fx3D").then((m) => m.Fx3D), {
  ssr: false,
  loading: () => null,
});

interface Loader3DProps {
  /** Override the label; defaults to the common.loading i18n string. */
  label?: string;
  /** Canvas height in px. Default 120. */
  height?: number;
  className?: string;
}

export function Loader3D({ label, height = 120, className }: Loader3DProps) {
  const t = useI18n((s) => s.t);
  return (
    <div
      className={`flex flex-col items-center justify-center py-6 ${className ?? ""}`}
      role="status"
      aria-live="polite"
    >
      <div style={{ width: Math.round(height * 1.5), maxWidth: "70vw" }}>
        <Fx3D variant="loader" height={height} />
      </div>
      <div className="text-sm text-[#94A3B8] mt-1">{label ?? t("common.loading")}</div>
    </div>
  );
}

export default Loader3D;
