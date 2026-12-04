import { NextRequest, NextResponse } from "next/server";
import { getActorId } from "@/lib/latent/actor";
import { getWalletState } from "@/lib/latent/points";

export const dynamic = "force-dynamic";

/**
 * Task 163 — points wallet.
 * GET /api/points → { balance, lifetimeEarned, level, freezes, offers,
 * lockableTabs, recent }. Redeeming lives at POST /api/points/redeem.
 */
export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  return NextResponse.json(await getWalletState(actorId));
}
