import { NextResponse } from "next/server";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Task 135 — intraday candles are built from OUR OWN DPS board snapshots
// (IntradaySnapshot, polled every ~120s during market hours by the feed
// daemon). pyPSX is no longer used anywhere: DPS covers everything this
// app needs, and candles aggregated from the snapshot path are the same
// series the paper-trading engine judges first-touch on.
//
// Honest resolution note: the underlying feed is PSX's delayed board
// (~15 min) sampled every ~120s, so a "1m" bucket usually contains a
// single print — intervals below the poll cadence are nominal. Volume is
// the delta of the board's cumulative daily volume inside each bucket.

const INTERVAL_MIN: Record<string, number> = {
  "1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60,
};

export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  const url = new URL(req.url);
  const sym = (url.searchParams.get("symbol") || "").toUpperCase().replace(/XD$/, "");
  const interval = url.searchParams.get("interval") || "5m";
  const days = parseInt(url.searchParams.get("days") || "5", 10) || 5;
  if (!sym) return NextResponse.json({ error: "symbol required" }, { status: 400 });
  const bucketMin = INTERVAL_MIN[interval] ?? 5;

  try {
    const { db } = await import("@/lib/db");
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const rows = await db.intradaySnapshot.findMany({
      where: { symbol: sym, ts: { gte: since } },
      orderBy: { ts: "asc" },
      select: { ts: true, price: true, volume: true },
    });
    const snaps = rows.filter((r) => typeof r.price === "number" && r.price > 0);
    if (!snaps.length) {
      return NextResponse.json({
        symbol: sym, source: "dps_snapshots_db", interval, rowsCount: 0, ohlcv: [],
        note: "No board snapshots stored for this symbol in the requested window yet — the feed daemon records them during market hours (09:15–15:45 PKT).",
      });
    }
    interface Bar { date: number; open: number; high: number; low: number; close: number; volume: number }
    const bars: Bar[] = [];
    let cur: Bar | null = null;
    let curKey = -1;
    let prevCumVol: number | null = null;
    for (const s of snaps) {
      const t = Date.parse(s.ts);
      if (isNaN(t)) continue;
      const key = Math.floor(t / (bucketMin * 60000));
      const cumVol = typeof s.volume === "number" ? s.volume : null;
      const dVol = cumVol !== null && prevCumVol !== null ? Math.max(0, cumVol - prevCumVol) : 0;
      if (cumVol !== null) prevCumVol = cumVol;
      if (!cur || key !== curKey) {
        cur = { date: key * bucketMin * 60000, open: s.price!, high: s.price!, low: s.price!, close: s.price!, volume: dVol };
        bars.push(cur);
        curKey = key;
      } else {
        cur.high = Math.max(cur.high, s.price!);
        cur.low = Math.min(cur.low, s.price!);
        cur.close = s.price!;
        cur.volume += dVol;
      }
    }
    return NextResponse.json({
      symbol: sym,
      source: "dps_snapshots_db (delayed ~15 min, 120s poll)",
      interval, rowsCount: bars.length, ohlcv: bars,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "intraday snapshot read error", symbol: sym, interval }, { status: 502 });
  }
}
