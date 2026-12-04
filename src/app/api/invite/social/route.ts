import { NextRequest, NextResponse } from "next/server";
import { getActorId } from "@/lib/latent/actor";
import {
  SOCIAL_PLATFORMS,
  claimSocial,
  type SocialPlatformKey,
} from "@/lib/latent/invite";

export const dynamic = "force-dynamic";

/**
 * Task 158c — record a social-follow claim.
 *
 * POST /api/invite/social { platform: "FB" | "REDDIT" | "INSTA" }
 * The claim is recorded (one per platform per actor). A free-Pro day
 * grant is attached only when the admin config social.follow_reward_days
 * is > 0; at the default 0 the claim alone is the record. Returns the
 * full invite stats so the UI can refresh in place.
 */
export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { platform?: string } | null;
  const platform = String(body?.platform ?? "").toUpperCase();
  if (!SOCIAL_PLATFORMS.some((p) => p.key === platform)) {
    return NextResponse.json({ error: "invalid_platform" }, { status: 400 });
  }
  const stats = await claimSocial(actorId, platform as SocialPlatformKey);
  return NextResponse.json(stats);
}
