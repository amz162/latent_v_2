# GLM nightly run — z.ai sandbox runbook (Task 134)

**Why this exists.** GLM-4.6 generation uses the `z-ai-web-dev-sdk`, whose
credentials are injected by the z.ai platform at runtime — there is no
exportable `.z-ai-config`. So the GLM decision run happens **here, in the
z.ai sandbox** (where the SDK just works), and GitHub is the bus between
this sandbox and the production machine:

- Every evening (~17:00 PKT) the production daemon pushes a fresh data
  commit: `data bus: nightly YYYY-MM-DD` containing the DB snapshot
  (`db/custom.db.gz`), refreshed financials (`data/financials/`),
  the news cache (`data/cache/task111/news/` — Dawn / Business Recorder /
  The News, deduped, source-labelled) and tracker outputs.
- This run (below) pulls that commit, restores the DB, runs GLM over the
  full liquid universe, and pushes the new decision files back.
- The production daemon pulls them the next evening and converts BUY
  decisions into paper trades automatically
  (`scripts/task133_glm_to_paper.ts`, already wired into its cycle).

## Steps for the z.ai-side agent

1. **Sync in — ALWAYS from the fresh GitHub tip** (see the Fresh-repo
   protocol in `GLM_SCHEDULER.md`). Never run on a stale clone: the
   production side updates this repo often, and a run on an old checkout
   wastes the session and can collide on push.
   ```bash
   # salvage any unpushed decisions from a previous run first:
   git add data/backtest_reports/task112 && git commit -m "glm decisions: salvage" || true
   git push origin main || true
   # hard-sync to exactly what GitHub has now:
   git fetch origin && git reset --hard origin/main
   git log -1 --oneline          # should show today's "data bus: nightly" commit (or newer)
   bash db/restore-db.sh        # restores db/custom.db from the snapshot
   ```
   Before EVERY push during the run: `git pull --rebase origin main`
   first. **Never force-push** — a rejected push means the repo moved;
   re-sync instead (the runner is idempotent, nothing is lost).
2. **Run GLM over the universe** (481 symbols, one per line in
   `data/backtest_reports/task112/glm_universe.txt`). The runner is
   idempotent per (symbol, dataCutoff) — safe to re-run; run it in
   batches if the sandbox session is time-limited:
   ```bash
   SYMS=$(paste -sd, data/backtest_reports/task112/glm_universe.txt)
   bun scripts/task111_llm_runner.ts --symbols "$SYMS"
   ```
   Do **not** pass `--mock`. Real decisions are the ones with
   `recordType == "REAL_LLM_DECISION"`, provider `zai`, model `glm-4.6`,
   written under `data/backtest_reports/task112/llm_signal_history/`.
3. **Sync out**
   ```bash
   git add data/backtest_reports/task112
   git commit -m "glm decisions: $(date +%F)"
   git push origin main
   ```
4. **Report**: how many symbols were processed, how many new REAL
   decisions were written, and the BUY / HOLD / NO_TRADE split.

## Notes / known gaps

- Evidence inputs are all in the pulled data: OHLCV + technicals from the
  DB, financials from `data/financials/` (AskAnalyst API, refreshed
  daily), company news from the AskAnalyst news API, national /
  international news from the RSS cache files (Dawn, Business Recorder,
  The News International — each item carries its publisher).
- Company announcements now also flow into the DB daily
  (`CompanyAnnouncement`, source `dps`, from the PSX DPS announcements
  endpoint). The evidence schema reserves a `filings_registry` category
  but LLMEvidence v1 has no filings section yet — surfacing
  announcements inside the evidence package is a schema-v2 change, to be
  done deliberately, not improvised during a nightly run.
- OPEN_ACCESS_MODE must stay ON. Do not re-enable any auth gate.
- Never commit a GitHub token or any credential. Tokens live only in the
  untracked `.zcredentials/github_token.local` on the production machine.
