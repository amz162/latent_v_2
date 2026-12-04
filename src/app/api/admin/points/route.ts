// Task 163 — admin control over the points economy: every earn amount
// and redeem price is editable here (PlatformSetting-backed, see
// points-config.ts), plus a manual adjust (credit/debit any actor with
// a note) and a cross-user recent-activity feed. Gated exactly like
// /api/admin/plans (requireAdmin + same-origin + audit).
import { NextRequest, NextResponse } from "next/server";
import {
  requireAdmin, assertSameOrigin, audit, authErrorResponse,
} from "@/lib/latent/access-control";
import { db } from "@/lib/db";
import {
  getPointsConfig,
  setEarnValue,
  setRedeemValue,
  setCheckinCycle,
  isValidPointsValue,
  isValidCheckinCycle,
  EARN_KINDS,
  REDEEM_OFFERS,
  CHECKIN_CYCLE_KEY,
  PRO_DAY_CAP_KEY,
  earnKey,
  redeemKey,
  type EarnKind,
  type RedeemOffer,
} from "@/lib/latent/points-config";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const [config, recent] = await Promise.all([
      getPointsConfig(),
      db.pointsLedger.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return NextResponse.json({
      config,
      recent: recent.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        delta: r.delta,
        kind: r.kind,
        ref: r.ref,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    return authErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdmin(req);
    assertSameOrigin(req);
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "set_earn") {
      const kind = String(body.kind ?? "");
      if (!(EARN_KINDS as readonly string[]).includes(kind)) {
        return NextResponse.json({ ok: false, error: "unknown_earn_kind" }, { status: 400 });
      }
      if (!isValidPointsValue(body.value)) {
        return NextResponse.json({ ok: false, error: "invalid_value" }, { status: 400 });
      }
      const value = body.value as number;
      await setEarnValue(kind as EarnKind, value, admin.adminId);
      await audit({
        actorType: "admin", actorId: admin.adminId, action: "points.earn_updated",
        targetType: "setting", targetId: earnKey(kind),
        after: { kind, value }, correlationId: admin.correlationId, route: "/api/admin/points",
      });
      return NextResponse.json({ ok: true, config: await getPointsConfig() });
    }

    if (action === "set_checkin_cycle") {
      // Accepts an array of numbers or a comma string ("5,5,10,...").
      let cycle: unknown = body.value;
      if (typeof cycle === "string") cycle = cycle.split(",").map((x) => Number(x.trim()));
      if (!isValidCheckinCycle(cycle)) {
        return NextResponse.json({ ok: false, error: "invalid_cycle" }, { status: 400 });
      }
      await setCheckinCycle(cycle as number[], admin.adminId);
      await audit({
        actorType: "admin", actorId: admin.adminId, action: "points.checkin_cycle_updated",
        targetType: "setting", targetId: CHECKIN_CYCLE_KEY,
        after: { cycle }, correlationId: admin.correlationId, route: "/api/admin/points",
      });
      return NextResponse.json({ ok: true, config: await getPointsConfig() });
    }

    if (action === "set_redeem") {
      const offerKey = String(body.offerKey ?? "");
      const isCap = offerKey === "pro_day_monthly_cap";
      if (!isCap && !(REDEEM_OFFERS as readonly string[]).includes(offerKey)) {
        return NextResponse.json({ ok: false, error: "unknown_offer" }, { status: 400 });
      }
      if (!isValidPointsValue(body.value)) {
        return NextResponse.json({ ok: false, error: "invalid_value" }, { status: 400 });
      }
      const value = body.value as number;
      await setRedeemValue(offerKey as RedeemOffer | "pro_day_monthly_cap", value, admin.adminId);
      await audit({
        actorType: "admin", actorId: admin.adminId, action: "points.redeem_updated",
        targetType: "setting", targetId: isCap ? PRO_DAY_CAP_KEY : redeemKey(offerKey),
        after: { offerKey, value }, correlationId: admin.correlationId, route: "/api/admin/points",
      });
      return NextResponse.json({ ok: true, config: await getPointsConfig() });
    }

    if (action === "adjust") {
      const actorId = typeof body.actorId === "string" ? body.actorId.trim() : "";
      const delta = body.delta;
      const note = typeof body.note === "string" ? body.note.slice(0, 200) : null;
      if (!actorId || typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) {
        return NextResponse.json({ ok: false, error: "invalid_adjust" }, { status: 400 });
      }
      const row = await db.pointsLedger.create({
        data: { actorId, delta, kind: "admin_adjust", note },
      });
      await audit({
        actorType: "admin", actorId: admin.adminId, action: "points.adjusted",
        targetType: "user", targetId: actorId,
        after: { delta, note, ledgerId: row.id },
        correlationId: admin.correlationId, route: "/api/admin/points",
      });
      return NextResponse.json({ ok: true, id: row.id });
    }

    return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
  } catch (e) {
    return authErrorResponse(e);
  }
}
