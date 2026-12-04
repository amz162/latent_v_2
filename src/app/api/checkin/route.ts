import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { getPointsConfig } from "@/lib/latent/points-config";
import { earnPoints, getBalance } from "@/lib/latent/points";

export const dynamic = "force-dynamic";

/**
 * Task 162 — daily check-in streak (Daraz-style).
 * Task 163 — points-economy integration:
 *   - cycle points come from points-config (admin-editable),
 *   - each check-in mirrors a kind="checkin" row into PointsLedger
 *     (display-only; the balance counts DailyCheckIn points once),
 *   - totalPoints is the UNIFIED wallet balance (lib/latent/points.ts),
 *   - a streak freeze (PointsFreeze) bridges exactly ONE missed day:
 *     when the last check-in was 2 days ago and an unused freeze
 *     exists, the missed day counts as bridged. GET shows the streak
 *     as alive (freeze not yet consumed); POST consumes the freeze
 *     when the user actually checks in.
 *
 * GET  /api/checkin → { checkedToday, streak, totalPoints, cycle, nextPoints, freezes }
 * POST /api/checkin → same state + { alreadyChecked } (idempotent)
 */

const TZ = "Asia/Karachi";

/** YYYY-MM-DD for `date` in Asia/Karachi. */
function dayString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function positionOf(streak: number, cycleLen: number): number {
  // 1-based position inside the repeating cycle.
  return ((streak - 1) % cycleLen) + 1;
}

interface CheckInState {
  checkedToday: boolean;
  streak: number;
  totalPoints: number;
  cycle: { points: number; state: "done" | "today" | "upcoming" }[];
  nextPoints: number;
  freezes: number;
  /** The missed day (YYYY-MM-DD) an unused freeze is currently holding
   *  the streak open for, or null. Internal: POST consumes it. */
  pendingFreezeDay: string | null;
}

async function buildState(actorId: string): Promise<CheckInState> {
  const [rows, freezeRows, cfg, balance] = await Promise.all([
    db.dailyCheckIn.findMany({
      where: { actorId },
      orderBy: { day: "desc" },
      take: 400,
      select: { day: true, points: true },
    }),
    db.pointsFreeze.findMany({ where: { actorId }, select: { usedForDay: true } }),
    getPointsConfig(),
    getBalance(actorId),
  ]);
  const cyclePoints = cfg.checkinCycle;

  const daySet = new Set(rows.map((r) => r.day));
  const frozenDays = new Set(
    freezeRows.map((f) => f.usedForDay).filter((d): d is string => !!d),
  );
  const unusedFreezes = freezeRows.filter((f) => !f.usedForDay).length;
  const effectiveSet = new Set([...daySet, ...frozenDays]);

  const today = dayString(new Date());
  const checkedToday = daySet.has(today);
  const yesterday = shiftDay(today, -1);

  // Freeze bridge: exactly one missed day (last check-in 2 days ago),
  // an unused freeze exists, and that missed day is not already bridged.
  let pendingFreezeDay: string | null = null;
  if (!checkedToday && unusedFreezes > 0 && !frozenDays.has(yesterday)) {
    const lastDay = rows.length ? rows[0].day : null;
    if (lastDay === shiftDay(today, -2)) pendingFreezeDay = yesterday;
  }
  const walkSet = pendingFreezeDay
    ? new Set([...effectiveSet, pendingFreezeDay])
    : effectiveSet;

  // Streak anchor: today if checked, else yesterday (still alive), else none.
  let anchor: string | null = null;
  if (walkSet.has(today)) anchor = today;
  else if (walkSet.has(yesterday)) anchor = yesterday;

  let streak = 0;
  if (anchor) {
    let cursor = anchor;
    while (walkSet.has(cursor)) {
      streak += 1;
      cursor = shiftDay(cursor, -1);
    }
  }

  // Cycle view: if checked today, the current position is the streak's
  // position; otherwise the next check-in lands on streak+1's position.
  const currentPos = checkedToday
    ? positionOf(streak, cyclePoints.length)
    : positionOf(streak + 1, cyclePoints.length);
  const cycle = cyclePoints.map((points, i) => {
    const pos = i + 1;
    let state: "done" | "today" | "upcoming";
    if (pos < currentPos) state = "done";
    else if (pos === currentPos) state = checkedToday ? "done" : "today";
    else state = "upcoming";
    return { points, state };
  });

  return {
    checkedToday,
    streak,
    totalPoints: balance,
    cycle,
    nextPoints: checkedToday ? 0 : cyclePoints[currentPos - 1],
    freezes: unusedFreezes,
    pendingFreezeDay,
  };
}

function publicState(s: CheckInState) {
  const { pendingFreezeDay: _internal, ...pub } = s;
  return pub;
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const state = await buildState(actorId);
  return NextResponse.json(publicState(state));
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }

  const before = await buildState(actorId);
  if (before.checkedToday) {
    return NextResponse.json({ ...publicState(before), alreadyChecked: true });
  }

  // Consume the freeze that is holding this streak open (if any) BEFORE
  // today's check-in lands, so the chain Mon→(frozen Tue)→Wed holds.
  if (before.pendingFreezeDay) {
    const unused = await db.pointsFreeze.findFirst({
      where: { actorId, usedForDay: null },
      orderBy: { createdAt: "asc" },
    });
    if (unused) {
      await db.pointsFreeze.update({
        where: { id: unused.id },
        data: { usedForDay: before.pendingFreezeDay },
      });
    }
  }

  const today = dayString(new Date());
  const cfg = await getPointsConfig();
  const newStreak = before.streak + 1;
  const points = cfg.checkinCycle[positionOf(newStreak, cfg.checkinCycle.length) - 1];
  try {
    await db.dailyCheckIn.create({
      data: { actorId, day: today, points },
    });
  } catch {
    // Unique-constraint race (double click / two tabs) — treat as checked.
    const state = await buildState(actorId);
    return NextResponse.json({ ...publicState(state), alreadyChecked: true });
  }
  // Mirror into the points ledger for the unified activity feed
  // (display-only row — balance counts DailyCheckIn, see points.ts).
  await earnPoints(actorId, "checkin", today, points).catch(() => {});

  const state = await buildState(actorId);
  return NextResponse.json({ ...publicState(state), alreadyChecked: false, earnedPoints: points });
}
