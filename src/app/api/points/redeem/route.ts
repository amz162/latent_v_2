import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActorId } from "@/lib/latent/actor";
import { getPointsConfig, REDEEM_OFFERS, type RedeemOffer } from "@/lib/latent/points-config";
import { getWalletState, spendPoints, LOCKABLE_TABS } from "@/lib/latent/points";
import { grantDays } from "@/lib/latent/invite";

export const dynamic = "force-dynamic";

/**
 * Task 163 — POST /api/points/redeem { offerKey, tabKey? }
 *
 * Spends points (price from points-config) and applies the effect:
 *   pro_day / pro_7day → RewardGrant trial days via invite.ts grantDays
 *     (milestone "points-<uuid>"), capped per PKT calendar month by
 *     points.redeem.pro_day_monthly_cap (counted from those grants).
 *   verdict_topup → spend row only; /api/stock-verdicts counts today's
 *     spend rows (ref prefix "verdict_topup") and adds +5 views each.
 *   tab_pass → PointsTabPass (+24h) for one LOCKABLE_TABS view; the
 *     permission resolver honors unexpired passes over a plan DENY.
 *   streak_freeze → a new unused PointsFreeze.
 *   league_extra_pick → rejected here; it is spent inside /api/league.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function pktMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}`;
}

function pktToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Pro days already granted FROM POINTS in the current PKT month. */
async function pointsProDaysThisMonth(actorId: string): Promise<number> {
  const monthStart = new Date(`${pktMonth()}-01T00:00:00+05:00`);
  const grants = await db.rewardGrant.findMany({
    where: { actorId, milestone: { startsWith: "points-" }, grantedAt: { gte: monthStart } },
    select: { days: true },
  });
  return grants.reduce((s, g) => s + g.days, 0);
}

export async function POST(req: NextRequest) {
  const actorId = await getActorId(req);
  if (!actorId) {
    return NextResponse.json({ error: "actor_required" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { offerKey?: unknown; tabKey?: unknown } | null;
  const offerKey = typeof body?.offerKey === "string" ? body.offerKey : "";
  if (!(REDEEM_OFFERS as readonly string[]).includes(offerKey)) {
    return NextResponse.json({ error: "unknown_offer" }, { status: 400 });
  }
  const offer = offerKey as RedeemOffer;

  if (offer === "league_extra_pick") {
    return NextResponse.json(
      { error: "redeem_in_league", message: "Ye offer League tab mein istemal hota hai." },
      { status: 400 },
    );
  }

  // --- validate offer-specific inputs BEFORE spending ---
  let tabDef: (typeof LOCKABLE_TABS)[number] | null = null;
  if (offer === "tab_pass") {
    const view = typeof body?.tabKey === "string" ? body.tabKey : "";
    tabDef = LOCKABLE_TABS.find((t) => t.view === view) ?? null;
    if (!tabDef) {
      return NextResponse.json({ error: "invalid_tab" }, { status: 400 });
    }
  }
  let grantDaysWanted = 0;
  if (offer === "pro_day" || offer === "pro_7day") {
    grantDaysWanted = offer === "pro_day" ? 1 : 7;
    const cfg = await getPointsConfig();
    const used = await pointsProDaysThisMonth(actorId);
    if (used + grantDaysWanted > cfg.proDayMonthlyCap) {
      return NextResponse.json(
        { error: "monthly_cap", message: "Is month ke points-wale Pro din mukammal ho gaye hain." },
        { status: 400 },
      );
    }
  }

  // --- spend ---
  const refSuffix =
    offer === "verdict_topup" ? `${pktToday()}:${crypto.randomUUID()}` : crypto.randomUUID();
  const spend = await spendPoints(actorId, offer, refSuffix);
  if (!spend.ok) {
    return NextResponse.json(
      { error: spend.error ?? "insufficient_points", balance: spend.balance, price: spend.price },
      { status: 400 },
    );
  }

  // --- apply effect ---
  let effect: Record<string, unknown> = {};
  if (offer === "pro_day" || offer === "pro_7day") {
    const grant = await grantDays(actorId, `points-${crypto.randomUUID()}`, grantDaysWanted);
    effect = { days: grantDaysWanted, expiresAt: grant?.expiresAt?.toISOString() ?? null };
  } else if (offer === "tab_pass" && tabDef) {
    const expiresAt = new Date(Date.now() + DAY_MS);
    await db.pointsTabPass.create({
      data: { actorId, tabKey: tabDef.permissionKey, expiresAt },
    });
    effect = { tab: tabDef.view, permissionKey: tabDef.permissionKey, expiresAt: expiresAt.toISOString() };
  } else if (offer === "streak_freeze") {
    await db.pointsFreeze.create({ data: { actorId } });
    effect = { freezesAdded: 1 };
  } else if (offer === "verdict_topup") {
    effect = { extraVerdictsToday: 5 };
  }

  const state = await getWalletState(actorId);
  return NextResponse.json({ ok: true, offer, spent: spend.price, effect, ...state });
}
