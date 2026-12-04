import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { resolveEffectivePermissions } from "@/lib/latent/access-control";
import { earnPoints } from "@/lib/latent/points";

/** Task 163 — the actor's first-ever alert (either kind) earns
 *  first_alert points. Call BEFORE creating the new alert. */
async function earnFirstAlertIfFirst(actorId: string): Promise<void> {
  const [priceCount, annCount] = await Promise.all([
    db.priceAlert.count({ where: { actorId } }),
    db.announcementAlert.count({ where: { actorId } }),
  ]);
  if (priceCount + annCount === 0) {
    await earnPoints(actorId, "first_alert", "first").catch(() => {});
  }
}

export const dynamic = "force-dynamic";

/**
 * Task 152 — /api/alerts: per-actor price alerts, announcement alerts
 * and in-app notifications.
 *
 * Identity is the actor id from src/lib/latent/actor.ts (signed-in
 * profile, or the open-mode local UUID sent as `x-local-user`). No
 * actor -> 401; every query is scoped to the caller's actorId, and
 * mutations only ever touch the caller's own rows.
 *
 * GET  -> { priceAlerts, announcementAlerts, notifications, unreadCount }
 * POST -> body.kind:
 *   "price"        { symbol, direction: "ABOVE"|"BELOW", targetPrice }
 *   "announcement" { symbol }            (duplicate pairs are ignored)
 *   "cancel"       { id }                (my PriceAlert -> CANCELLED)
 *   "read"         {}                    (all my notifications read)
 * Every successful POST returns the same payload shape as GET so the
 * client can re-render from one response.
 */

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;

function cleanSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  return SYMBOL_RE.test(s) ? s : null;
}

async function payload(actorId: string) {
  const [priceAlerts, announcementAlerts, notifications, unreadCount] = await Promise.all([
    db.priceAlert.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
    }),
    db.announcementAlert.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
    }),
    db.appNotification.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    db.appNotification.count({ where: { actorId, isRead: false } }),
  ]);
  return { priceAlerts, announcementAlerts, notifications, unreadCount };
}

export async function GET(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  return NextResponse.json(await payload(actorId));
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.kind !== "string") {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  // Task 153 — creating alerts is a Pro feature (tab.alerts on the plan).
  // Reading notifications/alerts stays open for every plan.
  if ((body.kind === "price" || body.kind === "announcement") && actorId.startsWith("profile:")) {
    const pid = actorId.slice("profile:".length);
    const acc = await db.profileAccess.findUnique({ where: { profileId: pid } });
    const perms = await resolveEffectivePermissions(pid, acc?.planKey ?? "BASIC");
    if (!perms.has("tab.alerts")) {
      return NextResponse.json(
        { error: "plan_locked", message: "Alerts Pro plan ka feature hai. Apna plan upgrade karein." },
        { status: 403 }
      );
    }
  }

  switch (body.kind) {
    case "price": {
      const symbol = cleanSymbol(body.symbol);
      const direction = body.direction === "ABOVE" || body.direction === "BELOW" ? body.direction : null;
      const targetPrice = typeof body.targetPrice === "number" ? body.targetPrice : Number(body.targetPrice);
      if (!symbol) return NextResponse.json({ error: "invalid_symbol" }, { status: 400 });
      if (!direction) return NextResponse.json({ error: "invalid_direction" }, { status: 400 });
      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        return NextResponse.json({ error: "invalid_target_price" }, { status: 400 });
      }
      await earnFirstAlertIfFirst(actorId);
      await db.priceAlert.create({
        data: { actorId, symbol, direction, targetPrice, status: "ACTIVE" },
      });
      return NextResponse.json(await payload(actorId));
    }

    case "announcement": {
      const symbol = cleanSymbol(body.symbol);
      if (!symbol) return NextResponse.json({ error: "invalid_symbol" }, { status: 400 });
      await earnFirstAlertIfFirst(actorId);
      // Unique (actorId, symbol): re-adding the same stock is a no-op.
      await db.announcementAlert.upsert({
        where: { actorId_symbol: { actorId, symbol } },
        create: { actorId, symbol },
        update: {},
      });
      return NextResponse.json(await payload(actorId));
    }

    case "cancel": {
      const id = typeof body.id === "string" ? body.id : null;
      if (!id) return NextResponse.json({ error: "invalid_id" }, { status: 400 });
      // Scoped by actorId: a caller can only cancel their own alert.
      await db.priceAlert.updateMany({
        where: { id, actorId },
        data: { status: "CANCELLED" },
      });
      return NextResponse.json(await payload(actorId));
    }

    case "read": {
      await db.appNotification.updateMany({
        where: { actorId, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json(await payload(actorId));
    }

    default:
      return NextResponse.json({ error: "unknown_kind" }, { status: 400 });
  }
}
