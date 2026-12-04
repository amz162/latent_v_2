/**
 * Task 159 — rule-based portfolio suggestions + target-allocation plan
 * for "Mera Portfolio Check" (see /api/my-portfolio).
 *
 * Everything here is deterministic: the same numbers always produce the
 * same suggestion. Inputs are the per-holding numbers the route already
 * computes — portfolio weight, unrealised P&L %, trailing dividend
 * yield and the models' majority signal at the latest complete cutoff.
 * `reasons` are i18n KEYS (prefix "port2.r_") — the UI translates them,
 * so this file stays language-free.
 *
 * These are data-based indications, NOT financial advice (the UI shows
 * a disclaimer saying exactly that).
 */

export type AdviceAction = "HOLD" | "AVERAGE" | "ADD" | "REDUCE" | "SELL";

export interface Suggestion {
  action: AdviceAction;
  reasons: string[];
}

export interface AdviceInput {
  weightPct: number;
  pnlPct: number | null;
  dividendYieldPct: number | null;
  /** Models' majority signal: "BUY" | "SELL" | "HOLD" | null (no data). */
  majority: string | null;
}

/** The app's concentration rule: one stock should not exceed 25%. */
export const CONCENTRATION_CAP_PCT = 25;
/** Trailing dividend yield at/above this counts as "high yield". */
export const HIGH_YIELD_PCT = 5;

/**
 * Per-holding suggestion. Rules are evaluated IN ORDER — first match
 * wins (REDUCE collects both of its reasons when both apply):
 *   1. SELL    — SELL-majority consensus AND down 15%+ from cost.
 *   2. REDUCE  — weight over the 25% concentration cap, OR SELL-majority.
 *   3. AVERAGE — below cost, BUY-majority, weight within the cap.
 *   4. ADD     — BUY-majority, small weight (< 10%), not below cost.
 *   5. HOLD    — everything else (+ high-yield reason when yield >= 5%).
 */
export function suggestForHolding(i: AdviceInput): Suggestion {
  const sellMajority = i.majority === "SELL";
  const buyMajority = i.majority === "BUY";

  if (sellMajority && i.pnlPct != null && i.pnlPct <= -15) {
    return { action: "SELL", reasons: ["port2.r_sell_consensus", "port2.r_deep_loss"] };
  }

  const reduceReasons: string[] = [];
  if (i.weightPct > CONCENTRATION_CAP_PCT) reduceReasons.push("port2.r_overweight");
  if (sellMajority) reduceReasons.push("port2.r_sell_consensus");
  if (reduceReasons.length > 0) return { action: "REDUCE", reasons: reduceReasons };

  if (i.pnlPct != null && i.pnlPct < 0 && buyMajority && i.weightPct <= CONCENTRATION_CAP_PCT) {
    return { action: "AVERAGE", reasons: ["port2.r_below_cost", "port2.r_buy_consensus"] };
  }

  if (buyMajority && i.weightPct < 10 && i.pnlPct != null && i.pnlPct >= 0) {
    return { action: "ADD", reasons: ["port2.r_buy_consensus", "port2.r_small_weight"] };
  }

  const reasons = ["port2.r_hold_default"];
  if (i.dividendYieldPct != null && i.dividendYieldPct >= HIGH_YIELD_PCT) {
    reasons.push("port2.r_high_yield");
  }
  return { action: "HOLD", reasons };
}

export interface PlanHoldingInput extends AdviceInput {
  symbol: string;
  sector: string;
  suggestion: Suggestion;
}

export interface PlanRow {
  symbol: string;
  currentPct: number;
  targetPct: number;
  action: AdviceAction;
}

export interface SectorWeight {
  sector: string;
  weightPct: number;
}

/**
 * Sector profile (where the user's money leans today) + a target plan.
 *
 * Target math: each holding scores BUY-majority 3 / HOLD-majority (or
 * no data) 2 / SELL-majority 0, +1 when its dividend yield is >= 5%.
 * SELL-suggested holdings are forced to 0. Raw targets are the
 * score-proportional shares of 100, then anything above the 25% cap is
 * clipped and the excess redistributed to uncapped non-zero holdings
 * (up to 5 passes). Targets are rounded to whole numbers and the
 * rounding drift is fixed on the largest holding, so targets sum to
 * exactly 100 whenever the portfolio has value and at least one
 * holding may carry weight. (If EVERY holding is SELL-suggested there
 * is nothing to allocate to — all targets stay 0, i.e. "exit to cash".)
 */
export function buildPortfolioPlan(
  holdings: PlanHoldingInput[],
  totalValue: number
): { sectors: SectorWeight[]; plan: PlanRow[] } {
  const sectorMap = new Map<string, number>();
  for (const h of holdings) {
    sectorMap.set(h.sector, (sectorMap.get(h.sector) ?? 0) + h.weightPct);
  }
  const sectors: SectorWeight[] = [...sectorMap.entries()]
    .map(([sector, w]) => ({ sector, weightPct: +w.toFixed(2) }))
    .sort((a, b) => b.weightPct - a.weightPct);

  const plan: PlanRow[] = holdings.map((h) => ({
    symbol: h.symbol,
    currentPct: h.weightPct,
    targetPct: 0,
    action: h.suggestion.action,
  }));
  if (holdings.length === 0 || totalValue <= 0) return { sectors, plan };

  const scores = holdings.map((h) => {
    if (h.suggestion.action === "SELL") return 0;
    let s = h.majority === "BUY" ? 3 : h.majority === "SELL" ? 0 : 2;
    if (h.dividendYieldPct != null && h.dividendYieldPct >= HIGH_YIELD_PCT) s += 1;
    return s;
  });
  let totalScore = scores.reduce((a, b) => a + b, 0);
  if (totalScore <= 0) {
    // Every holding scored 0 without being SELL-suggested (e.g. all
    // SELL-majority but none deep enough in loss to exit): fall back to
    // equal scores for the non-SELL holdings so a plan still exists.
    holdings.forEach((h, idx) => {
      if (h.suggestion.action !== "SELL") scores[idx] = 1;
    });
    totalScore = scores.reduce((a, b) => a + b, 0);
    if (totalScore <= 0) return { sectors, plan }; // all SELL-suggested
  }

  let targets = scores.map((s) => (s / totalScore) * 100);

  for (let pass = 0; pass < 5; pass++) {
    let excess = 0;
    targets = targets.map((t) => {
      if (t > CONCENTRATION_CAP_PCT) {
        excess += t - CONCENTRATION_CAP_PCT;
        return CONCENTRATION_CAP_PCT;
      }
      return t;
    });
    if (excess <= 1e-9) break;
    const open = targets
      .map((t, idx) => ({ t, idx }))
      .filter((x) => x.t > 0 && x.t < CONCENTRATION_CAP_PCT);
    const openTotal = open.reduce((a, x) => a + x.t, 0);
    if (open.length === 0 || openTotal <= 0) break;
    for (const x of open) targets[x.idx] += excess * (x.t / openTotal);
  }

  // Few-holdings corner: if everything that may carry weight is capped
  // and the total is still short of 100, relax the cap on the largest
  // target so the plan still sums to 100.
  const continuousSum = targets.reduce((a, b) => a + b, 0);
  if (continuousSum > 0 && continuousSum < 99.999) {
    let li = 0;
    targets.forEach((t, idx) => {
      if (t > targets[li]) li = idx;
    });
    targets[li] += 100 - continuousSum;
  }

  const rounded = targets.map((t) => Math.round(t));
  if (continuousSum > 0) {
    const roundedSum = rounded.reduce((a, b) => a + b, 0);
    if (roundedSum !== 100) {
      let li = 0;
      targets.forEach((t, idx) => {
        if (t > targets[li]) li = idx;
      });
      rounded[li] += 100 - roundedSum;
      if (rounded[li] < 0) rounded[li] = 0;
    }
  }
  plan.forEach((p, idx) => {
    p.targetPct = rounded[idx];
  });
  return { sectors, plan };
}
