import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

/**
 * GET /api/market-pulse (Task 140)
 * The layman dashboard's market strip: KSE-100 latest level + day change
 * from our own IndexBar table (DPS harvest), plus market open/closed
 * status from the PKT clock (Mon–Fri 09:30–15:30). No upstream calls.
 */
export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.dashboard");
  if (__g) return __g;
  try {
    const bars = await db.indexBar.findMany({
      where: { symbol: "KSE100" },
      orderBy: { date: "desc" },
      take: 2,
      select: { date: true, close: true },
    });
    const now = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" })
    );
    const day = now.getDay(); // 0 Sun … 6 Sat
    const mins = now.getHours() * 60 + now.getMinutes();
    const isOpen = day >= 1 && day <= 5 && mins >= 570 && mins < 930;

    if (bars.length === 0) {
      return NextResponse.json({ available: false, marketOpen: isOpen });
    }
    const [latest, prev] = bars;
    const change = prev ? latest.close - prev.close : 0;
    const changePct = prev && prev.close > 0 ? (change / prev.close) * 100 : 0;
    return NextResponse.json({
      available: true,
      index: "KSE-100",
      close: latest.close,
      date: latest.date,
      change,
      changePct,
      marketOpen: isOpen,
      note: "Index data is end-of-day; intraday prices are ~15 min delayed.",
    });
  } catch (e: any) {
    return NextResponse.json(
      { available: false, error: String(e?.message ?? e) },
      { status: 500 }
    );
  }
}
