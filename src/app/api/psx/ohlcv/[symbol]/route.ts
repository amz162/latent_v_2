import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getHistorical } from "@/lib/latent/psxClient";
import { guardUser } from "@/lib/latent/access-control";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// OHLCV route (Task 164 label fix): getHistorical is DB-FIRST since
// Task 133 — it serves OhlcvBar (kept current by the self-hosted Lens/DPS
// feed) and only asks the upstream provider for range edges the DB does
// not cover, with DB rows winning overlaps. The response source label now
// says so; it previously claimed "psxdata-api (live)".
function toEpochMs(date: unknown): number {
  if (typeof date === "number" && !isNaN(date)) return date;
  if (typeof date === "string") {
    const t = Date.parse(date);
    if (!isNaN(t)) return t;
  }
  return NaN;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const __g = await guardUser(_req, "feature.market_data");
  if (__g) return __g;
  const { symbol } = await params;
  const sym = symbol.toUpperCase().replace(/XD$/, "");
  const start = Date.now();

  // 1. DB-first history via psxClient (provider only for uncovered edges)
  try {
    const hist = await getHistorical(sym);
    if (hist && hist.length > 0) {
      const ohlcv = hist
        .map((d: any) => ({
          date: toEpochMs(d.date),
          open: Number(d.open),
          high: Number(d.high),
          low: Number(d.low),
          close: Number(d.close),
          volume: Number(d.volume || 0),
        }))
        .filter((x) => !isNaN(x.date) && !isNaN(x.close))
        .sort((a, b) => a.date - b.date);

      if (ohlcv.length > 0) {
        // Opportunistically backfill new bars to the DB (fire-and-forget)
        void (async () => {
          try {
            const latest = await db.ohlcvBar.findFirst({
              where: { symbol: sym },
              orderBy: { date: "desc" },
              select: { date: true },
            });
            const newBars = latest
              ? hist.filter((b: any) => b.date > latest.date)
              : hist;
            for (const b of newBars) {
              try {
                await db.ohlcvBar.upsert({
                  where: { symbol_date: { symbol: sym, date: b.date } },
                  create: {
                    symbol: sym, date: b.date,
                    open: Number(b.open), high: Number(b.high),
                    low: Number(b.low), close: Number(b.close),
                    volume: Number(b.volume || 0), source: "psxdata",
                  },
                  update: {},
                });
              } catch {}
            }
          } catch {}
        })();

        return NextResponse.json({
          symbol: sym,
          source: "db (ohlcv bars, provider edge-fill)",
          rowsCount: ohlcv.length,
          firstDate: ohlcv[0].date,
          lastDate: ohlcv[ohlcv.length - 1].date,
          ohlcv,
          latencyMs: Date.now() - start,
          cached: false,
        });
      }
    }
  } catch {}

  // 2. Direct DB fallback — only if the psxClient path failed
  try {
    const rows = await db.ohlcvBar.findMany({
      where: { symbol: sym },
      orderBy: { date: "asc" },
      take: 6000,
    });
    if (rows.length > 0) {
      const ohlcv = rows.map((r) => ({
        date: toEpochMs(r.date),
        open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume,
      }));
      return NextResponse.json({
        symbol: sym,
        source: "db (ohlcv bars)",
        rowsCount: ohlcv.length,
        firstDate: ohlcv[0].date,
        lastDate: ohlcv[ohlcv.length - 1].date,
        ohlcv,
        latencyMs: Date.now() - start,
        cached: true,
      });
    }
  } catch {}

  return NextResponse.json(
    { error: `No OHLCV data for ${sym}`, symbol: sym },
    { status: 404 }
  );
}
