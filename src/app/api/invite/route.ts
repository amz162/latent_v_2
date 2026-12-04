import { NextRequest, NextResponse } from "next/server";
import { getActorId } from "@/lib/latent/actor";
import {
  checkInviteMilestones,
  expireTrials,
  getInviteStats,
} from "@/lib/latent/invite";

export const dynamic = "force-dynamic";

/**
 * Task 158c — invite & rewards summary for the signed-in actor.
 *
 * GET /api/invite → { code, link, invites, milestones, trial, social }.
 * Reading is also the lazy maintenance point: expired trial chains are
 * reverted first, then any newly-reached invite milestones are granted,
 * so the response always reflects the actor's true state.
 */
export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  await expireTrials(actorId).catch(() => {});
  await checkInviteMilestones(actorId).catch(() => {});
  const stats = await getInviteStats(actorId);
  return NextResponse.json(stats);
}
