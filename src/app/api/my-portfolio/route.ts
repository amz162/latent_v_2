import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 152 — "Mera Portfolio Check" data API.
 *
 * Per-actor holdings (UserHolding, keyed by the Task 152 actor id —
 * profile:<id> for signed-in users, local:<uuid> for open-mode
 * visitors). GET enriches every holding with the latest price, P&L,
 * portfolio weight, trailing-365d dividend yield and the models'
 * consensus at the latest complete prediction cutoff. POST upserts a
 * holding, DELETE removes one. Nothing here is advice — it is the
 * user's own numbers plus the same model counts shown in AI Verdicts.
 */

async function latestPrice(symbol: string): Promise<number | null> {
  const snap = await db.intradaySnapshot.findFirst({
    where: { symbol },
    orderBy: { ts: "desc" },
    select: { price: true },
  });
  if (snap?.price) return snap.price;
  const bar = await db.ohlcvBar.findFirst({
    where: { symbol },
    orderBy: { date: "desc" },
    select: { close: true },
  });
  return bar?.close ?? null;
}

/** Cash per share (Rs) from a DividendPayout announcement like
 *  "50% (i) (D)" — % of par, par = Rs 10. Only "(D)" rows are cash
 *  dividends (bonus/rights announcements carry no cash/share). */
function cashPerShare(announcement: string): number {
  if (!announcement.includes("(D)")) return 0;
  const m = announcement.match(/([\d.]+)\s*%/);
  if (!m) return 0;
  const pct = Number(m[1]);
  return Number.isFinite(pct) ? (pct / 100) * 10 : 0;
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor identity required" }, { status: 401 });
  }
  try {
    const holdings = await db.userHolding.findMany({
      where: { actorId },
      orderBy: { symbol: "asc" },
    });
    if (holdings.length === 0) {
      return NextResponse.json({
        holdings: [],
        summary: { totalValue: 0, totalCost: 0, totalPnl: 0, totalPnlPct: 0, holdingCount: 0, topSymbol: null, topWeightPct: 0 },
        cutoff: null,
      });
    }
    const symbols = holdings.map((h) => h.symbol);

    // Latest complete prediction cutoff (same guard as stock-verdicts:
    // a cutoff only counts once its run has > 1000 rows).
    const cutoffRows = await db.$queryRaw<{ dataCutoff: string; c: bigint }[]>`
      SELECT dataCutoff, COUNT(*) AS c FROM PredictionHistory
      WHERE dataCutoff IS NOT NULL GROUP BY dataCutoff
      HAVING COUNT(*) > 1000 ORDER BY dataCutoff DESC LIMIT 1`;
    const cutoff = cutoffRows[0]?.dataCutoff ?? null;

    const since365 = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);

    const [payouts, consensusRows] = await Promise.all([
      db.dividendPayout.findMany({
        where: { symbol: { in: symbols }, announcedDate: { gte: since365 } },
        select: { symbol: true, announcement: true },
      }),
      cutoff
        ? db.predictionHistory.groupBy({
            by: ["symbol", "signal"],
            where: { dataCutoff: cutoff, horizon: 21, symbol: { in: symbols } },
            _count: { _all: true },
          })
        : Promise.resolve([] as { symbol: string; signal: string; _count: { _all: number } }[]),
    ]);

    const cashBySymbol = new Map<string, number>();
    for (const p of payouts) {
      const cash = cashPerShare(p.announcement);
      if (cash > 0) cashBySymbol.set(p.symbol, (cashBySymbol.get(p.symbol) ?? 0) + cash);
    }

    type Cons = { BUY: number; SELL: number; HOLD: number; majority: string | null };
    const consBySymbol = new Map<string, Cons>();
    for (const r of consensusRows) {
      const c = consBySymbol.get(r.symbol) ?? { BUY: 0, SELL: 0, HOLD: 0, majority: null };
      if (r.signal === "BUY" || r.signal === "SELL" || r.signal === "HOLD") {
        c[r.signal as "BUY" | "SELL" | "HOLD"] += r._count._all;
      }
      consBySymbol.set(r.symbol, c);
    }
    for (const c of consBySymbol.values()) {
      const total = c.BUY + c.SELL + c.HOLD;
      if (total > 0) {
        const max = Math.max(c.BUY, c.SELL, c.HOLD);
        c.majority = c.HOLD === max ? "HOLD" : c.BUY === max ? "BUY" : "SELL";
      }
    }

    const enriched = await Promise.all(
      holdings.map(async (h) => {
        const price = await latestPrice(h.symbol);
        const marketValue = price != null ? h.qty * price : null;
        const cost = h.qty * h.avgPrice;
        const pnl = marketValue != null ? marketValue - cost : null;
        const cash = cashBySymbol.get(h.symbol) ?? 0;
        return {
          symbol: h.symbol,
          qty: h.qty,
          avgPrice: h.avgPrice,
          latestPrice: price,
          marketValue,
          cost,
          pnl,
          pnlPct: pnl != null && cost > 0 ? +((pnl / cost) * 100).toFixed(2) : null,
          weightPct: 0, // filled below, once the total is known
          dividendYieldPct: price != null && price > 0 ? +((cash / price) * 100).toFixed(2) : null,
          consensus: consBySymbol.get(h.symbol) ?? { BUY: 0, SELL: 0, HOLD: 0, majority: null },
        };
      })
    );

    const totalValue = enriched.reduce((a, h) => a + (h.marketValue ?? 0), 0);
    const totalCost = enriched.reduce((a, h) => a + h.cost, 0);
    let topSymbol: string | null = null;
    let topWeightPct = 0;
    for (const h of enriched) {
      h.weightPct = totalValue > 0 && h.marketValue != null ? +(((h.marketValue / totalValue) * 100)).toFixed(2) : 0;
      if (h.weightPct > topWeightPct) {
        topWeightPct = h.weightPct;
        topSymbol = h.symbol;
      }
    }
    const totalPnl = totalValue - totalCost;

    return NextResponse.json({
      holdings: enriched,
      summary: {
        totalValue: +totalValue.toFixed(2),
        totalCost: +totalCost.toFixed(2),
        totalPnl: +totalPnl.toFixed(2),
        totalPnlPct: totalCost > 0 ? +((totalPnl / totalCost) * 100).toFixed(2) : 0,
        holdingCount: enriched.length,
        topSymbol,
        topWeightPct,
      },
      cutoff,
    });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor identity required" }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => null);
    const symbol = String(body?.symbol ?? "").toUpperCase().trim();
    const qty = Number(body?.qty);
    const avgPrice = Number(body?.avgPrice);
    if (!symbol || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(avgPrice) || avgPrice <= 0) {
      return NextResponse.json(
        { error: "symbol, qty (> 0) aur avgPrice (> 0) zaroori hain" },
        { status: 400 }
      );
    }
    const row = await db.userHolding.upsert({
      where: { actorId_symbol: { actorId, symbol } },
      create: { actorId, symbol, qty, avgPrice },
      update: { qty, avgPrice },
    });
    return NextResponse.json({ ok: true, holding: { symbol: row.symbol, qty: row.qty, avgPrice: row.avgPrice } });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor identity required" }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => null);
    const symbol = String(body?.symbol ?? "").toUpperCase().trim();
    if (!symbol) {
      return NextResponse.json({ error: "symbol zaroori hai" }, { status: 400 });
    }
    await db.userHolding.deleteMany({ where: { actorId, symbol } });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
