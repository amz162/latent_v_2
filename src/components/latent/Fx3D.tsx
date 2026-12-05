"use client";

// Task 166 — Fx3D: the app's single reusable Three.js layer.
//
// Replaces the old static 3D icon pack (static webp pack, removed in
// this task) with REAL, live 3D: a mini candlestick field, a spinning
// gold rupee coin, and a 3D loader (coin + orbiting particles) — all
// adapted from the approved sample scene (latent-threejs-sample.html).
//
// Task 168 — user design corrections: the coin is now LIGHT GOLD and
// bright; three new variants join the set — `fire` (animated 3D flame
// for the check-in streak, replaces the flame emoji), `wallet` (a real
// 3D wallet with a sliding card, for the points wallet — the coin no
// longer repeats there) and `burst` (a ~1.5s coin + particle
// celebration for success moments like adding a stock).
//
// Performance contract (the Micro is a 1 GB box and phones are the
// primary device):
//  - `three` is loaded ONLY via dynamic import() inside the effect —
//    it never enters any static bundle; consumers additionally mount
//    this component through next/dynamic (ssr:false).
//  - pixelRatio capped at 2 (1.5 on small screens).
//  - Rendering pauses when the canvas is off-screen
//    (IntersectionObserver) or the tab is hidden (visibilitychange).
//  - prefers-reduced-motion → one static frame, no animation loop.
//  - Full disposal on unmount (geometries, materials, renderer, canvas).
//  - Scenes stay light: candles ≈ 26 draw calls, coin/loader ≈ 4.

import { useEffect, useRef } from "react";

export type Fx3DVariant = "candles" | "coin" | "loader" | "fire" | "wallet" | "burst";

interface Fx3DProps {
  variant: Fx3DVariant;
  /** CSS height of the canvas area (number = px). Default 160. */
  height?: number | string;
  className?: string;
}

type ThreeModule = typeof import("three");

// Deterministic pseudo-random (same generator as the approved sample)
// so every mount renders the same friendly market shape.
function makeRnd(seedStart: number) {
  let seed = seedStart;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function buildCandles(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const group = new THREE.Group();
  const upMat = new THREE.MeshStandardMaterial({
    color: 0x00c853, emissive: 0x00e676, emissiveIntensity: 0.55, roughness: 0.35,
  });
  const dnMat = new THREE.MeshStandardMaterial({
    color: 0xd32f2f, emissive: 0xff5252, emissiveIntensity: 0.45, roughness: 0.35,
  });
  const wickMat = new THREE.MeshBasicMaterial({ color: 0x5b6b8c });
  const grid = new THREE.GridHelper(11, 11, 0x1a2138, 0x111726);
  grid.position.y = -0.02;
  group.add(grid);

  const bodies: { mesh: InstanceType<ThreeModule["Mesh"]>; baseY: number; phase: number }[] = [];
  const rnd = makeRnd(7);
  let price = 1.5;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const change = (rnd() - 0.4) * 0.85 + 0.13;
    const open = price;
    const close = Math.max(0.4, price + change);
    const high = Math.max(open, close) + rnd() * 0.35;
    const low = Math.min(open, close) - rnd() * 0.35;
    const bodyH = Math.max(0.1, Math.abs(close - open));
    const x = (i - (N - 1) / 2) * 0.82;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, bodyH, 0.5), close >= open ? upMat : dnMat);
    body.position.set(x, (open + close) / 2, 0);
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, high - low, 5), wickMat);
    wick.position.set(x, (high + low) / 2, 0);
    group.add(body, wick);
    bodies.push({ mesh: body, baseY: body.position.y, phase: i * 0.55 });
    price = close;
  }
  scene.add(group);
  return {
    animate(t: number) {
      group.rotation.y = Math.sin(t * 0.25) * 0.22;
      for (const b of bodies) b.mesh.position.y = b.baseY + Math.sin(t * 1.6 + b.phase) * 0.045;
    },
  };
}

function buildCoinMesh(THREE: ThreeModule, radius: number) {
  // Task 168 — LIGHT GOLD, bright and shiny (user: "coin 3js wala ka
  // color light gold karo, bright chamakta hua"). Pale gold faces, a
  // near-white gold rim and a warm emissive so it glows even where the
  // scene lights are weak. Central on purpose: the coin, loader,
  // wallet and burst variants all pick this up.
  const coin = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, radius * 0.19, 40),
    new THREE.MeshStandardMaterial({
      color: 0xffe082, metalness: 0.85, roughness: 0.16, emissive: 0xffb300, emissiveIntensity: 0.55,
    })
  );
  body.rotation.x = Math.PI / 2;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, radius * 0.05, 10, 40),
    new THREE.MeshStandardMaterial({
      color: 0xfff59d, metalness: 1, roughness: 0.1, emissive: 0xffc107, emissiveIntensity: 0.4,
    })
  );
  coin.add(body, ring);
  return coin;
}

function buildCoin(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const coin = buildCoinMesh(THREE, 1.15);
  scene.add(coin);
  // Warm key light so the light-gold faces read bright, not muddy.
  const warm = new THREE.PointLight(0xffd54f, 10, 10);
  warm.position.set(1.6, 1.8, 2.6);
  scene.add(warm);
  // A few drifting sparkles around the coin.
  const rnd = makeRnd(31);
  const count = 40;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * 5.5;
    pos[i * 3 + 1] = (rnd() - 0.5) * 3.4;
    pos[i * 3 + 2] = (rnd() - 0.5) * 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const sparks = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0xffd54f, size: 0.06, transparent: true, opacity: 0.7 })
  );
  scene.add(sparks);
  return {
    animate(t: number) {
      coin.rotation.y = t * 0.9;
      coin.position.y = Math.sin(t * 1.3) * 0.16;
      sparks.rotation.y = t * 0.05;
    },
  };
}

function buildLoader(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const coin = buildCoinMesh(THREE, 0.85);
  scene.add(coin);
  // Orbiting particle ring around the coin.
  const count = 26;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * 1.75;
    pos[i * 3 + 1] = 0;
    pos[i * 3 + 2] = Math.sin(a) * 1.75;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const orbit = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: 0x00e676, size: 0.11, transparent: true, opacity: 0.9 })
  );
  orbit.rotation.x = 0.5;
  scene.add(orbit);
  const glow = new THREE.PointLight(0x00e676, 8, 9);
  glow.position.set(0, 1.2, 2.2);
  scene.add(glow);
  return {
    animate(t: number) {
      coin.rotation.y = t * 1.6;
      coin.position.y = Math.sin(t * 2) * 0.1;
      orbit.rotation.y = -t * 1.1;
      glow.intensity = 7 + Math.sin(t * 3) * 2.5;
    },
  };
}

// Task 168 — animated 3D flame for the check-in streak (replaces the
// flame emoji): three layered emissive cones (red-orange → orange →
// pale yellow) with a per-layer flicker, rising ember particles and a
// warm glow light. ≈5 draw calls.
function buildFire(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const group = new THREE.Group();
  const BASE = -1.05;
  const layers = [
    { r: 0.82, h: 2.25, color: 0xff5722, emissive: 0xff3d00, ei: 1.15, opacity: 0.92 },
    { r: 0.58, h: 1.65, color: 0xff9100, emissive: 0xff6d00, ei: 1.3, opacity: 0.95 },
    { r: 0.32, h: 1.0, color: 0xffe082, emissive: 0xffc107, ei: 1.5, opacity: 1 },
  ].map((l, i) => {
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(l.r, l.h, 24),
      new THREE.MeshStandardMaterial({
        color: l.color, emissive: l.emissive, emissiveIntensity: l.ei,
        roughness: 0.6, transparent: l.opacity < 1, opacity: l.opacity,
      })
    );
    m.position.y = BASE + l.h / 2;
    m.userData.phase = i * 2.1;
    group.add(m);
    return m;
  });
  scene.add(group);

  const glow = new THREE.PointLight(0xff6d00, 12, 10);
  glow.position.set(0, 0.3, 1.8);
  scene.add(glow);

  // Rising embers (deterministic paths, a function of t only).
  const rnd = makeRnd(53);
  const EMBERS = 22;
  const ePos = new Float32Array(EMBERS * 3);
  const eSeed = Array.from({ length: EMBERS }, () => ({
    x: (rnd() - 0.5) * 0.9,
    z: (rnd() - 0.5) * 0.5,
    speed: 0.35 + rnd() * 0.5,
    off: rnd(),
    sway: 1 + rnd() * 2,
  }));
  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  const embers = new THREE.Points(
    eGeo,
    new THREE.PointsMaterial({ color: 0xffab40, size: 0.075, transparent: true, opacity: 0.9, depthWrite: false })
  );
  scene.add(embers);

  return {
    animate(t: number) {
      group.rotation.y = t * 0.35;
      group.rotation.z = Math.sin(t * 2.3) * 0.045;
      for (const m of layers) {
        const p = (m.userData.phase as number) || 0;
        m.scale.x = m.scale.z = 1 + Math.sin(t * 11 + p) * 0.06;
        m.scale.y = 1 + Math.sin(t * 9 + p * 1.7) * 0.055;
      }
      glow.intensity = 11 + Math.sin(t * 13) * 2.5;
      for (let i = 0; i < EMBERS; i++) {
        const s = eSeed[i];
        const rise = (t * s.speed + s.off) % 1; // 0 → 1 loop
        ePos[i * 3] = s.x * (1 - rise * 0.5) + Math.sin(t * 3 + i * 1.7) * 0.08;
        ePos[i * 3 + 1] = BASE + 0.25 + rise * 2.5;
        ePos[i * 3 + 2] = s.z;
      }
      eGeo.attributes.position.needsUpdate = true;
    },
  };
}

// Task 168 — a real 3D wallet for the points wallet card (the user did
// not want the coin repeated there): leather body, a brand-green card
// sliding in and out of the top, a gold clasp and a small spinning
// light-gold coin tucked at the corner. ≈7 draw calls.
function buildWallet(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const group = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: 0.65, metalness: 0.05 });
  const leatherDark = new THREE.MeshStandardMaterial({ color: 0x4e342e, roughness: 0.7, metalness: 0.05 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.5, 0.42), leather);
  group.add(body);
  const band = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.34, 0.44), leatherDark);
  band.position.y = -0.42;
  group.add(band);
  const clasp = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.2, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xffe082, metalness: 0.9, roughness: 0.2, emissive: 0xffb300, emissiveIntensity: 0.35 })
  );
  clasp.position.set(0.88, 0.05, 0.23);
  group.add(clasp);

  // The card, half out of the wallet's top slot.
  const card = new THREE.Group();
  const cardBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.95, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x00c853, emissive: 0x00e676, emissiveIntensity: 0.4, roughness: 0.35 })
  );
  card.add(cardBody);
  const chip = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.22, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xfff59d, metalness: 1, roughness: 0.15, emissive: 0xffc107, emissiveIntensity: 0.3 })
  );
  chip.position.set(-0.48, 0.18, 0.01);
  card.add(chip);
  card.position.set(-0.28, 0.78, -0.02);
  card.rotation.z = 0.05;
  group.add(card);

  const coin = buildCoinMesh(THREE, 0.34);
  coin.position.set(0.92, -0.52, 0.38);
  group.add(coin);

  const warm = new THREE.PointLight(0xffe082, 7, 9);
  warm.position.set(1.4, 1.6, 2.6);
  group.add(warm);

  scene.add(group);
  return {
    animate(t: number) {
      group.rotation.y = Math.sin(t * 0.6) * 0.3;
      group.position.y = Math.sin(t * 1.1) * 0.05;
      card.position.y = 0.78 + Math.sin(t * 1.4) * 0.13; // sliding in/out
      coin.rotation.y = t * 1.3;
    },
  };
}

// Task 168 — celebration burst: a light-gold coin pops in while gold
// particles explode outward and fade over ~1.4s. Mounted briefly by
// Celebration3D on success moments (check-in, stock/pick added).
// ≈3 draw calls.
function buildBurst(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const coin = buildCoinMesh(THREE, 0.72);
  scene.add(coin);
  const warm = new THREE.PointLight(0xffd54f, 9, 10);
  warm.position.set(0, 1, 2.4);
  scene.add(warm);

  const rnd = makeRnd(97);
  const N = 44;
  const pos = new Float32Array(N * 3);
  const dirs: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < N; i++) {
    let x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = (rnd() * 2 - 1) * 0.6;
    const len = Math.hypot(x, y, z) || 1;
    dirs.push({ x: x / len, y: y / len, z: z / len });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffe082, size: 0.13, transparent: true, opacity: 0.95, depthWrite: false,
  });
  const parts = new THREE.Points(geo, mat);
  scene.add(parts);

  return {
    animate(t: number) {
      const p = Math.min(t / 1.4, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      const r = ease * 2.35;
      for (let i = 0; i < N; i++) {
        const d = dirs[i];
        pos[i * 3] = d.x * r;
        pos[i * 3 + 1] = d.y * r - p * p * 0.45; // slight fall as they slow
        pos[i * 3 + 2] = d.z * r;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = p < 0.55 ? 0.95 : Math.max(0, 0.95 * (1 - (p - 0.55) / 0.45));
      const pop = Math.min(t * 2.4, 1);
      const s = 0.45 + 0.55 * (1 - Math.pow(1 - pop, 3));
      coin.scale.setScalar(s);
      coin.rotation.y = t * 2.4;
      coin.position.y = Math.sin(Math.min(t, 1.2) * 2.4) * 0.1;
    },
  };
}

export function Fx3D({ variant, height = 160, className }: Fx3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;

    import("three")
      .then((THREE) => {
        if (cancelled || !mountRef.current) return;

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 640;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen ? 1.5 : 2));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        mount.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.add(new THREE.AmbientLight(0x8899bb, 0.85));
        const key = new THREE.DirectionalLight(0xffffff, 1.7);
        key.position.set(5, 9, 6);
        scene.add(key);

        const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
        if (variant === "candles") {
          camera.position.set(0, 3.1, 8.8);
          camera.lookAt(0, 1.35, 0);
          const glowLight = new THREE.PointLight(0x00e676, 14, 16);
          glowLight.position.set(0, 3.4, 2.5);
          scene.add(glowLight);
        } else {
          camera.position.set(0, 0.7, 5.2);
          camera.lookAt(0, 0, 0);
        }

        const built =
          variant === "candles" ? buildCandles(THREE, scene)
          : variant === "coin" ? buildCoin(THREE, scene)
          : variant === "fire" ? buildFire(THREE, scene)
          : variant === "wallet" ? buildWallet(THREE, scene)
          : variant === "burst" ? buildBurst(THREE, scene)
          : buildLoader(THREE, scene);

        const resize = () => {
          const w = mount.clientWidth || 1;
          const h = mount.clientHeight || 1;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();

        const reducedMotion =
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        let raf = 0;
        let visible = true;
        const clock = new THREE.Clock();

        const renderOnce = () => renderer.render(scene, camera);
        const loop = () => {
          raf = requestAnimationFrame(loop);
          if (!visible || document.hidden) return;
          built.animate(clock.getElapsedTime());
          renderOnce();
        };

        const resizeObs = new ResizeObserver(() => {
          resize();
          if (reducedMotion) renderOnce();
        });
        resizeObs.observe(mount);

        let interObs: IntersectionObserver | undefined;
        if (typeof IntersectionObserver !== "undefined") {
          interObs = new IntersectionObserver(
            (entries) => {
              visible = entries[0]?.isIntersecting ?? true;
              if (reducedMotion && visible) renderOnce();
            },
            { rootMargin: "80px" }
          );
          interObs.observe(mount);
        }

        if (reducedMotion) {
          built.animate(1.2); // a pleasant static pose
          renderOnce();
        } else {
          loop();
        }

        dispose = () => {
          cancelAnimationFrame(raf);
          resizeObs.disconnect();
          interObs?.disconnect();
          scene.traverse((obj) => {
            const mesh = obj as InstanceType<ThreeModule["Mesh"]>;
            if (mesh.geometry) mesh.geometry.dispose();
            const mat = (mesh as { material?: unknown }).material;
            if (Array.isArray(mat)) mat.forEach((m) => (m as { dispose?: () => void }).dispose?.());
            else if (mat && typeof (mat as { dispose?: unknown }).dispose === "function") {
              (mat as { dispose: () => void }).dispose();
            }
          });
          renderer.dispose();
          renderer.domElement.remove();
        };
      })
      .catch(() => {
        // WebGL unavailable / chunk failed — the area simply stays
        // empty; the surrounding UI text still explains everything.
      });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [variant]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className={className}
      style={{ height, width: "100%", pointerEvents: "none" }}
    />
  );
}

export default Fx3D;
