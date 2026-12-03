// Task 152 — actor identity for the community-era features (community,
// alerts, holdings, league). In open-access mode every visitor shares the
// kiosk session, so per-visitor features cannot key on the session alone:
// the client generates a random UUID once (localStorage "latent_local_user")
// and sends it as the `x-local-user` header. A real signed-in session always
// wins and keys as profile:<id>; open-mode visitors key as local:<uuid>.
// When real accounts return, local actors can be claimed into profiles.
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/latent/access-control";

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export async function getActorId(req: NextRequest): Promise<string | null> {
  const ctx = await getAuthContext(req).catch(() => null);
  if (ctx && ctx.kind === "user" && "profileId" in ctx && ctx.profileId) {
    return `profile:${ctx.profileId}`;
  }
  const local = req.headers.get("x-local-user");
  if (local && UUID_RE.test(local)) return `local:${local}`;
  return null;
}

export { levelFor } from "@/lib/latent/actor-client";
