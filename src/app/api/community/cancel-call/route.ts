import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";

export const dynamic = "force-dynamic";

/**
 * Task 157 — cancel my own open trade call.
 *
 * POST /api/community/cancel-call { callId } — only the call's owner, and
 * only while it is still OPEN. A cancelled call scores no points either
 * way and the daemon scorer skips it (it only walks OPEN calls).
 */
export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const callId = typeof payload?.callId === "string" ? payload.callId : "";
  if (!callId) return NextResponse.json({ error: "callId_required" }, { status: 400 });

  const call = await db.tradeCall.findUnique({ where: { id: callId } });
  if (!call) return NextResponse.json({ error: "call_not_found" }, { status: 404 });
  if (call.actorId !== actorId) {
    return NextResponse.json({ error: "not_your_call" }, { status: 403 });
  }
  if (call.status !== "OPEN") {
    return NextResponse.json({ error: "call_not_open", status: call.status }, { status: 409 });
  }
  await db.tradeCall.update({ where: { id: callId }, data: { status: "CANCELLED" } });
  return NextResponse.json({ ok: true, status: "CANCELLED" });
}
