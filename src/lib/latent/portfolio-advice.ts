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

/* ------------------------------------------------------------------ */
/* Task 160 — interest-based MODEL PLAN                                */
/*                                                                     */
/* A second, independent plan: instead of re-weighting what the user  */
/* already holds, it PICKS stocks. Sector targets come from the       */
/* user's interest profile (where their money leans today), spread    */
/* across up to 4 sectors with a 40% per-sector cap — "lean toward    */
/* his choice, but divided across sectors". Within each sector the    */
/* picks are the ListedSymbol names the models favour most at the     */
/* latest cutoff (score = BUY − SELL), with a dividend-yield bonus    */
/* applied on the shortlist. Per-stock cap 25%. All percentages are   */
/* whole numbers; sector targets and pick targets each sum to 100.    */
/* ------------------------------------------------------------------ */

/** Per-sector cap inside the model plan. */
export const MODEL_PLAN_SECTOR_CAP_PCT = 40;
/** Per-stock cap inside the model plan. */
export const MODEL_PLAN_STOCK_CAP_PCT = 25;
/** Max sectors the model plan spreads across. */
export const MODEL_PLAN_MAX_SECTORS = 4;
/** Picks kept per sector. */
export const MODEL_PLAN_PICKS_PER_SECTOR = 2;
/** Extra score for a shortlisted pick yielding at least HIGH_YIELD_PCT. */
export const MODEL_PLAN_YIELD_BONUS = 2;

export interface ConsensusCounts {
  BUY: number;
  SELL: number;
  HOLD: number;
  majority: string | null;
}

export interface ModelPlanCandidate {
  symbol: string;
  consensus: ConsensusCounts | null;
}

export interface ModelPlanSectorTarget {
  sector: string;
  targetPct: number;
}

export interface ModelPlanShortlistItem {
  sector: string;
  symbol: string;
  consensus: ConsensusCounts | null;
  /** BUY − SELL at the cutoff; −999 when the symbol has no predictions. */
  baseScore: number;
}

export interface ModelPlanDraft {
  sectors: ModelPlanSectorTarget[];
  shortlist: ModelPlanShortlistItem[];
}

export interface ModelPlanPick {
  symbol: string;
  sector: string;
  targetPct: number;
  consensus: ConsensusCounts | null;
  dividendYieldPct: number | null;
}

export interface ModelPlan {
  sectors: ModelPlanSectorTarget[];
  picks: ModelPlanPick[];
}

function consensusScore(c: ConsensusCounts | null): number {
  if (!c) return -999;
  const total = c.BUY + c.SELL + c.HOLD;
  return total > 0 ? c.BUY - c.SELL : -999;
}

/**
 * The sector names the model plan uses, in interest order: the top
 * sectors of the interest profile, skipping the "" unknown bucket —
 * unless "" is the only bucket there is.
 */
export function modelPlanSectorNames(interest: SectorWeight[]): string[] {
  const named = interest.filter((s) => s.sector !== "");
  const pool = named.length > 0 ? named : interest;
  return pool.slice(0, MODEL_PLAN_MAX_SECTORS).map((s) => s.sector);
}

/** Clip values at `cap`, redistributing the excess to the values still
 *  below the cap, proportionally (up to `passes` rounds). Sum-preserving
 *  unless everything is capped. */
function capWithRedistribution(values: number[], cap: number, passes = 5): number[] {
  let out = values.slice();
  for (let pass = 0; pass < passes; pass++) {
    let excess = 0;
    out = out.map((v) => {
      if (v > cap) {
        excess += v - cap;
        return cap;
      }
      return v;
    });
    if (excess <= 1e-9) break;
    const open = out
      .map((v, i) => ({ v, i }))
      .filter((x) => x.v > 0 && x.v < cap);
    const openTotal = open.reduce((a, x) => a + x.v, 0);
    if (open.length === 0 || openTotal <= 0) break;
    for (const x of open) out[x.i] += excess * (x.v / openTotal);
  }
  return out;
}

/** Round to whole numbers summing to exactly 100 (drift fixed on the
 *  largest value; a shortfall left by capping is also absorbed there,
 *  mirroring the few-holdings corner of buildPortfolioPlan). All-zero
 *  input stays all-zero. */
function roundSummingTo100(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (values.length === 0 || total <= 0) return values.map(() => 0);
  const rounded = values.map((v) => Math.round(v));
  const sum = rounded.reduce((a, b) => a + b, 0);
  if (sum !== 100) {
    let li = 0;
    values.forEach((v, i) => {
      if (v > values[li]) li = i;
    });
    rounded[li] += 100 - sum;
    if (rounded[li] < 0) rounded[li] = 0;
  }
  return rounded;
}

const byScoreThenSymbol = (
  a: { baseScore: number; symbol: string },
  b: { baseScore: number; symbol: string }
) => b.baseScore - a.baseScore || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);

/**
 * Phase 1 of the model plan (no yield data needed yet): sector targets
 * from the interest profile + the top-2 consensus picks per sector.
 * Returns null when no usable sector has any candidate stock.
 */
export function draftModelPlan(
  interest: SectorWeight[],
  candidatesBySector: Record<string, ModelPlanCandidate[]>
): ModelPlanDraft | null {
  const weightOf = new Map(interest.map((s) => [s.sector, s.weightPct]));
  const usable = modelPlanSectorNames(interest).filter(
    (n) => (candidatesBySector[n] ?? []).length > 0
  );
  if (usable.length === 0) return null;

  const totalWeight = usable.reduce((a, n) => a + (weightOf.get(n) ?? 0), 0);
  let shares = usable.map((n) =>
    totalWeight > 0 ? ((weightOf.get(n) ?? 0) / totalWeight) * 100 : 100 / usable.length
  );
  shares = capWithRedistribution(shares, MODEL_PLAN_SECTOR_CAP_PCT);
  const sectorTargets = roundSummingTo100(shares);
  const sectors: ModelPlanSectorTarget[] = usable.map((sector, i) => ({
    sector,
    targetPct: sectorTargets[i],
  }));

  const shortlist: ModelPlanShortlistItem[] = [];
  for (const sector of usable) {
    const ranked = (candidatesBySector[sector] ?? [])
      .map((c) => ({ symbol: c.symbol, consensus: c.consensus, baseScore: consensusScore(c.consensus) }))
      .sort(byScoreThenSymbol)
      .slice(0, MODEL_PLAN_PICKS_PER_SECTOR);
    for (const r of ranked) shortlist.push({ sector, ...r });
  }
  if (shortlist.length === 0) return null;
  return { sectors, shortlist };
}

/**
 * Phase 2: apply the dividend-yield bonus on each sector's shortlist,
 * re-rank, split the sector target 60/40 between the two picks (a lone
 * pick takes all), enforce the 25% per-stock cap across all picks, and
 * round so pick targets sum to exactly 100.
 */
export function finalizeModelPlan(
  draft: ModelPlanDraft,
  yieldsBySymbol: Record<string, number | null>
): ModelPlan {
  const targetOf = new Map(draft.sectors.map((s) => [s.sector, s.targetPct]));
  const bySector = new Map<string, ModelPlanShortlistItem[]>();
  for (const item of draft.shortlist) {
    const arr = bySector.get(item.sector) ?? [];
    arr.push(item);
    bySector.set(item.sector, arr);
  }

  const raw: { symbol: string; sector: string; consensus: ConsensusCounts | null; dividendYieldPct: number | null; value: number }[] = [];
  for (const [sector, items] of bySector) {
    const sectorTarget = targetOf.get(sector) ?? 0;
    const ranked = items
      .map((it) => {
        const y = yieldsBySymbol[it.symbol] ?? null;
        return {
          ...it,
          dividendYieldPct: y,
          baseScore: it.baseScore + (y != null && y >= HIGH_YIELD_PCT ? MODEL_PLAN_YIELD_BONUS : 0),
        };
      })
      .sort(byScoreThenSymbol);
    ranked.forEach((it, idx) => {
      const share = ranked.length === 1 ? 1 : idx === 0 ? 0.6 : 0.4;
      raw.push({
        symbol: it.symbol,
        sector,
        consensus: it.consensus,
        dividendYieldPct: it.dividendYieldPct,
        value: sectorTarget * share,
      });
    });
  }

  const values = capWithRedistribution(raw.map((r) => r.value), MODEL_PLAN_STOCK_CAP_PCT);
  const rounded = roundSummingTo100(values);
  const picks: ModelPlanPick[] = raw
    .map((r, i) => ({
      symbol: r.symbol,
      sector: r.sector,
      targetPct: rounded[i],
      consensus: r.consensus,
      dividendYieldPct: r.dividendYieldPct,
    }))
    .sort((a, b) => b.targetPct - a.targetPct || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  return { sectors: draft.sectors, picks };
}
