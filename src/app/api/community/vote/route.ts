import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 157 — post votes.
 *
 * POST /api/community/vote { postId, value } — value 1 (upvote),
 * -1 (downvote) or 0 (remove my vote). One row per (postId, actorId).
 * → { score } — the post's new total (sum of all vote values).
 */
export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const postId = typeof payload?.postId === "string" ? payload.postId : "";
  const value = payload?.value;
  if (!postId || (value !== 1 && value !== -1 && value !== 0)) {
    return NextResponse.json({ error: "invalid_vote" }, { status: 400 });
  }
  const post = await db.communityPost.findUnique({ where: { id: postId }, select: { id: true } });
  if (!post) return NextResponse.json({ error: "post_not_found" }, { status: 404 });

  if (value === 0) {
    await db.postVote.deleteMany({ where: { postId, actorId } });
  } else {
    await db.postVote.upsert({
      where: { postId_actorId: { postId, actorId } },
      create: { postId, actorId, value },
      update: { value },
    });
  }
  const agg = await db.postVote.aggregate({
    where: { postId },
    _sum: { value: true },
  });
  return NextResponse.json({ score: agg._sum.value ?? 0 });
}
