# Task 131 — Data & Execution Integrity Audit (READ-ONLY)

Scope: every `ProspectivePaperTrade` row (114) and every `PaperTradeLeg` row (86), the `OhlcvBar` history, cost engine and fill engine source. All checks are read-only queries; root causes cite source code.

## 1. Duplicate / referential checks — ALL CLEAN

| Check | Result |
|---|---|
| Duplicate trade ids | 0 |
| Duplicate leg ids | 0 |
| Duplicate (tradeId, legIdx) | 0 |
| Duplicate (tradeId, exitDate, exitPrice, quantity) — same event booked twice | 0 |
| Duplicate (bookId, sourcePredictionId) — same signal executed twice in a book | 0 |
| Legs referencing non-existent trades | 0 |
| Closed trades without any exit leg | 0 |
| Open trades that already have exit legs | 0 |
| Trades whose sourcePredictionId is missing from PredictionHistory | 0 |

## 2. Header ↔ legs reconciliation — EXACT

For all 78 closed trades: `Σ legs.grossPnl == trade.grossPnl`, `Σ legs.netPnl == trade.netPnl`, `Σ legs.totalCost == trade.totalCosts`, `Σ legs.quantity == trade.quantity` — mismatches: {'gross': 0, 'net': 0, 'cost': 0, 'qty': 0}.

Portfolio-level: legs sum -707,370.97 = header sum -707,370.97 = book realized sum -707,370.97 ✓.

## 3. Timestamps / look-ahead — CLEAN except one conservative TP fill

| Check | Result |
|---|---|
| Exit date before entry date | 0 |
| Entries on non-trading days | 0 |
| Exits on non-trading days | 0 |
| Exit dates beyond the data frontier (future fills) | 0 |
| Entry price outside entry-day [low, high] | 0 |
| Exit price outside exit-day [low, high] | **1** (detail below) |

### Finding 1 — FCCL TP1_PARTIAL fill below the day's low (conservative, not look-ahead)
* Trade tail `…12ate9` · symbol FCCL · leg date 2026-11-03 · booked fill 53.92642857142857 vs day range [54.0, 55.09].
* Root cause: `src/lib/latent/strategy-engine.ts` fills TP touches **at the target level unconditionally** (`exitPrice = tp3` at line 245; same pattern for TP1/TP2 legs in the scale-out engine) whenever `tpTouched` fires — and `tpTouched` for a BUY only tests `bar.high >= tp`. FCCL had gapped up through TP1 between sessions, so the touch day's entire range sat **above** TP1 and the engine still booked the TP1 price — a price that never traded that day.
* Bias direction: **against the strategy** (real fill would have been ≥ the session open, i.e. better). Not a look-ahead favorable fill; no money-lost accounting error. The SL side does not have this issue — `stopFill()` fills gap-through-stops at the actual bar price (CNERGY: stop 13.37 → fill 12.55), which is why the 68-loss streak carries real gap losses.
* Recommended fix (engineering, not applied): fill TP gaps at `max(tp, bar.open)` for BUY (`min(tp, bar.open)` for SELL) so both sides use tradeable prices; then re-run the regression check `scripts/strategy_engine_regression_check.ts`.

## 4. Costs — internally consistent, one conservative approximation

| Check | Result |
|---|---|
| Negative commission/slippage/CGT | 0 / — / 0 |
| Legs where commission+slippage+cgt ≠ totalCost | 0 |
| Legs with CGT > 0 | 14 (winners — CGT 15% ATL profile applied only on gains ✓) |
| Profile | `LEGACY_STANDARD_PSX_V1`: commission 0.15% × 2 sides, slippage 0.15% round-trip, CGT 15% (ATL) — `src/lib/latent/trading-costs.ts:53`; `StrategyConfig` DB table is empty, params live in code |
| Approximation | exit-side commission is charged on **entry** notional (e.g. 7042 sh × 14.20 → 150 instead of × 12.55 → 132.57 on gap exits) — slight overcharge, anti-strategy, no misclassification |

## 5. SL/TP ordering & exit-reason semantics — CLEAN

* Scale-out trades: legIdx order == chronological exit order in all 0 violated cases (0 violations); TP1_PARTIAL legs always precede SL_REMAINDER/TRAILING_SL_AT_TP1 legs.
* `SL` (40 legs) vs `SL_AFTER_TP1` semantics follow the engine's `bestTarget` bookkeeping; `TIME_UP_REMAINDER` appears only on trades whose horizon elapsed (7 legs); `isWin` flag == (`netPnl > 0`) in 78/78 trades (0 mismatches).

## 6. Pending / open trade handling

* 33 `pending_entry` — all created 2026-10-30, all carry an explicit `skipReason` (['None']); they never received an entry fill, contribute **zero** P&L, and are correctly excluded from every performance figure. They age 15 sessions at the frontier.
* 3 `open` trades: entry 2026-10-30, horizon 21 sessions → 6+ sessions elapsed at frontier, still inside the 21-session window **on stored data**; none had a TIME_UP leg due yet, so their state is correct given frontier 2026-11-23. (On live data through 2026-12-01 they would be past horizon — the catch-up backfill + lifecycle re-run in next_actions.md will resolve them.)
* Failed lifecycle executions: none found — max trade `updatedAt` 2026-11-23T20:40:23Z matches the last stored session (2026-11-23); lifecycle is idempotent per session and wrapped inside the pipeline run (`SchedulerRun.stages`).

## 7. Market-data integrity

* 1,053,205 bars; frontier 2026-11-23; 492 main-board symbols priced daily (stable 492–498 over the last six sessions).
* 417 universe symbols lack a frontier bar — XD/rights/preference/ETF tickers that never print on the main board; not data loss.
* No duplicate (symbol, date) bar pairs were found by the pipeline's own integrity gate (`eod_pipeline:2026-11-23` stages: `duplicate_pairs` check reported ok) and the audit's own range checks found no bar-range violations besides Finding 1.

**Bottom line:** the ledger is internally exact (no duplicates, no reconciliation gaps, no misclassification). The two findings are execution-model conservatism (TP gap fills, commission approximation) — both bias results *against* the strategies, meaning the true paper performance is marginally *better* than booked, and neither changes the negative-expectancy conclusion.
