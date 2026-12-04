// Task 163 — points economy engine.
//
// One wallet per actor (the Task 152 actor id). Two sources feed it:
//   - DailyCheckIn rows (the Task 162 streak record) — their `points`
//     ARE spendable balance.
//   - PointsLedger rows — every other earn/spend/adjust. Check-ins also
//     mirror a kind="checkin" ledger row so the activity feed is one
//     list, but those mirror rows are DISPLAY-ONLY: balance/lifetime
//     sums exclude kind="checkin" so check-in points count exactly
//     once (via DailyCheckIn).
//
//   balance        = sum(DailyCheckIn.points) + sum(ledger.delta, kind != "checkin")
//   lifetimeEarned = sum(DailyCheckIn.points) + sum(positive ledger.delta, kind != "checkin")
//
// All amounts come from points-config.ts (admin-editable PlatformSetting
// values with report defaults) — never hard-coded at call sites.
import { db } from "@/lib/db";
import {
  getPointsConfig,
  REDEEM_OFFERS,
  type EarnKind,
  type RedeemOffer,
} from "@/lib/latent/points-config";

export const LEVELS = [
  { name: "Starter", threshold: 0 },
  { name: "Bronze", threshold: 500 },
  { name: "Silver", threshold: 2000 },
  { name: "Gold", threshold: 5000 },
  { name: "Diamond", threshold: 15000 },
] as const;

export interface LevelInfo {
  name: string;
  threshold: number;
  nextName: string | null;
  nextThreshold: number | null;
  progressPct: number;
}

export function levelForLifetime(lifetime: number): LevelInfo {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (lifetime >= LEVELS[i].threshold) idx = i;
  }
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1] ?? null;
  const progressPct = next
    ? Math.min(100, Math.round(((lifetime - cur.threshold) / (next.threshold - cur.threshold)) * 100))
    : 100;
  return {
    name: cur.name,
    threshold: cur.threshold,
    nextName: next ? next.name : null,
    nextThreshold: next ? next.threshold : null,
    progressPct,
  };
}

async function ledgerSums(actorId: string): Promise<{ delta: number; positive: number }> {
  const rows = await db.pointsLedger.findMany({
    where: { actorId, kind: { not: "checkin" } },
    select: { delta: true },
  });
  let delta = 0;
  let positive = 0;
  for (const r of rows) {
    delta += r.delta;
    if (r.delta > 0) positive += r.delta;
  }
  return { delta, positive };
}

async function checkinSum(actorId: string): Promise<number> {
  const agg = await db.dailyCheckIn.aggregate({
    where: { actorId },
    _sum: { points: true },
  });
  return agg._sum.points ?? 0;
}

export async function getBalance(actorId: string): Promise<number> {
  const [ci, led] = await Promise.all([checkinSum(actorId), ledgerSums(actorId)]);
  return ci + led.delta;
}

export async function getLifetimeEarned(actorId: string): Promise<number> {
  const [ci, led] = await Promise.all([checkinSum(actorId), ledgerSums(actorId)]);
  return ci + led.positive;
}

/**
 * Credit points. `amount` defaults to the configured earn value for the
 * kind. Idempotent when `ref` is given: a second call with the same
 * (actorId, kind, ref) writes nothing and reports earned:false.
 */
export async function earnPoints(
  actorId: string,
  kind: EarnKind | "checkin",
  ref?: string | null,
  amount?: number,
): Promise<{ earned: boolean; amount: number }> {
  let value = amount;
  if (value == null) {
    if (kind === "checkin") return { earned: false, amount: 0 }; // check-in amount comes from the cycle, passed explicitly
    const cfg = await getPointsConfig();
    value = cfg.earn[kind as EarnKind] ?? 0;
  }
  if (!Number.isInteger(value) || value <= 0) return { earned: false, amount: 0 };
  if (ref) {
    const existing = await db.pointsLedger.findFirst({
      where: { actorId, kind, ref },
      select: { id: true },
    });
    if (existing) return { earned: false, amount: 0 };
  }
  try {
    await db.pointsLedger.create({
      data: { actorId, delta: value, kind, ref: ref ?? null },
    });
    return { earned: true, amount: value };
  } catch {
    return { earned: false, amount: 0 };
  }
}

/**
 * Debit points for a redeem offer. Price comes from config. Writes a
 * kind="spend" row with ref "<offer>:<suffix>" so consumers (e.g. the
 * verdict top-up counter) can find today's spends by prefix.
 */
export async function spendPoints(
  actorId: string,
  offerKey: RedeemOffer,
  refSuffix?: string,
): Promise<{ ok: boolean; price: number; balance: number; error?: string }> {
  const cfg = await getPointsConfig();
  const price = cfg.redeem[offerKey];
  const balance = await getBalance(actorId);
  if (balance < price) {
    return { ok: false, price, balance, error: "insufficient_points" };
  }
  const ref = `${offerKey}:${refSuffix ?? crypto.randomUUID()}`;
  await db.pointsLedger.create({
    data: { actorId, delta: -price, kind: "spend", ref },
  });
  return { ok: true, price, balance: balance - price };
}

export interface ActivityEntry {
  kind: string;
  delta: number;
  ref: string | null;
  note: string | null;
  createdAt: string;
}

/** Last `take` wallet movements: ledger rows merged with any check-ins
 *  that predate the ledger mirror (older DailyCheckIn rows have no
 *  kind="checkin" ledger twin — those are folded in by day). */
export async function getRecentActivity(actorId: string, take = 10): Promise<ActivityEntry[]> {
  const [ledger, checkins] = await Promise.all([
    db.pointsLedger.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
      take: take * 2,
    }),
    db.dailyCheckIn.findMany({
      where: { actorId },
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const mirroredDays = new Set(
    ledger.filter((r) => r.kind === "checkin" && r.ref).map((r) => r.ref as string),
  );
  const entries: ActivityEntry[] = ledger.map((r) => ({
    kind: r.kind,
    delta: r.delta,
    ref: r.ref,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  }));
  for (const c of checkins) {
    if (mirroredDays.has(c.day)) continue;
    entries.push({
      kind: "checkin",
      delta: c.points,
      ref: c.day,
      note: null,
      createdAt: c.createdAt.toISOString(),
    });
  }
  entries.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return entries.slice(0, take);
}

/** Unused streak freezes owned by the actor. */
export async function countUnusedFreezes(actorId: string): Promise<number> {
  return db.pointsFreeze.count({ where: { actorId, usedForDay: null } });
}

/** Full wallet payload for GET /api/points and redeem responses. */
export async function getWalletState(actorId: string) {
  const [balance, lifetime, cfg, recent, freezes] = await Promise.all([
    getBalance(actorId),
    getLifetimeEarned(actorId),
    getPointsConfig(),
    getRecentActivity(actorId, 10),
    countUnusedFreezes(actorId),
  ]);
  return {
    balance,
    lifetimeEarned: lifetime,
    level: levelForLifetime(lifetime),
    freezes,
    offers: REDEEM_OFFERS.map((key) => ({ key, price: cfg.redeem[key] })),
    lockableTabs: LOCKABLE_TABS.map((t) => t.view),
    recent,
  };
}

/** The lockable tabs a points tab-pass can unlock (Task 153's Free-lock
 *  list) — view id → permission key. Labels live in i18n points.tab.*. */
export const LOCKABLE_TABS: { view: string; permissionKey: string }[] = [
  { view: "technical_analysis", permissionKey: "tab.technical_analysis" },
  { view: "strategy", permissionKey: "tab.strategy" },
  { view: "ai_model_signals", permissionKey: "tab.ai_model_signals" },
  { view: "paper_monitor", permissionKey: "tab.paper_monitor" },
  { view: "volatility_analytics", permissionKey: "tab.volatility_analytics" },
  { view: "llm_signals", permissionKey: "tab.llm_signals" },
  { view: "model_report", permissionKey: "tab.model_report" },
  { view: "model_m", permissionKey: "tab.model_m" },
  { view: "pattern_finder", permissionKey: "tab.pattern_finder" },
  { view: "pattern_finder_financial", permissionKey: "tab.pattern_finder_financial" },
  { view: "alerts", permissionKey: "tab.alerts" },
  { view: "execute", permissionKey: "tab.execute" },
  { view: "signal_detail", permissionKey: "tab.signal_detail" },
];
