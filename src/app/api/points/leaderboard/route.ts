import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Task 163 — GET /api/points/leaderboard
 * Top 10 actors by points EARNED this PKT calendar month (check-in
 * points + positive ledger deltas; the kind="checkin" ledger mirror
 * rows are excluded so check-ins count once, via DailyCheckIn).
 * Prizes (Top 1: 7 din Pro · Top 2–3: 3 din · Top 4–10: 1 din) are
 * granted MANUALLY by the admin at month end — nothing auto-grants.
 */

function pktMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}`;
}

export async function GET(_req: NextRequest) {
  const month = pktMonth();
  const monthStart = new Date(`${month}-01T00:00:00+05:00`);
  const nextMonthStart = new Date(monthStart.getTime() + 32 * 24 * 60 * 60 * 1000);
  nextMonthStart.setUTCDate(1);

  const [checkins, ledger] = await Promise.all([
    db.dailyCheckIn.findMany({
      where: { day: { gte: `${month}-01`, lt: `${month}-32` } },
      select: { actorId: true, points: true },
    }),
    db.pointsLedger.findMany({
      where: {
        kind: { not: "checkin" },
        delta: { gt: 0 },
        createdAt: { gte: monthStart, lt: nextMonthStart },
      },
      select: { actorId: true, delta: true },
    }),
  ]);

  const earned = new Map<string, number>();
  for (const c of checkins) earned.set(c.actorId, (earned.get(c.actorId) ?? 0) + c.points);
  for (const l of ledger) earned.set(l.actorId, (earned.get(l.actorId) ?? 0) + l.delta);

  const top = [...earned.entries()]
    .map(([actorId, points]) => ({ actorId, points }))
    .sort((a, b) => b.points - a.points)
    .slice(0, 10);

  const profiles = top.length
    ? await db.communityProfile.findMany({
        where: { actorId: { in: top.map((t) => t.actorId) } },
        select: { actorId: true, displayName: true },
      })
    : [];
  const nameByActor = new Map(profiles.map((p) => [p.actorId, p.displayName]));

  return NextResponse.json({
    month,
    prizeNote: "Top 1: 7 din Pro · Top 2–3: 3 din · Top 4–10: 1 din (month ke aakhir mein admin deta hai)",
    leaders: top.map((t, i) => ({
      rank: i + 1,
      actorId: t.actorId,
      displayName: nameByActor.get(t.actorId) || "User",
      points: t.points,
    })),
  });
}
