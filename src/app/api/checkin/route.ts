import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 162 — daily check-in streak (Daraz-style).
 *
 * One check-in per actor per Asia/Karachi calendar day. Points follow the
 * position inside a repeating 7-day cycle: [5, 5, 10, 10, 15, 20, 30].
 * The streak counts consecutive days; it stays "alive" when the last
 * check-in was yesterday (the user can still extend it today).
 *
 * GET  /api/checkin → { checkedToday, streak, totalPoints, cycle, nextPoints }
 * POST /api/checkin → same state + { alreadyChecked } (idempotent)
 */

const CYCLE_POINTS = [5, 5, 10, 10, 15, 20, 30];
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

function positionOf(streak: number): number {
  // 1-based position inside the repeating 7-day cycle.
  return ((streak - 1) % 7) + 1;
}

interface CheckInState {
  checkedToday: boolean;
  streak: number;
  totalPoints: number;
  cycle: { points: number; state: "done" | "today" | "upcoming" }[];
  nextPoints: number;
}

async function buildState(actorId: string): Promise<CheckInState> {
  const rows = await db.dailyCheckIn.findMany({
    where: { actorId },
    orderBy: { day: "desc" },
    take: 400,
    select: { day: true, points: true },
  });

  const totalPoints = rows.reduce((sum, r) => sum + r.points, 0);
  const daySet = new Set(rows.map((r) => r.day));
  const today = dayString(new Date());
  const checkedToday = daySet.has(today);

  // Streak anchor: today if checked, else yesterday (still alive), else none.
  let anchor: string | null = null;
  if (checkedToday) anchor = today;
  else if (daySet.has(shiftDay(today, -1))) anchor = shiftDay(today, -1);

  let streak = 0;
  if (anchor) {
    let cursor = anchor;
    while (daySet.has(cursor)) {
      streak += 1;
      cursor = shiftDay(cursor, -1);
    }
  }

  // Cycle view: if checked today, the current position is the streak's
  // position; otherwise the next check-in lands on streak+1's position.
  const currentPos = checkedToday ? positionOf(streak) : positionOf(streak + 1);
  const cycle = CYCLE_POINTS.map((points, i) => {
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
    totalPoints,
    cycle,
    nextPoints: checkedToday ? 0 : CYCLE_POINTS[currentPos - 1],
  };
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const state = await buildState(actorId);
  return NextResponse.json(state);
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }

  const before = await buildState(actorId);
  if (before.checkedToday) {
    return NextResponse.json({ ...before, alreadyChecked: true });
  }

  const today = dayString(new Date());
  const newStreak = before.streak + 1;
  const points = CYCLE_POINTS[positionOf(newStreak) - 1];
  try {
    await db.dailyCheckIn.create({
      data: { actorId, day: today, points },
    });
  } catch {
    // Unique-constraint race (double click / two tabs) — treat as checked.
    const state = await buildState(actorId);
    return NextResponse.json({ ...state, alreadyChecked: true });
  }

  const state = await buildState(actorId);
  return NextResponse.json({ ...state, alreadyChecked: false, earnedPoints: points });
}
