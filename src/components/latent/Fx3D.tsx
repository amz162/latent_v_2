"use client";

// Task 166 — Fx3D: the app's single reusable Three.js layer.
//
// Replaces the old static 3D icon pack (static webp pack, removed in
// this task) with REAL, live 3D: a mini candlestick field, a spinning
// gold rupee coin, and a 3D loader (coin + orbiting particles) — all
// adapted from the approved sample scene (latent-threejs-sample.html).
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

export type Fx3DVariant = "candles" | "coin" | "loader";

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
  const coin = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, radius * 0.19, 40),
    new THREE.MeshStandardMaterial({
      color: 0xd4a017, metalness: 0.9, roughness: 0.25, emissive: 0x664d00, emissiveIntensity: 0.35,
    })
  );
  body.rotation.x = Math.PI / 2;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, radius * 0.05, 10, 40),
    new THREE.MeshStandardMaterial({ color: 0xffd54f, metalness: 1, roughness: 0.2 })
  );
  coin.add(body, ring);
  return coin;
}

function buildCoin(THREE: ThreeModule, scene: InstanceType<ThreeModule["Scene"]>) {
  const coin = buildCoinMesh(THREE, 1.15);
  scene.add(coin);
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
