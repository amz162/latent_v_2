// Task 152 — client-safe actor helpers (no server imports). The server
// half lives in actor.ts; importing that from a client component would
// pull next/headers into the browser bundle.

/** Client-side fetch helper: attaches the local actor header. */
export function actorHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    let id = window.localStorage.getItem("latent_local_user");
    if (!id) {
      id = window.crypto.randomUUID();
      window.localStorage.setItem("latent_local_user", id);
    }
    return { "x-local-user": id };
  } catch {
    return {};
  }
}

/** Community level ladder — points come from scored view-calls. */
export function levelFor(points: number): { key: string; label: string; nextAt: number | null } {
  if (points >= 450) return { key: "bara_khiladi", label: "Bara Khiladi", nextAt: null };
  if (points >= 200) return { key: "mahir", label: "Mahir Khiladi", nextAt: 450 };
  if (points >= 80) return { key: "tajurba", label: "Tajurba Kar", nextAt: 200 };
  if (points >= 20) return { key: "seekhne", label: "Seekhne Wala", nextAt: 80 };
  return { key: "naya", label: "Naya Khiladi", nextAt: 20 };
}
