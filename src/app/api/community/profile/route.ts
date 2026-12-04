import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { ensureCommunityProfile, shapeProfile } from "@/lib/latent/community-profile";

export const dynamic = "force-dynamic";

/**
 * Task 157 — community profile, auto-allotted.
 *
 * The app collects no account names, so there is NOTHING to ask the user:
 * the first time any community surface needs an identity, the server
 * invents one (display name + random avatar — see community-profile.ts).
 *
 * GET  /api/community/profile → the profile object (auto-created), plus
 *   the actor's latest trade calls and referral count.
 * POST /api/community/profile { ref? } → ensures the profile (and records
 *   a referral when `ref` names someone else's code). Returns { profile }.
 *   Any `handle` in the payload is ignored — names are allotted, not chosen.
 */
export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const profile = await ensureCommunityProfile(actorId);
  const shaped = shapeProfile(profile);
  const [tradeCalls, referralCount] = await Promise.all([
    db.tradeCall.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.referral.count({ where: { referrerActorId: actorId } }),
  ]);
  return NextResponse.json({
    ...shaped,
    profile: shaped,
    tradeCalls: tradeCalls.map((c) => ({
      id: c.id,
      symbol: c.symbol,
      direction: c.direction,
      entry: c.entry,
      stopLoss: c.stopLoss,
      takeProfit: c.takeProfit,
      rMultiple: c.rMultiple,
      status: c.status,
      points: c.points,
      resolvedPrice: c.resolvedPrice,
      resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
      callDate: c.callDate,
      createdAt: c.createdAt.toISOString(),
    })),
    referralCount,
  });
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const profile = await ensureCommunityProfile(actorId);

  // Referral: body.ref wins, then the `ref` cookie. Only when it points at
  // SOMEONE ELSE's code and this actor was never referred before.
  let payload: any = null;
  try {
    payload = await req.json();
  } catch {
    payload = null;
  }
  const refCode =
    (payload && typeof payload?.ref === "string" && payload.ref.trim()) ||
    req.cookies.get("ref")?.value ||
    null;
  if (refCode) {
    const referrer = await db.communityProfile.findUnique({
      where: { referralCode: String(refCode).trim() },
    });
    if (referrer && referrer.actorId !== actorId) {
      const already = await db.referral.findUnique({
        where: { referredActorId: actorId },
      });
      if (!already) {
        await db.referral.create({
          data: { referrerActorId: referrer.actorId, referredActorId: actorId },
        });
      }
    }
  }

  return NextResponse.json({ profile: shapeProfile(profile) });
}
