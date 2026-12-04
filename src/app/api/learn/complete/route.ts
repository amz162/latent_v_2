import { NextRequest, NextResponse } from "next/server";
import { getActorId } from "@/lib/latent/actor";
import { LESSONS } from "@/lib/latent/lessons";
import { earnPoints } from "@/lib/latent/points";

export const dynamic = "force-dynamic";

/**
 * Task 163 — POST /api/learn/complete { slug }
 * Marks a Seekhna lesson complete and credits the lesson_complete earn
 * (idempotent per lesson: ref = slug, so re-clicking pays nothing).
 * This is a dedicated route on purpose — there is NO generic earn
 * endpoint; arbitrary kinds from clients are never accepted.
 */
export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { slug?: unknown } | null;
  const slug = typeof body?.slug === "string" ? body.slug : "";
  if (!LESSONS.some((l) => l.slug === slug)) {
    return NextResponse.json({ error: "unknown_lesson" }, { status: 400 });
  }
  const res = await earnPoints(actorId, "lesson_complete", slug);
  return NextResponse.json({ ok: true, slug, earned: res.earned, amount: res.amount });
}
