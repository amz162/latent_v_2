import { NextResponse } from "next/server";
import { guardUser } from "@/lib/latent/access-control";
import { db } from "@/lib/db";
import { latestSnapshot } from "@/lib/latent/intraday-path";

// Task 164 — SOURCE FIX. This route used to fetch the dead third-party
// provider (psxdata-api.fastapicloud.dev) directly, so it returned
// 404/502 for every symbol and the AI Model Signals / Portfolio tabs'
// live-price widgets always failed. It now serves the platform's own
// feed: the daemon's DPS board snapshots (IntradaySnapshot, ~15-min
// delayed exchange feed), falling back to the latest EOD close.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const __g = await guardUser(req, "feature.market_data");
  if (__g) return __g;
  const url = new URL(req.url);
  const sym = (url.searchParams.get("symbol") || "KSE100").toUpperCase();

  const snap = await latestSnapshot(db, sym).catch(() => null);
  if (snap && typeof snap.price === "number" && snap.price > 0) {
    return NextResponse.json({
      symbol: sym,
      price: snap.price,
      close: snap.price,
      ldcp: snap.ldcp ?? null,
      changePct: snap.changePct ?? null,
      retrievedAt: snap.ts,
      mode: "delayed",
      source: "dps_board_snapshot",
    });
  }

  const lastBar = await db.ohlcvBar
    .findFirst({ where: { symbol: sym }, orderBy: { date: "desc" }, select: { close: true, date: true } })
    .catch(() => null);
  if (lastBar?.close) {
    return NextResponse.json({
      symbol: sym,
      price: lastBar.close,
      close: lastBar.close,
      retrievedAt: `${lastBar.date}T15:30:00+05:00`,
      mode: "eod",
      source: "ohlcv_bar",
    });
  }

  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
