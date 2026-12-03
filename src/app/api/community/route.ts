import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId, levelFor } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 152 — Community feed + posting.
 *
 * GET  /api/community[?symbol=OGDC]
 *   → { posts: [...latest 50, newest first], leaderboard: [...top 20] }
 *   Each post is enriched with the author's level and, when the post
 *   carries a view-call, the call's stance/status/outcome.
 *
 * POST /api/community { symbol?, body, stance? }
 *   Requires an actor (401) with a CommunityProfile (409 needsHandle).
 *   When symbol + stance are present the post ALSO records a
 *   CommunityViewCall at the latest close (30-day horizon, scored later
 *   by the daemon) and bumps the profile's callsTotal.
 */

/** Latest known price for a symbol: newest OhlcvBar close, else the
 *  newest intraday snapshot price. (The brief calls the bar table
 *  "DailyBar"; in this schema it is OhlcvBar — symbol/date/close.) */
async function latestPrice(symbol: string): Promise<number | null> {
  const bar = await db.ohlcvBar.findFirst({
    where: { symbol },
    orderBy: { date: "desc" },
    select: { close: true },
  });
  if (bar && bar.close > 0) return bar.close;
  const snap = await db.intradaySnapshot.findFirst({
    where: { symbol },
    orderBy: { ts: "desc" },
    select: { price: true, ldcp: true },
  });
  return snap?.price ?? snap?.ldcp ?? null;
}

/** Today (YYYY-MM-DD) in Asia/Karachi — call dates are PKT-anchored. */
function pktToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function profileShape(p: {
  actorId: string;
  handle: string;
  points: number;
  callsTotal: number;
  callsScored: number;
  callsHit: number;
}) {
  return {
    actorId: p.actorId,
    handle: p.handle,
    points: p.points,
    level: levelFor(p.points),
    callsTotal: p.callsTotal,
    callsScored: p.callsScored,
    callsHit: p.callsHit,
    hitRate: p.callsScored > 0 ? Math.round((p.callsHit / p.callsScored) * 1000) / 10 : null,
  };
}

export async function GET(req: NextRequest) {
  const symbol = (req.nextUrl.searchParams.get("symbol") || "").toUpperCase().trim();
  const posts = await db.communityPost.findMany({
    where: symbol ? { symbol } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  // Enrich posts with author levels + linked view-calls.
  const actorIds = [...new Set(posts.map((p) => p.actorId))];
  const callIds = posts.map((p) => p.callId).filter((x): x is string => !!x);
  const [profiles, calls, top] = await Promise.all([
    db.communityProfile.findMany({ where: { actorId: { in: actorIds } } }),
    db.communityViewCall.findMany({ where: { id: { in: callIds } } }),
    db.communityProfile.findMany({ orderBy: { points: "desc" }, take: 20 }),
  ]);
  const profByActor = new Map(profiles.map((p) => [p.actorId, p]));
  const callById = new Map(calls.map((c) => [c.id, c]));

  return NextResponse.json({
    posts: posts.map((p) => {
      const prof = profByActor.get(p.actorId);
      const call = p.callId ? callById.get(p.callId) : undefined;
      return {
        id: p.id,
        actorId: p.actorId,
        handle: p.handle,
        symbol: p.symbol,
        body: p.body,
        callId: p.callId,
        createdAt: p.createdAt.toISOString(),
        level: prof ? levelFor(prof.points) : null,
        points: prof ? prof.points : null,
        call: call
          ? {
              id: call.id,
              symbol: call.symbol,
              stance: call.stance,
              priceAtCall: call.priceAtCall,
              callDate: call.callDate,
              horizonDays: call.horizonDays,
              status: call.status,
              outcomePct: call.outcomePct,
              points: call.points,
            }
          : null,
      };
    }),
    leaderboard: top.map(profileShape),
  });
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const profile = await db.communityProfile.findUnique({ where: { actorId } });
  if (!profile) {
    return NextResponse.json({ needsHandle: true, error: "handle_required" }, { status: 409 });
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const body = typeof payload?.body === "string" ? payload.body.trim() : "";
  if (!body) return NextResponse.json({ error: "body_required" }, { status: 400 });
  if (body.length > 500) return NextResponse.json({ error: "body_too_long" }, { status: 400 });

  const symbol =
    typeof payload?.symbol === "string" && payload.symbol.trim()
      ? payload.symbol.toUpperCase().trim()
      : null;
  const stance =
    typeof payload?.stance === "string" && payload.stance.trim()
      ? payload.stance.toUpperCase().trim()
      : null;
  if (stance !== null && stance !== "BULLISH" && stance !== "BEARISH") {
    return NextResponse.json({ error: "invalid_stance" }, { status: 400 });
  }
  if (stance && !symbol) {
    return NextResponse.json({ error: "stance_needs_symbol" }, { status: 400 });
  }

  // Symbol + stance → this post is a scored view-call.
  let call: any = null;
  if (symbol && stance) {
    const price = await latestPrice(symbol);
    if (price == null) {
      return NextResponse.json({ error: "price_not_found", symbol }, { status: 400 });
    }
    call = await db.communityViewCall.create({
      data: {
        actorId,
        handle: profile.handle,
        symbol,
        stance,
        priceAtCall: price,
        callDate: pktToday(),
        horizonDays: 30,
        status: "OPEN",
      },
    });
    await db.communityProfile.update({
      where: { actorId },
      data: { callsTotal: { increment: 1 } },
    });
  }

  const post = await db.communityPost.create({
    data: {
      actorId,
      handle: profile.handle,
      symbol,
      body,
      callId: call ? call.id : null,
    },
  });

  return NextResponse.json(
    {
      post: {
        id: post.id,
        actorId: post.actorId,
        handle: post.handle,
        symbol: post.symbol,
        body: post.body,
        callId: post.callId,
        createdAt: post.createdAt.toISOString(),
        level: levelFor(profile.points),
        points: profile.points,
        call: call
          ? {
              id: call.id,
              symbol: call.symbol,
              stance: call.stance,
              priceAtCall: call.priceAtCall,
              callDate: call.callDate,
              horizonDays: call.horizonDays,
              status: call.status,
              outcomePct: call.outcomePct,
              points: call.points,
            }
          : null,
      },
    },
    { status: 201 }
  );
}
