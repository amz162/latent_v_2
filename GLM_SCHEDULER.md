# GLM Scheduler — automatic nightly GLM-4.6 decisions (Task 135)

Goal: GLM decisions are produced **every trading day with zero daily
instructions from the owner**. The owner only sets this up ONCE (on the
z.ai side); afterwards the loop runs itself and reports.

## Why two sides

GLM generation only works inside the z.ai sandbox (the `z-ai-web-dev-sdk`
credentials are platform-injected there and cannot be exported — z.ai
support confirmed this). Everything else (data, paper trading, DB) lives
on the production machine. GitHub is the bus between them.

```
PRODUCTION (daemon, already automatic)            Z.AI SANDBOX (scheduled job)
──────────────────────────────────────            ──────────────────────────
17:00 PKT  EOD cycle: prices, news,        21:30 PKT  main run:
           announcements, payouts,     ──►            pull → restore DB →
           predictions, paper trades                  GLM over 481 symbols
           → "data bus: nightly" push                 (batches of ~100,
                                                      push after each batch)
next day   pull decisions → bridge →       08:30 PKT  catch-up run (idempotent:
           BUY decisions become paper                 skips symbols already
           trades automatically                       decided for the cutoff)
```

## Fresh-repo protocol (MANDATORY — read first)

The production side updates this repo often (nightly data bus, code
fixes). The z.ai job must **never run on a stale clone**:

1. **Salvage first:** if `data/backtest_reports/task112` has uncommitted
   or unpushed work from a previous run, commit and push it BEFORE
   syncing — a reset would destroy it.
2. **Hard-sync to the live tip:**
   `git fetch origin && git reset --hard origin/main`
   The run now starts from exactly what GitHub has — including tonight's
   `data bus: nightly` commit. (The z.ai side owns nothing else locally;
   its only product is decision files, already pushed per batch.)
3. **Verify:** `git log -1` should show today's bus commit (or newer).
   If the newest commit is unexpectedly old, still run, but record it in
   the status file's `note` — the evidence cutoff will be stale.
4. **Before EVERY batch push:** `git pull --rebase origin main` first —
   production may have pushed while the run was in progress. Decision
   files are append-only, so rebases are clean in practice. If a rebase
   ever conflicts: stop, `git rebase --abort`, re-run step 2, and re-run
   the remaining symbols (the runner is idempotent — nothing is lost).
5. **Never force-push.** A rejected push means the repo moved; the
   answer is always re-sync, never `--force`.

## z.ai-side job specification

Create ONE recurring scheduled task in the z.ai project with:

- **Schedule:** daily 21:30 PKT (main) — a second daily run at 08:30 PKT
  acts as catch-up/resume. Both run the same steps; the runner is
  idempotent per (symbol, dataCutoff), so overlap is harmless.
- **Instructions:** "Follow `GLM_ZAI_RUNBOOK.md` in this repo exactly,
  starting with the Fresh-repo protocol in `GLM_SCHEDULER.md` (salvage →
  hard-sync to origin/main → verify the tip), with these additions:
  1. Work in batches of ~100 symbols from
     `data/backtest_reports/task112/glm_universe.txt`; after EACH batch,
     `git add data/backtest_reports/task112 && git commit -m 'glm decisions: batch' && git push`.
     A session that dies mid-run therefore loses at most one batch.
  2. At the end, write `data/backtest_reports/task112/glm_run_status.json`:
     `{"lastRunAt": "<ISO>", "dataCutoff": "<date>", "processed": N,
       "newDecisions": N, "buy": N, "hold": N, "noTrade": N, "status": "ok|partial|failed", "note": "<short>"}`
     and commit + push it with the final batch.
  3. If `git pull` brings no new `data bus: nightly` commit, still run —
     the evidence builder uses the latest available cutoff and the
     runner skips symbols already decided for it.
  4. If the DB restore fails, STOP and write the status file with
     `status: "failed"` and the exact error. Never improvise a fix,
     never use `--mock`, never force-push, never commit credentials.
  5. Keep `OPEN_ACCESS_MODE` untouched."
- **Report back (in the z.ai project):** the status file contents —
  processed count, new REAL decisions, BUY/HOLD/NO_TRADE split.

## Production side (already wired — no owner action)

- Daemon pulls decisions at the start of every EOD cycle
  (`git_bus_pull`), converts BUYs to paper trades
  (`task133_glm_to_paper.ts`), and pushes the fresh DB + data at the end
  of the cycle (`git_bus_push`).
- **Watchdog:** the same cycle checks the newest REAL GLM decision's
  timestamp; if it is **>48h old**, the daemon logs a prominent
  `GLM WATCHDOG` warning — meaning the z.ai-side schedule needs
  attention (expired, paused, or failing). Silence = the loop is alive.

## Failure modes and what they look like

| Symptom | Likely cause | Fix |
|---|---|---|
| Watchdog warning 2+ days | z.ai schedule paused/expired | Re-enable it in the z.ai project |
| Status file `partial` repeatedly | Sandbox session limit hits mid-run | Smaller batches (50); the 08:30 catch-up resumes |
| Status `failed` on restore | Bus push incomplete/corrupt | Check the production daemon log; next nightly push usually heals it |
| Decisions arrive but no new paper trades | BUY count is 0 (GLM said NO_TRADE/HOLD) | Not a failure — check the status split |
