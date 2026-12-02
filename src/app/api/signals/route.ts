import { NextResponse } from "next/server";
import { buildDbSignals } from "@/lib/latent/db-signals";
import { guardUser } from "@/lib/latent/access-control";

// Task 134 — previously this endpoint served hardcoded MOCK_SIGNALS. It
// now serves real signals aggregated from the prospective prediction
// store (latest cutoff, BUY votes across the 5 classical models, ATR-14
// risk levels). See src/lib/latent/db-signals.ts.
export async function GET(req: Request) {
  const __g = await guardUser(req, "tab.signals_v2");
  if (__g) return __g;
  try {
    const signals = await buildDbSignals(50);
    return NextResponse.json({
      signals,
      source: "prediction_store",
      count: signals.length,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to build signals", detail: String((e as Error)?.message ?? e) },
      { status: 500 }
    );
  }
}
