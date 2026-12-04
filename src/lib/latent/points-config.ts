// Task 163 — admin-configurable points-economy knobs, stored in the
// PlatformSetting KV table (same pattern as pricing-config.ts). Every
// earn amount and redeem price in the app reads from here — routes
// never hard-code a number. Fail-safe: missing/malformed values fall
// back to the defaults below (the UX report's numbers), never throw.
import { db } from "@/lib/db";

/** Earn kinds whose amount is a single integer setting. */
export const EARN_KINDS = [
  "lesson_complete",
  "quiz",
  "league_pick",
  "league_top10",
  "community_call",
  "helpful_post",
  "invite_effective",
  "first_portfolio",
  "first_alert",
] as const;
export type EarnKind = (typeof EARN_KINDS)[number];

/** Redeem offers (league_extra_pick is spent inside /api/league). */
export const REDEEM_OFFERS = [
  "pro_day",
  "pro_7day",
  "verdict_topup",
  "tab_pass",
  "streak_freeze",
  "league_extra_pick",
] as const;
export type RedeemOffer = (typeof REDEEM_OFFERS)[number];

export const DEFAULT_EARN: Record<EarnKind, number> = {
  lesson_complete: 20,
  quiz: 10,
  league_pick: 5,
  league_top10: 100,
  community_call: 10,
  helpful_post: 10,
  invite_effective: 50,
  first_portfolio: 30,
  first_alert: 15,
};

export const DEFAULT_REDEEM: Record<RedeemOffer, number> = {
  pro_day: 300,
  pro_7day: 1800,
  verdict_topup: 60,
  tab_pass: 120,
  streak_freeze: 80,
  league_extra_pick: 150,
};

export const DEFAULT_CHECKIN_CYCLE = [5, 5, 10, 10, 15, 20, 30];
export const DEFAULT_PRO_DAY_MONTHLY_CAP = 10;

export const CHECKIN_CYCLE_KEY = "points.earn.checkin_cycle";
export const PRO_DAY_CAP_KEY = "points.redeem.pro_day_monthly_cap";
export const earnKey = (kind: string) => `points.earn.${kind}`;
export const redeemKey = (offer: string) => `points.redeem.${offer}`;

export interface PointsConfig {
  earn: Record<EarnKind, number>;
  checkinCycle: number[];
  redeem: Record<RedeemOffer, number>;
  proDayMonthlyCap: number;
}

function parseIntSetting(raw: string | undefined, fallback: number): number {
  if (raw == null) return fallback;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000) return v;
  } catch {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0 && n <= 1_000_000) return n;
  }
  return fallback;
}

export function parseCheckinCycle(raw: string | undefined): number[] {
  if (raw == null) return [...DEFAULT_CHECKIN_CYCLE];
  let parts: unknown = null;
  try {
    parts = JSON.parse(raw);
  } catch {
    parts = raw.split(",");
  }
  const arr = Array.isArray(parts)
    ? parts.map((x) => Number(x))
    : typeof parts === "string"
      ? parts.split(",").map((x) => Number(x))
      : [];
  if (
    arr.length >= 1 &&
    arr.length <= 14 &&
    arr.every((n) => Number.isInteger(n) && n > 0 && n <= 10_000)
  ) {
    return arr;
  }
  return [...DEFAULT_CHECKIN_CYCLE];
}

export async function getPointsConfig(): Promise<PointsConfig> {
  const cfg: PointsConfig = {
    earn: { ...DEFAULT_EARN },
    checkinCycle: [...DEFAULT_CHECKIN_CYCLE],
    redeem: { ...DEFAULT_REDEEM },
    proDayMonthlyCap: DEFAULT_PRO_DAY_MONTHLY_CAP,
  };
  try {
    const rows = await db.platformSetting.findMany({
      where: { key: { startsWith: "points." } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r.valueJson]));
    for (const kind of EARN_KINDS) {
      cfg.earn[kind] = parseIntSetting(byKey.get(earnKey(kind)), DEFAULT_EARN[kind]);
    }
    for (const offer of REDEEM_OFFERS) {
      cfg.redeem[offer] = parseIntSetting(byKey.get(redeemKey(offer)), DEFAULT_REDEEM[offer]);
    }
    cfg.proDayMonthlyCap = parseIntSetting(byKey.get(PRO_DAY_CAP_KEY), DEFAULT_PRO_DAY_MONTHLY_CAP);
    cfg.checkinCycle = parseCheckinCycle(byKey.get(CHECKIN_CYCLE_KEY));
  } catch {
    // DB failure → defaults (fail-safe, same policy as pricing-config)
  }
  return cfg;
}

async function setSetting(key: string, value: unknown, description: string, updatedBy: string): Promise<void> {
  const valueJson = JSON.stringify(value);
  await db.platformSetting.upsert({
    where: { key },
    create: { key, valueJson, description, updatedBy },
    update: { valueJson, updatedBy },
  });
}

export async function setEarnValue(kind: EarnKind, value: number, updatedBy: string): Promise<void> {
  await setSetting(earnKey(kind), value, `Points economy: earn amount for ${kind}.`, updatedBy);
}

export async function setCheckinCycle(cycle: number[], updatedBy: string): Promise<void> {
  await setSetting(CHECKIN_CYCLE_KEY, cycle.join(","), "Points economy: daily check-in cycle points (comma list, repeats).", updatedBy);
}

export async function setRedeemValue(offer: RedeemOffer | "pro_day_monthly_cap", value: number, updatedBy: string): Promise<void> {
  if (offer === "pro_day_monthly_cap") {
    await setSetting(PRO_DAY_CAP_KEY, value, "Points economy: max Pro days per month redeemable with points.", updatedBy);
    return;
  }
  await setSetting(redeemKey(offer), value, `Points economy: redeem price for ${offer}.`, updatedBy);
}

export function isValidPointsValue(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000;
}

export function isValidCheckinCycle(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length >= 1 &&
    v.length <= 14 &&
    v.every((n) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 10_000)
  );
}
