import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { earnPoints } from "@/lib/latent/points";
import {
  buildPortfolioPlan,
  draftModelPlan,
  finalizeModelPlan,
  modelPlanSectorNames,
  suggestForHolding,
  type ConsensusCounts,
  type ModelPlan,
} from "@/lib/latent/portfolio-advice";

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
 *
 * Task 159 adds, per holding: sector + a rule-based suggestion
 * (HOLD / AVERAGE / ADD / REDUCE / SELL), and at the top level a sector
 * weight profile + a target-allocation plan — all computed by
 * lib/latent/portfolio-advice.ts from the same numbers above.
 *
 * Task 160 adds `modelPlan`: an interest-based model portfolio — sector
 * targets from the interest profile, stocks picked per sector by model
 * consensus + dividend yield (same lib, two-phase draft/finalize).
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

type ConsRow = { symbol: string; signal: string; _count: { _all: number } };

/** BUY/SELL/HOLD counts per symbol from PredictionHistory groupBy rows,
 *  with the majority signal (ties resolve to HOLD, then BUY). */
function buildConsensusMap(rows: ConsRow[]): Map<string, ConsensusCounts> {
  const map = new Map<string, ConsensusCounts>();
  for (const r of rows) {
    const c = map.get(r.symbol) ?? { BUY: 0, SELL: 0, HOLD: 0, majority: null };
    if (r.signal === "BUY" || r.signal === "SELL" || r.signal === "HOLD") {
      c[r.signal as "BUY" | "SELL" | "HOLD"] += r._count._all;
    }
    map.set(r.symbol, c);
  }
  for (const c of map.values()) {
    const total = c.BUY + c.SELL + c.HOLD;
    if (total > 0) {
      const max = Math.max(c.BUY, c.SELL, c.HOLD);
      c.majority = c.HOLD === max ? "HOLD" : c.BUY === max ? "BUY" : "SELL";
    }
  }
  return map;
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
        sectors: [],
        plan: [],
        modelPlan: null,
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

    const [payouts, listedSectors, fundamentalSectors, consensusRows] = await Promise.all([
      db.dividendPayout.findMany({
        where: { symbol: { in: symbols }, announcedDate: { gte: since365 } },
        select: { symbol: true, announcement: true },
      }),
      db.listedSymbol.findMany({
        where: { symbol: { in: symbols } },
        select: { symbol: true, sector: true },
      }),
      db.companyFundamental.findMany({
        where: { symbol: { in: symbols } },
        select: { symbol: true, sector: true },
      }),
      cutoff
        ? db.predictionHistory.groupBy({
            by: ["symbol", "signal"],
            where: { dataCutoff: cutoff, horizon: 21, symbol: { in: symbols } },
            _count: { _all: true },
          })
        : Promise.resolve([] as { symbol: string; signal: string; _count: { _all: number } }[]),
    ]);

    // Sector per symbol: ListedSymbol is the master list; CompanyFundamental
    // fills any gaps. "" when neither knows the symbol.
    const sectorBySymbol = new Map<string, string>();
    for (const r of fundamentalSectors) {
      if (r.sector) sectorBySymbol.set(r.symbol, r.sector);
    }
    for (const r of listedSectors) {
      if (r.sector) sectorBySymbol.set(r.symbol, r.sector);
    }

    const cashBySymbol = new Map<string, number>();
    for (const p of payouts) {
      const cash = cashPerShare(p.announcement);
      if (cash > 0) cashBySymbol.set(p.symbol, (cashBySymbol.get(p.symbol) ?? 0) + cash);
    }

    const consBySymbol = buildConsensusMap(consensusRows);

    const enriched = await Promise.all(
      holdings.map(async (h) => {
        const price = await latestPrice(h.symbol);
        const marketValue = price != null ? h.qty * price : null;
        const cost = h.qty * h.avgPrice;
        const pnl = marketValue != null ? marketValue - cost : null;
        const cash = cashBySymbol.get(h.symbol) ?? 0;
        return {
          symbol: h.symbol,
          sector: sectorBySymbol.get(h.symbol) ?? "",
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

    // Task 159 — per-holding suggestion + sector profile + target plan.
    // Deterministic rules live in lib/latent/portfolio-advice.ts.
    const withAdvice = enriched.map((h) => ({
      ...h,
      suggestion: suggestForHolding({
        weightPct: h.weightPct,
        pnlPct: h.pnlPct,
        dividendYieldPct: h.dividendYieldPct,
        majority: h.consensus.majority,
      }),
    }));
    const { sectors, plan } = buildPortfolioPlan(
      withAdvice.map((h) => ({
        symbol: h.symbol,
        sector: h.sector,
        weightPct: h.weightPct,
        pnlPct: h.pnlPct,
        dividendYieldPct: h.dividendYieldPct,
        majority: h.consensus.majority,
        suggestion: h.suggestion,
      })),
      totalValue
    );

    // Task 160 — interest-based MODEL PLAN. Sector targets come from the
    // interest profile above; the picks are ListedSymbol names in those
    // sectors ranked by model consensus at the same cutoff, with the
    // dividend-yield bonus applied on the shortlist (<= 2 per sector).
    // All math lives in lib/latent/portfolio-advice.ts.
    let modelPlan: ModelPlan | null = null;
    const mpSectorNames = modelPlanSectorNames(sectors);
    if (mpSectorNames.length > 0) {
      const listed = await db.listedSymbol.findMany({
        where: { sector: { in: mpSectorNames } },
        select: { symbol: true, sector: true },
      });
      const candSymbols = [...new Set(listed.map((r) => r.symbol))];
      if (candSymbols.length > 0) {
        const candConsRows = cutoff
          ? await db.predictionHistory.groupBy({
              by: ["symbol", "signal"],
              where: { dataCutoff: cutoff, horizon: 21, symbol: { in: candSymbols } },
              _count: { _all: true },
            })
          : ([] as ConsRow[]);
        const candCons = buildConsensusMap(candConsRows);
        const candidatesBySector: Record<string, { symbol: string; consensus: ConsensusCounts | null }[]> = {};
        for (const r of listed) {
          (candidatesBySector[r.sector] ??= []).push({
            symbol: r.symbol,
            consensus: candCons.get(r.symbol) ?? null,
          });
        }
        const draft = draftModelPlan(sectors, candidatesBySector);
        if (draft) {
          // Yields only for the shortlist (<= 8 symbols): same trailing
          // 365d "(D)" payout logic as the holdings above.
          const shortSymbols = draft.shortlist.map((x) => x.symbol);
          const mpPayouts = await db.dividendPayout.findMany({
            where: { symbol: { in: shortSymbols }, announcedDate: { gte: since365 } },
            select: { symbol: true, announcement: true },
          });
          const mpCash = new Map<string, number>();
          for (const p of mpPayouts) {
            const cash = cashPerShare(p.announcement);
            if (cash > 0) mpCash.set(p.symbol, (mpCash.get(p.symbol) ?? 0) + cash);
          }
          const yields: Record<string, number | null> = {};
          await Promise.all(
            shortSymbols.map(async (sym) => {
              const price = await latestPrice(sym);
              const cash = mpCash.get(sym) ?? 0;
              yields[sym] = price != null && price > 0 ? +((cash / price) * 100).toFixed(2) : null;
            })
          );
          modelPlan = finalizeModelPlan(draft, yields);
        }
      }
    }

    return NextResponse.json({
      holdings: withAdvice,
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
      sectors,
      plan,
      modelPlan,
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
    // Task 163 — was this the actor's very first holding? (count BEFORE
    // the upsert; the earn itself is idempotent on ref "first").
    const holdingsBefore = await db.userHolding.count({ where: { actorId } });
    const row = await db.userHolding.upsert({
      where: { actorId_symbol: { actorId, symbol } },
      create: { actorId, symbol, qty, avgPrice },
      update: { qty, avgPrice },
    });
    if (holdingsBefore === 0) {
      await earnPoints(actorId, "first_portfolio", "first").catch(() => {});
    }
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
