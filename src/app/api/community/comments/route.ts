import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { ensureCommunityProfile } from "@/lib/latent/community-profile";

export const dynamic = "force-dynamic";

/**
 * Task 157 — post comments.
 *
 * GET  /api/community/comments?postId=… → { comments: [...] } oldest first.
 * POST /api/community/comments { postId, body } → the created comment.
 * Author name/avatar are snapshotted from the caller's auto-allotted
 * community profile at creation time.
 */
export async function GET(req: NextRequest) {
  const postId = req.nextUrl.searchParams.get("postId") || "";
  if (!postId) return NextResponse.json({ error: "postId_required" }, { status: 400 });
  const comments = await db.postComment.findMany({
    where: { postId },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({
    comments: comments.map((c) => ({
      id: c.id,
      body: c.body,
      authorName: c.displayName,
      authorAvatar: c.avatarIndex,
      createdAt: c.createdAt.toISOString(),
    })),
  });
}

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
  const body = typeof payload?.body === "string" ? payload.body.trim() : "";
  if (!postId) return NextResponse.json({ error: "postId_required" }, { status: 400 });
  if (!body) return NextResponse.json({ error: "body_required" }, { status: 400 });
  if (body.length > 1000) return NextResponse.json({ error: "body_too_long" }, { status: 400 });
  const post = await db.communityPost.findUnique({ where: { id: postId }, select: { id: true } });
  if (!post) return NextResponse.json({ error: "post_not_found" }, { status: 404 });

  const profile = await ensureCommunityProfile(actorId);
  const comment = await db.postComment.create({
    data: {
      postId,
      actorId,
      displayName: profile.displayName,
      avatarIndex: profile.avatarIndex,
      body,
    },
  });
  return NextResponse.json(
    {
      id: comment.id,
      body: comment.body,
      authorName: comment.displayName,
      authorAvatar: comment.avatarIndex,
      createdAt: comment.createdAt.toISOString(),
    },
    { status: 201 }
  );
}
