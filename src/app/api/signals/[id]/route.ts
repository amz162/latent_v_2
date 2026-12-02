import { NextResponse } from "next/server";
import { getDbSignalById } from "@/lib/latent/db-signals";
import { guardUser } from "@/lib/latent/access-control";

// Task 134 — resolves real prediction-store signal ids
// (sig_{SYMBOL}_{horizon}d_{cutoff}); the old mock ids no longer exist.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const __g = await guardUser(_req, "tab.signals_v2");
  if (__g) return __g;
  const { id } = await params;
  const signal = await getDbSignalById(id).catch(() => null);
  if (!signal) {
    return NextResponse.json({ error: "Signal not found" }, { status: 404 });
  }
  return NextResponse.json({ signal });
}
