import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";

/**
 * GET /api/model-report/live-book (Task 147)
 *
 * Per-model summary of the LIVE paper book (ProspectivePaperTrade) —
 * the Task-112 report below it is a frozen-cohort document and does not
 * cover the models activated since (Tier-1, GoldenCross-7/30,
 * MLxGC-Filter). This endpoint reads the DB directly, so it is always
 * as current as the daemon's last lifecycle cycle.
 */
export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.model_report");
  if (__g) return __g;
  try {
    const [byState, wins] = await Promise.all([
      db.prospectivePaperTrade.groupBy({
        by: ["modelId", "state"],
        where: { isDemo: false },
        _count: true,
        _sum: { netPnl: true },
      }),
      db.prospectivePaperTrade.groupBy({
        by: ["modelId"],
        where: { isDemo: false, state: "closed", isWin: true },
        _count: true,
      }),
    ]);
    const winByModel = new Map(wins.map((w) => [w.modelId, w._count]));
    const models = new Map<string, any>();
    for (const r of byState) {
      const m = models.get(r.modelId) ?? {
        modelId: r.modelId, open: 0, pending: 0, closed: 0, skipped: 0, wins: 0, winRate: null, netPnlClosed: 0,
      };
      if (r.state === "open") m.open = r._count;
      else if (r.state === "pending_entry") m.pending = r._count;
      else if (r.state === "closed") {
        m.closed = r._count;
        m.netPnlClosed = Math.round((r._sum.netPnl ?? 0) * 100) / 100;
        m.wins = winByModel.get(r.modelId) ?? 0;
        m.winRate = m.closed > 0 ? Math.round((m.wins / m.closed) * 1000) / 10 : null;
      } else if (r.state === "skipped") m.skipped = r._count;
      models.set(r.modelId, m);
    }
    const rows = [...models.values()].sort((a, b) => b.closed - a.closed || b.open - a.open);
    const totals = rows.reduce(
      (a, m) => ({
        open: a.open + m.open, pending: a.pending + m.pending,
        closed: a.closed + m.closed, netPnlClosed: Math.round((a.netPnlClosed + m.netPnlClosed) * 100) / 100,
      }),
      { open: 0, pending: 0, closed: 0, netPnlClosed: 0 }
    );
    return NextResponse.json({ generatedAt: new Date().toISOString(), models: rows, totals });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message ?? e) }, { status: 500 });
  }
}
