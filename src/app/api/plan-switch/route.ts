// Task 153 — operator plan switch for TESTING the subscription tiers.
// Sets the caller's own plan (in open-access mode that is the shared
// kiosk identity every visitor uses, so the whole platform immediately
// reflects the chosen tier). Also used by the admin panel's switch card
// (admin callers target the kiosk profile). Deliberately gated: outside
// open-access mode only admins may call it — once paid subscriptions go
// live, plan changes must come from the payment flow / admin panel, not
// from users switching themselves.
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext, audit } from "@/lib/latent/access-control";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const PLANS = ["BASIC", "STANDARD", "PREMIUM"];

export async function POST(req: NextRequest) {
  const ctx = await getAuthContext(req).catch(() => null);
  const openMode = process.env.OPEN_ACCESS_MODE === "true";
  if (!ctx || (ctx.kind !== "admin" && !openMode)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { planKey?: string } | null;
  const planKey = body?.planKey ?? "";
  if (!PLANS.includes(planKey)) {
    return NextResponse.json({ error: "invalid_plan" }, { status: 400 });
  }
  let profileId: string | null = ctx.kind === "user" ? ctx.profileId : null;
  if (!profileId) {
    const kiosk = await db.betaProfile.findFirst({ where: { accessVia: "open_access" } });
    profileId = kiosk?.id ?? null;
  }
  if (!profileId) return NextResponse.json({ error: "no_profile" }, { status: 404 });

  const before = await db.profileAccess.findUnique({ where: { profileId } });
  await db.profileAccess.upsert({
    where: { profileId },
    create: { profileId, planKey },
    update: { planKey },
  });
  await audit({
    actorType: ctx.kind === "admin" ? "admin" : "user",
    actorId: ctx.kind === "admin" ? ctx.adminId : profileId,
    action: "user.plan_changed",
    targetType: "user",
    targetId: profileId,
    before: { planKey: before?.planKey ?? null },
    after: { planKey, via: "plan-switch" },
  }).catch(() => {});
  return NextResponse.json({ ok: true, planKey });
}
