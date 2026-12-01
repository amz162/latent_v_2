# Task 131 — Next Actions (audit follow-up; NOTHING applied by this audit)

This audit changed no code, no parameters and no records. The items below are the recommended engineering sequence, ordered by impact.

## 1. (EXACT NEXT TASK) Session catch-up + lifecycle re-execution
The production DB frontier is **2026-11-23** while the provider already serves **2026-11-24…26**. The daemon (next run 2026-12-02 17:00 PKT) will process only the then-current candidate session and will silently skip the missed three.
```
cd /home/z/my-project/repo_latent_v_2
set -a; source .env; set +a
python3 scripts/task129_eod_scheduler.py backfill --start 2026-11-24 --end 2026-11-26 --trigger manual
bun scripts/prospective_paper_trading.ts        # lifecycle over the extended frontier
python3 scripts/task107_maturity.py             # maturity refresh
bun scripts/task129_model_m_cache.ts            # Model M cache refresh
```
Expected effect: the 3 open 21-session trades reach their TIME_UP/terminal evaluation on real bars; paper marks update; no history is rewritten (all stages are idempotent and append-only).

## 2. Fix the single-session entry clustering (root cause of the loss streak)
All 114 ledger entries were born on 2026-10-30 — one regime, no temporal diversification. Add a per-book/per-day admission cap (e.g. ≤2 new trades per book per session, queue the rest as pending_entry with a fresh entry evaluation) in the prediction→trade gate, so future cohorts spread entries across sessions. Do NOT re-generate the existing cohort (audit rule: no history rewrite).

## 3. Make TP-gap fills tradeable
`strategy-engine.ts` fills TP touches at the target level even when the session gapped through it (FCCL case — conservative bias). Fill at `max(tp, bar.open)` for BUY / `min(tp, bar.open)` for SELL; then run `scripts/strategy_engine_regression_check.ts`. Pair with the SL side which already fills at the gapped bar price. Optionally charge exit-side commission on exit notional while there.

## 4. Scheduler resilience
* Install the host crontab entry (`scripts/crontab.txt`) so a daemon death can't stall ingestion — currently `crontab` is not even installed in the sandbox; the Task 132 supervisor watchdog covers daemon *liveness* but not *missed sessions*.
* Add a frontier-lag alarm: if `MAX(OhlcvBar.date)` trails the provider's latest published session by >1 session, alert (the intraday-poll workflow is the natural host).
* Consider triggering a catch-up `recover` inside the daemon when it starts and the frontier is behind the last weekday (this recycle exposed exactly that hole).

## 5. GLM lane persistence
* Recompute 10/21-session maturity for the gen-1 cohort against the current frontier (task114 machinery, inputs already stored) — 10/21 cohorts have sat "pending" since 2026-11-05.
* Persist decision timestamps inside the store records (currently recoverable only from `signalId`), and keep MOCK records permanently excluded from every performance surface (already true in the API default).
* The 5-session shadow result (11/12 wins, +PKR 38,064.93 net under v2 costs) is promising but n=12 with hypothetical continuation marks — extend the cohort rather than draw conclusions.

## 6. Statistical power
78 closed trades are enough to *reject* the pooled system but not to rank strategies. Do not add strategies or capital rules until ≥200 closed trades accumulate across spread entry dates (item 2 is the prerequisite).

## Explicitly NOT done by this audit (rules honored)
No trading-logic edits · no parameter changes · no retraining · no new trades generated · no history rewritten · no account resets · no git push · no deploy.
