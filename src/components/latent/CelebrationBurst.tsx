"use client";

// Task 163 (Phase 4) — celebration burst. A tiny event-based helper:
// any component calls fireCelebration() after a happy moment (check-in
// success, points redeem, league pick) and every mounted
// <CelebrationBurst/> pops a row of 3D icons / OpenMoji images for
// ~1.2s. Pure CSS animation (latent-celebrate-pop), pointer-events
// none, and the layer is display:none under prefers-reduced-motion.
//
// Task 168 — the user asked for the BIG moments (streak check-in,
// adding a stock / league pick) to celebrate in real 3D instead of
// emoji: fireCelebration3D() + <Celebration3D/> mount Fx3D's `burst`
// variant (light-gold coin + exploding particles) for ~1.7s. The
// emoji burst stays for the other happy moments (points redeem) —
// emoji accents are welcome on the fun surfaces, just not in those
// 3D-designated spots.

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const Fx3D = dynamic(() => import("./Fx3D").then((m) => m.Fx3D), {
  ssr: false,
  loading: () => null,
});

const EVENT = "latent-celebrate";
const EVENT_3D = "latent-celebrate-3d";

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

export function fireCelebration3D() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT_3D));
}

export function Celebration3D() {
  const [show, setShow] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFire = () => {
      if (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return;
      }
      setShow(Date.now());
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setShow(0), 1750);
    };
    window.addEventListener(EVENT_3D, onFire);
    return () => {
      window.removeEventListener(EVENT_3D, onFire);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!show) return null;
  return (
    <div
      key={show}
      aria-hidden="true"
      className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none"
    >
      <div style={{ width: "min(320px, 72vw)" }}>
        <Fx3D variant="burst" height={240} />
      </div>
    </div>
  );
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
