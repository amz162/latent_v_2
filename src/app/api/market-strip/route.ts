import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

/**
 * GET /api/market-strip (Task 142)
 * Everything the dashboard's top strip + market cards need, all from our
 * own DB (no upstream calls):
 *   - topVolume: top 20 symbols by traded volume from the latest DPS
 *     board snapshot batch (fallback: latest EOD bar volumes).
 *   - indices: KSE-100 / KMI-30 / KSE-30 latest close + day change.
 *   - policyRate: latest SBP policy rate from MacroSeries.
 *   - kibor: latest KIBOR row if the macro feed has delivered one.
 *   - oil: Brent — no verified free feed wired yet, returns null and
 *     the UI hides the card (never show a made-up number).
 */
export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.dashboard");
  if (__g) return __g;
  try {
    // --- top by volume -------------------------------------------------
    let topVolume: any[] = [];
    let snapshotAt: string | null = null;
    const latestSnap = await db.intradaySnapshot.findFirst({
      orderBy: { ts: "desc" },
      select: { ts: true },
    });
    if (latestSnap) {
      snapshotAt = latestSnap.ts;
      const rows = await db.intradaySnapshot.findMany({
        where: { ts: latestSnap.ts, volume: { gt: 0 } },
        orderBy: { volume: "desc" },
        take: 20,
        select: { symbol: true, price: true, changePct: true, volume: true },
      });
      topVolume = rows.map((r) => ({
        symbol: r.symbol,
        price: r.price,
        changePct: r.changePct,
        volume: r.volume,
      }));
    }
    if (topVolume.length === 0) {
      const latestBar = await db.ohlcvBar.findFirst({
        orderBy: { date: "desc" },
        select: { date: true },
      });
      if (latestBar) {
        const rows = await db.ohlcvBar.findMany({
          where: { date: latestBar.date, volume: { gt: 0 } },
          orderBy: { volume: "desc" },
          take: 20,
          select: { symbol: true, close: true, volume: true },
        });
        topVolume = rows.map((r) => ({
          symbol: r.symbol,
          price: r.close,
          changePct: null,
          volume: r.volume,
        }));
        snapshotAt = latestBar.date;
      }
    }

    // --- indices --------------------------------------------------------
    const indexDefs = [
      { symbol: "KSE100", label: "KSE-100" },
      { symbol: "KMI30", label: "KMI-30 (Shariah)" },
      { symbol: "KSE30", label: "KSE-30" },
    ];
    const indices: any[] = [];
    for (const def of indexDefs) {
      const bars = await db.indexBar.findMany({
        where: { symbol: def.symbol },
        orderBy: { date: "desc" },
        take: 2,
        select: { date: true, close: true },
      });
      if (bars.length) {
        const [latest, prev] = bars;
        const changePct =
          prev && prev.close > 0
            ? ((latest.close - prev.close) / prev.close) * 100
            : null;
        indices.push({ ...def, close: latest.close, date: latest.date, changePct });
      }
    }

    // --- macro ----------------------------------------------------------
    const policy = await db.macroSeries.findFirst({
      where: { seriesId: "TS_GP_IR_SIRPR_AH.SBPOL0030" },
      orderBy: { date: "desc" },
      select: { date: true, value: true },
    });
    const kiborRow = await db.macroSeries.findFirst({
      where: { OR: [{ seriesId: { contains: "KIBOR" } }, { name: { contains: "KIBOR" } }] },
      orderBy: { date: "desc" },
      select: { date: true, value: true, name: true },
    });

    const now = new Date(
      new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" })
    );
    const day = now.getDay();
    const mins = now.getHours() * 60 + now.getMinutes();
    const marketOpen = day >= 1 && day <= 5 && mins >= 570 && mins < 930;

    return NextResponse.json({
      topVolume,
      snapshotAt,
      indices,
      policyRate: policy ? { value: policy.value, date: policy.date } : null,
      kibor: kiborRow ? { value: kiborRow.value, date: kiborRow.date, name: kiborRow.name } : null,
      oil: null,
      marketOpen,
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
