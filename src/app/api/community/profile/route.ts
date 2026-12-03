import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId, levelFor } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 152 — Community profile (handle) for the current actor.
 *
 * GET  /api/community/profile
 *   → { profile | null, calls: [...latest 20], referralCount }
 * POST /api/community/profile { handle, ref? }
 *   Creates the profile with a random 8-char referralCode. When a `ref`
 *   (body field or `ref` cookie) matches another profile's referralCode
 *   and this actor has no Referral row yet, the referral is recorded.
 */

const HANDLE_RE = /^[a-zA-Z0-9_]{3,20}$/;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function randomCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) {
    s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return s;
}

function profileShape(p: {
  actorId: string;
  handle: string;
  referralCode: string;
  points: number;
  callsTotal: number;
  callsScored: number;
  callsHit: number;
  createdAt: Date;
}) {
  return {
    actorId: p.actorId,
    handle: p.handle,
    referralCode: p.referralCode,
    points: p.points,
    level: levelFor(p.points),
    callsTotal: p.callsTotal,
    callsScored: p.callsScored,
    callsHit: p.callsHit,
    hitRate: p.callsScored > 0 ? Math.round((p.callsHit / p.callsScored) * 1000) / 10 : null,
    createdAt: p.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ profile: null, calls: [], referralCount: 0 });
  }
  const profile = await db.communityProfile.findUnique({ where: { actorId } });
  if (!profile) {
    return NextResponse.json({ profile: null, calls: [], referralCount: 0 });
  }
  const [calls, referralCount] = await Promise.all([
    db.communityViewCall.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.referral.count({ where: { referrerActorId: actorId } }),
  ]);
  return NextResponse.json({
    profile: profileShape(profile),
    calls: calls.map((c) => ({
      id: c.id,
      symbol: c.symbol,
      stance: c.stance,
      priceAtCall: c.priceAtCall,
      callDate: c.callDate,
      horizonDays: c.horizonDays,
      status: c.status,
      outcomePct: c.outcomePct,
      points: c.points,
      scoredAt: c.scoredAt ? c.scoredAt.toISOString() : null,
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

  const existing = await db.communityProfile.findUnique({ where: { actorId } });
  if (existing) {
    return NextResponse.json({ profile: profileShape(existing), existing: true });
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const handle = typeof payload?.handle === "string" ? payload.handle.trim() : "";
  if (!HANDLE_RE.test(handle)) {
    return NextResponse.json(
      { error: "invalid_handle", message: "Handle 3–20 characters, sirf letters, numbers aur _ ho sakta hai." },
      { status: 400 }
    );
  }
  const taken = await db.communityProfile.findUnique({ where: { handle } });
  if (taken) {
    return NextResponse.json({ error: "handle_taken" }, { status: 409 });
  }

  // Unique referral code (retry on the rare collision).
  let referralCode = randomCode();
  for (let i = 0; i < 5; i++) {
    const clash = await db.communityProfile.findUnique({ where: { referralCode } });
    if (!clash) break;
    referralCode = randomCode();
  }

  let profile;
  try {
    profile = await db.communityProfile.create({
      data: { actorId, handle, referralCode },
    });
  } catch (e: any) {
    // Unique race on handle / referralCode.
    if (String(e?.code) === "P2002") {
      return NextResponse.json({ error: "handle_taken" }, { status: 409 });
    }
    throw e;
  }

  // Referral: body.ref wins, then the `ref` cookie. Only when it points
  // at SOMEONE ELSE's code and this actor was never referred before.
  const refCode =
    (typeof payload?.ref === "string" && payload.ref.trim()) ||
    req.cookies.get("ref")?.value ||
    null;
  if (refCode) {
    const referrer = await db.communityProfile.findUnique({
      where: { referralCode: refCode.trim() },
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

  return NextResponse.json({ profile: profileShape(profile) }, { status: 201 });
}
