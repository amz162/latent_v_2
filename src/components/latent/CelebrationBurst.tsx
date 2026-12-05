"use client";

// Task 163 (Phase 4) — celebration burst. A tiny event-based helper:
// any component calls fireCelebration() after a happy moment (check-in
// success, points redeem, league pick) and every mounted
// <CelebrationBurst/> pops a row of 3D icons / OpenMoji images for
// ~1.2s. Pure CSS animation (latent-celebrate-pop), pointer-events
// none, and the layer is display:none under prefers-reduced-motion.

import { useEffect, useState } from "react";

const EVENT = "latent-celebrate";

// Task 166 — the static 3D icon pack was removed (live 3D via
// Fx3D replaced it); the burst now uses the OpenMoji /emoji/ set only.
const ICON_SETS: string[][] = [
  ["/emoji/party.svg", "/emoji/trophy.svg", "/emoji/star.svg", "/emoji/gift.svg"],
  ["/emoji/fire.svg", "/emoji/trophy.svg", "/emoji/star.svg", "/emoji/party.svg"],
  ["/emoji/gift.svg", "/emoji/party.svg", "/emoji/trophy.svg", "/emoji/fire.svg"],
];

export function fireCelebration() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function CelebrationBurst() {
  const [burst, setBurst] = useState<{ id: number; icons: string[] } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFire = () => {
      const icons = ICON_SETS[Math.floor(Math.random() * ICON_SETS.length)];
      setBurst({ id: Date.now(), icons });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setBurst(null), 1400);
    };
    window.addEventListener(EVENT, onFire);
    return () => {
      window.removeEventListener(EVENT, onFire);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!burst) return null;
  return (
    <div className="celebration-burst" aria-hidden="true">
      {burst.icons.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${burst.id}-${i}`} src={src} alt="" style={{ animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}
