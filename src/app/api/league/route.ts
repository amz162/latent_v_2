import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { earnPoints, spendPoints } from "@/lib/latent/points";

export const dynamic = "force-dynamic";

/**
 * Task 152 — Monthly paper League.
 *
 * GET  /api/league
 *   → { month, leaderboard: [{ rank, actorId, handle, picksCount, score }],
 *       myPicks: [{ id, symbol, entryPrice, latestPrice, returnPct }],
 *       myScore, myRank }
 *   Score per actor = Σ over the month's picks of
 *   (latestClose / entryPrice − 1) × 100.
 *
 * POST /api/league { symbol }
 *   Requires a CommunityProfile (409 needsHandle). Max 5 picks per actor
 *   per month; entryPrice = latest close; duplicates rejected.
 */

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

/** Current month (YYYY-MM) in Asia/Karachi. */
function pktMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  const month = pktMonth();
  const picks = await db.leaguePick.findMany({ where: { month } });

  const symbols = [...new Set(picks.map((p) => p.symbol))];
  const priceBySymbol = new Map<string, number | null>();
  await Promise.all(
    symbols.map(async (s) => priceBySymbol.set(s, await latestPrice(s)))
  );

  type Row = {
    actorId: string;
    handle: string;
    picksCount: number;
    score: number;
    picks: {
      id: string;
      symbol: string;
      entryPrice: number;
      latestPrice: number | null;
      returnPct: number | null;
      createdAt: string;
    }[];
  };
  const byActor = new Map<string, Row>();
  for (const p of picks) {
    const latest = priceBySymbol.get(p.symbol) ?? null;
    const returnPct =
      latest != null && p.entryPrice > 0 ? round2((latest / p.entryPrice - 1) * 100) : null;
    let row = byActor.get(p.actorId);
    if (!row) {
      row = { actorId: p.actorId, handle: p.handle, picksCount: 0, score: 0, picks: [] };
      byActor.set(p.actorId, row);
    }
    row.picksCount += 1;
    if (returnPct != null) row.score = round2(row.score + returnPct);
    row.picks.push({
      id: p.id,
      symbol: p.symbol,
      entryPrice: p.entryPrice,
      latestPrice: latest,
      returnPct,
      createdAt: p.createdAt.toISOString(),
    });
  }

  const rows = [...byActor.values()].sort((a, b) => b.score - a.score);
  const leaderboard = rows.map((r, i) => ({
    rank: i + 1,
    actorId: r.actorId,
    handle: r.handle,
    picksCount: r.picksCount,
    score: r.score,
  }));

  const mine = actorId ? byActor.get(actorId) : undefined;
  return NextResponse.json({
    month,
    leaderboard,
    myPicks: mine ? mine.picks : [],
    myScore: mine ? mine.score : 0,
    myRank: mine ? rows.indexOf(mine) + 1 : null,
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
  const symbol =
    typeof payload?.symbol === "string" && payload.symbol.trim()
      ? payload.symbol.toUpperCase().trim()
      : null;
  if (!symbol) return NextResponse.json({ error: "symbol_required" }, { status: 400 });

  const month = pktMonth();
  const count = await db.leaguePick.count({ where: { actorId, month } });
  if (count >= 5) {
    // Task 163 — ONE extra pick per month can be bought with points
    // (offer league_extra_pick, spent here — never via /redeem).
    const wantsPointsPick = (payload as any)?.usePointsPick === true;
    const alreadyUsed = await db.pointsLedger.findFirst({
      where: { actorId, kind: "spend", ref: { startsWith: `league_extra_pick:${month}` } },
      select: { id: true },
    });
    if (!wantsPointsPick || count >= 6 || alreadyUsed) {
      return NextResponse.json({ error: "pick_limit", message: "Is month ke 5 picks mukammal hain." }, { status: 400 });
    }
    // Never charge points for a pick that cannot be created.
    const dupEarly = await db.leaguePick.findUnique({
      where: { actorId_month_symbol: { actorId, month, symbol } },
    });
    if (dupEarly) {
      return NextResponse.json({ error: "duplicate_pick" }, { status: 400 });
    }
    const spend = await spendPoints(actorId, "league_extra_pick", month);
    if (!spend.ok) {
      return NextResponse.json(
        { error: "insufficient_points", message: "Extra pick ke liye points kam hain.", balance: spend.balance, price: spend.price },
        { status: 400 },
      );
    }
  }
  const dup = await db.leaguePick.findUnique({
    where: { actorId_month_symbol: { actorId, month, symbol } },
  });
  if (dup) {
    return NextResponse.json({ error: "duplicate_pick" }, { status: 400 });
  }

  const entryPrice = await latestPrice(symbol);
  if (entryPrice == null) {
    return NextResponse.json({ error: "price_not_found", symbol }, { status: 400 });
  }

  try {
    const pick = await db.leaguePick.create({
      data: { actorId, handle: profile.handle, month, symbol, entryPrice },
    });
    // Task 163 — every submitted pick earns league_pick points
    // (idempotent on the pick id).
    await earnPoints(actorId, "league_pick", pick.id).catch(() => {});
    return NextResponse.json(
      {
        pick: {
          id: pick.id,
          symbol: pick.symbol,
          entryPrice: pick.entryPrice,
          latestPrice: entryPrice,
          returnPct: 0,
          createdAt: pick.createdAt.toISOString(),
        },
        month,
      },
      { status: 201 }
    );
  } catch (e: any) {
    if (String(e?.code) === "P2002") {
      return NextResponse.json({ error: "duplicate_pick" }, { status: 400 });
    }
    throw e;
  }
}
