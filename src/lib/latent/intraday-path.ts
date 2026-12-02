/**
 * intraday-path — Task 133 helpers over the self-hosted IntradaySnapshot
 * store (scripts/task133_feed.py polls the PSX DPS trading board every ~120s
 * in market hours and writes one row per symbol per poll).
 *
 * Used to (a) serve live quotes from our own DB before the (dead) upstream
 * provider, and (b) give the paper-trading exit engine the intraday PATH of
 * a session in time order, so the FIRST touch of SL/TP decides the exit
 * instead of the conservative daily-bar same-candle rule.
 *
 * All functions fail soft: any DB error or missing data returns null/[]/the
 * input bars unchanged, so callers keep their existing EOD behaviour.
 */
import type { PrismaClient } from "@prisma/client";

type DbLike = Pick<PrismaClient, "intradaySnapshot">;

export interface LatestSnapshot {
  price: number;
  ts: string;
  ldcp: number | null;
  changePct: number | null;
}

/** Latest snapshot for a symbol (ts is a PKT ISO string; lexicographic
 *  ordering on the string is chronological for this fixed-offset format). */
export async function latestSnapshot(client: DbLike, symbol: string): Promise<LatestSnapshot | null> {
  try {
    const row = await client.intradaySnapshot.findFirst({
      where: { symbol },
      orderBy: { ts: "desc" },
      select: { price: true, ts: true, ldcp: true, changePct: true },
    });
    if (!row || row.price == null || !(row.price > 0)) return null;
    return { price: row.price, ts: row.ts, ldcp: row.ldcp, changePct: row.changePct };
  } catch {
    return null;
  }
}

/** Snapshot prices for one session date (YYYY-MM-DD), in time order. */
export async function snapshotPathForDate(
  client: DbLike,
  symbol: string,
  date: string,
): Promise<number[]> {
  try {
    const rows = await client.intradaySnapshot.findMany({
      where: { symbol, ts: { startsWith: date } },
      orderBy: { ts: "asc" },
      select: { price: true },
    });
    return rows.map((r) => r.price).filter((p): p is number => p != null && p > 0);
  } catch {
    return [];
  }
}

export interface PathBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

function nextDateString(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Expand daily bars with intraday snapshot paths: for every session date
 * that HAS snapshots, the single daily bar is replaced by the ordered
 * sequence of snapshot point-bars (open=high=low=close=observed price, same
 * date). The strategy engine then walks the day in time order and the first
 * SL/TP crossing decides — identical engine, finer resolution. Dates with
 * no snapshots keep their daily bar untouched, so EOD-only evaluation is
 * byte-for-byte the previous behaviour.
 *
 * Returns { bars, snapshotSessions } — snapshotSessions counts the dates
 * that were expanded (for provenance notes).
 */
export async function expandBarsWithSnapshotPath(
  client: DbLike,
  symbol: string,
  bars: PathBar[],
): Promise<{ bars: PathBar[]; snapshotSessions: number }> {
  if (!bars.length) return { bars, snapshotSessions: 0 };
  let byDate = new Map<string, number[]>();
  try {
    const rows = await client.intradaySnapshot.findMany({
      where: {
        symbol,
        ts: { gte: bars[0].date, lt: nextDateString(bars[bars.length - 1].date) },
      },
      orderBy: { ts: "asc" },
      select: { ts: true, price: true },
    });
    for (const r of rows) {
      if (r.price == null || !(r.price > 0)) continue;
      const d = r.ts.slice(0, 10);
      const arr = byDate.get(d) ?? [];
      arr.push(r.price);
      byDate.set(d, arr);
    }
  } catch {
    byDate = new Map();
  }
  if (!byDate.size) return { bars, snapshotSessions: 0 };
  const out: PathBar[] = [];
  let snapshotSessions = 0;
  for (const b of bars) {
    const pts = byDate.get(b.date);
    if (pts && pts.length) {
      snapshotSessions++;
      for (const p of pts) out.push({ date: b.date, open: p, high: p, low: p, close: p });
    } else {
      out.push(b);
    }
  }
  return { bars: out, snapshotSessions };
}

/**
 * First touch of SL or TP along an ordered intraday price path (BUY:
 * price >= tp is a TP touch, price <= sl is an SL touch). Returns which
 * level was touched FIRST in time, or null if neither was touched.
 */
export function firstTouchInPath(
  prices: number[],
  sl: number | null,
  tp: number | null,
): "SL" | "TP" | null {
  for (const p of prices) {
    if (sl != null && p <= sl) return "SL";
    if (tp != null && p >= tp) return "TP";
  }
  return null;
}
