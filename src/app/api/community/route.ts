import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { ensureCommunityProfile, shapeProfile } from "@/lib/latent/community-profile";
import { earnPoints } from "@/lib/latent/points";

/** ISO week key (PKT) for the community_call weekly earn cap, e.g. 2026-W49. */
function isoWeekKey(): string {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" }));
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const fDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fDayNum + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export const dynamic = "force-dynamic";

/**
 * Task 157 — Community v2.
 *
 * Identity is auto-allotted (see community-profile.ts) — the API never
 * asks for a username. Two post kinds:
 *   DISCUSSION — a plain post (optionally tagged with a symbol).
 *   CALL       — a trade call (symbol, LONG|SHORT, entry, SL, TP) backed
 *                by a TradeCall row, scored by the feed daemon on first
 *                touch of TP/SL. The Task 152 30-day stance view-calls
 *                are gone: nothing here writes CommunityViewCall anymore.
 *
 * GET  /api/community[?symbol=OGDC]
 *   → { profile, feed: [...latest 50, newest first], leaderboard }
 * POST /api/community { kind, ... } → the created feed item (201).
 */

/** Latest known price: newest intraday snapshot price, else newest
 *  OhlcvBar close. */
async function latestPrice(symbol: string): Promise<number | null> {
  const snap = await db.intradaySnapshot.findFirst({
    where: { symbol },
    orderBy: { ts: "desc" },
    select: { price: true, ldcp: true },
  });
  const p = snap?.price ?? snap?.ldcp ?? null;
  if (p != null && p > 0) return p;
  const bar = await db.ohlcvBar.findFirst({
    where: { symbol },
    orderBy: { date: "desc" },
    select: { close: true },
  });
  return bar && bar.close > 0 ? bar.close : null;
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

const round2 = (x: number) => Math.round(x * 100) / 100;

type PostRow = {
  id: string;
  actorId: string;
  handle: string;
  symbol: string | null;
  body: string;
  callId: string | null;
  kind: string;
  createdAt: Date;
};

/** Shape CommunityPost rows into the contract feed items, enriching with
 *  author identity, vote score, the caller's own vote, comment counts and
 *  (for CALL posts) the trade call + live distance to TP/SL. */
async function buildFeedItems(posts: PostRow[], myActorId: string | null) {
  const actorIds = [...new Set(posts.map((p) => p.actorId))];
  const postIds = posts.map((p) => p.id);
  const callIds = posts.map((p) => p.callId).filter((x): x is string => !!x);
  const [profiles, votes, commentGroups, calls] = await Promise.all([
    db.communityProfile.findMany({ where: { actorId: { in: actorIds } } }),
    db.postVote.findMany({ where: { postId: { in: postIds } }, select: { postId: true, actorId: true, value: true } }),
    db.postComment.groupBy({ by: ["postId"], where: { postId: { in: postIds } }, _count: { _all: true } }),
    db.tradeCall.findMany({ where: { id: { in: callIds } } }),
  ]);
  const profByActor = new Map(profiles.map((p) => [p.actorId, p]));
  const callById = new Map(calls.map((c) => [c.id, c]));
  const scoreByPost = new Map<string, number>();
  const myVoteByPost = new Map<string, number>();
  for (const v of votes) {
    scoreByPost.set(v.postId, (scoreByPost.get(v.postId) ?? 0) + v.value);
    if (myActorId && v.actorId === myActorId) myVoteByPost.set(v.postId, v.value);
  }
  const commentsByPost = new Map(commentGroups.map((g) => [g.postId, g._count._all]));

  // One live price per distinct call symbol.
  const callSymbols = [...new Set(calls.map((c) => c.symbol))];
  const priceBySymbol = new Map<string, number | null>();
  await Promise.all(
    callSymbols.map(async (s) => {
      priceBySymbol.set(s, await latestPrice(s));
    })
  );

  return posts.map((p) => {
    const prof = profByActor.get(p.actorId);
    const call = p.callId ? callById.get(p.callId) : undefined;
    let callShape: any = null;
    if (call) {
      const cur = priceBySymbol.get(call.symbol) ?? null;
      callShape = {
        id: call.id,
        direction: call.direction,
        entry: call.entry,
        stopLoss: call.stopLoss,
        takeProfit: call.takeProfit,
        rMultiple: call.rMultiple,
        status: call.status,
        points: call.points,
        currentPrice: cur,
        distTpPct: cur ? round2(((call.takeProfit - cur) / cur) * 100) : null,
        distSlPct: cur ? round2(((call.stopLoss - cur) / cur) * 100) : null,
      };
    }
    return {
      id: p.id,
      kind: p.kind,
      body: p.body,
      symbol: p.symbol,
      createdAt: p.createdAt.toISOString(),
      authorName: prof?.displayName || p.handle,
      authorAvatar: prof?.avatarIndex ?? 0,
      score: scoreByPost.get(p.id) ?? 0,
      myVote: myVoteByPost.get(p.id) ?? 0,
      commentCount: commentsByPost.get(p.id) ?? 0,
      call: callShape,
    };
  });
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  const symbol = (req.nextUrl.searchParams.get("symbol") || "").toUpperCase().trim();
  const [profile, posts, top] = await Promise.all([
    actorId ? ensureCommunityProfile(actorId) : Promise.resolve(null),
    db.communityPost.findMany({
      where: symbol ? { symbol } : {},
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.communityProfile.findMany({ orderBy: { points: "desc" }, take: 20 }),
  ]);
  const feed = await buildFeedItems(posts, actorId);
  return NextResponse.json({
    profile: profile ? shapeProfile(profile) : null,
    feed,
    leaderboard: top.map((p) => ({
      displayName: p.displayName || p.handle,
      avatarIndex: p.avatarIndex,
      points: p.points,
      callsHit: p.callsHit,
      callsScored: p.callsScored,
    })),
  });
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const profile = await ensureCommunityProfile(actorId);

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const kind = typeof payload?.kind === "string" ? payload.kind.toUpperCase().trim() : "DISCUSSION";
  if (kind !== "DISCUSSION" && kind !== "CALL") {
    return NextResponse.json({ error: "invalid_kind" }, { status: 400 });
  }
  const body = typeof payload?.body === "string" ? payload.body.trim() : "";
  if (body.length > 500) return NextResponse.json({ error: "body_too_long" }, { status: 400 });
  const symbol =
    typeof payload?.symbol === "string" && payload.symbol.trim()
      ? payload.symbol.toUpperCase().trim()
      : null;

  if (kind === "DISCUSSION") {
    if (!body) return NextResponse.json({ error: "body_required" }, { status: 400 });
    const post = await db.communityPost.create({
      data: { actorId, handle: profile.handle, symbol, body, kind: "DISCUSSION" },
    });
    const [item] = await buildFeedItems([post], actorId);
    return NextResponse.json(item, { status: 201 });
  }

  // ---- CALL ----
  if (!symbol) return NextResponse.json({ error: "symbol_required" }, { status: 400 });
  const listed = await db.listedSymbol.findUnique({ where: { symbol } });
  if (!listed) return NextResponse.json({ error: "unknown_symbol", symbol }, { status: 400 });

  const direction = typeof payload?.direction === "string" ? payload.direction.toUpperCase().trim() : "";
  if (direction !== "LONG" && direction !== "SHORT") {
    return NextResponse.json({ error: "invalid_direction" }, { status: 400 });
  }
  const num = (v: any) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  const entry = num(payload?.entry);
  const stopLoss = num(payload?.stopLoss);
  const takeProfit = num(payload?.takeProfit);
  if (entry == null || stopLoss == null || takeProfit == null) {
    return NextResponse.json({ error: "invalid_levels" }, { status: 400 });
  }
  const ordered =
    direction === "LONG"
      ? stopLoss < entry && entry < takeProfit
      : takeProfit < entry && entry < stopLoss;
  if (!ordered) {
    return NextResponse.json(
      { error: "levels_out_of_order", message: "LONG: SL < entry < TP · SHORT: TP < entry < SL" },
      { status: 400 }
    );
  }
  const rMultiple = round2(Math.abs(takeProfit - entry) / Math.abs(entry - stopLoss));

  const call = await db.tradeCall.create({
    data: {
      actorId,
      displayName: profile.displayName,
      avatarIndex: profile.avatarIndex,
      symbol,
      direction,
      entry,
      stopLoss,
      takeProfit,
      rMultiple,
      status: "OPEN",
      callDate: pktToday(),
    },
  });
  await db.communityProfile.update({
    where: { actorId },
    data: { callsTotal: { increment: 1 } },
  });
  const post = await db.communityPost.create({
    data: {
      actorId,
      handle: profile.handle,
      symbol,
      body,
      kind: "CALL",
      callId: call.id,
    },
  });
  // Task 163 — the week's first trade call earns community_call points;
  // the ref carries the ISO week, so the idempotency check IS the cap.
  await earnPoints(actorId, "community_call", `call:${isoWeekKey()}`).catch(() => {});
  const [item] = await buildFeedItems([post], actorId);
  return NextResponse.json(item, { status: 201 });
}
