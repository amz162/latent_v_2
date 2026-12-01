# Worklog appendix — Task 131 & Task 132 (2026-12-01)

> Why this file exists: the Task 131 worklog entry was appended to `worklog.md`
> on the pre-recycle workspace and died with the sandbox recycle before it was
> ever pushed (the Task 131 commit `2740113` carried the 7 functional files but
> not the 682 KB worklog, which exceeds what the GitHub-plugin push path can
> carry). This appendix recreates both entries from session evidence. Merge
> into `worklog.md` when a credentialed git session is available; until then
> `worklog.md` on GitHub ends at Task 109.

## Task 131 — Open-access mode: sign-in/login/beta gates CLOSED, platform opens directly (2026-11-30/12-01)

- Directive: turn OFF the beta / sign-in / login experience and OPEN the platform to everyone; restore only when the user explicitly says to turn it back on. Persistent config, not a one-off.
- Root cause of the user-visible "signin option is shown": the sandbox pre-exports a stale `DATABASE_URL` (`file:/home/z/my-project/db/custom.db`), and the historically committed `.env` pointed at the same wrong path. `@next/env` does not override pre-existing `process.env`, so the server silently connected to an empty/nonexistent DB; every kiosk lookup failed with Prisma "Error code 14: Unable to open the database file", the error was swallowed by the kiosk-identity catch, and the UI fell back to unauthenticated rendering (sign-in affordances visible).
- Changes shipped (commit `2740113`): `src/app/page.tsx` redirects `/` → `/dashboard` while `OPEN_ACCESS_MODE=true`; `Landing.tsx` header button replaced with "Open Platform" (→ dashboard); `AppShell.tsx` AccessNotice offers only "return to dashboard", no `/login` link; `server_supervisor.sh` sources the repo `.env` with OVERRIDE semantics before launch and auto-seeds the kiosk identity on every prod start; `start_server.sh` readiness accepts 2xx/3xx (open mode `/` returns 307); `db/restore-db.sh` seeds kiosk after fresh-clone restore; `AGENTS.md` documents the directive, the env pitfall and the one-command restart path.
- Verification: production build exit 0; `/` → 307 → `/dashboard` → 200; `/api/me` authenticated:true (STANDARD/ACTIVE); `/api/beta/status` betaEnabled:false; zero "sign in" occurrences in rendered HTML; supervisor health 14/14 PASS.
- Revert path: set `OPEN_ACCESS_MODE=false` in `.env` only — no code change.
- Gotcha found later (same session): the historical `.env` ALSO contained its own stale `DATABASE_URL` line; inserting a corrected line at position 1 was silently re-overridden when the file was sourced (last assignment wins). Fix: keep exactly ONE `DATABASE_URL` line in `.env` pointing at `<repo>/db/custom.db`.

## Task 132 — Paper-trading continuity: scheduler daemon ownership, catch-up backfill, kiosk Paper Monitor tab (2026-12-01)

- Finding: paper trading was NOT up to date. Data frontier frozen at 2026-11-23 since Nov 24; paper-trade lifecycle last touched 2026-11-23 20:40 UTC. Two independent causes: (1) the Task 130 EOD daemon (5 PM PKT weekdays) had been launched manually and died silently with the sandbox recycle on Nov 24 — nothing relaunched it for a week; (2) the upstream provider (psxdata-api.fastapicloud.dev) itself lags: on Dec 1 it still had NO bars for Nov 27–30 / Dec 1, and was publishing Nov 26 per-symbol gradually (so the CI daily runs kept committing monitor state while "data advanced" stayed false).
- Durable fix (commit `51953fee`): `server_supervisor.sh` now OWNS the EOD daemon — launches it after the server and watchdogs it every 20 s (relaunch on death), pidfile `.task129_eod_daemon.pid`, log `data/task129_daemon.log`. A recycle now self-heals both the server and the scheduler.
- Catch-up executed against the live DB: EOD backfill Nov 24–26 in five symbol chunks (Nov 24: 495 bars, Nov 25: 489 — full; Nov 26: 82 — provider-side per-symbol publication lag, rest pending upstream); then downstream stages re-run: maturity (201 matured / 33 pending / realized +475,621.54 / unrealized +12,646.31 / 4 horizon cohorts), paper-trading lifecycle (ledger now 79 closed / 2 open / 33 pending-entry; one new exit leg on 2026-11-24; last lifecycle update 2026-12-01 18:45 UTC), indicators (100 symbols precomputed), Model M evidence cache (25/25 symbols cached, 0 errors; the 3 STALE rows are long-suspended/delisted symbols — pre-existing, not a regression).
- Open-access UX fix (same commit): the STANDARD plan never included `tab.paper_monitor`, so the Paper Trade Monitor tab was hidden in open-access mode (`/api/paper-trading/monitor` returned permission_denied). The kiosk seed now grants a profile-level ALLOW override (idempotent; runs automatically on every supervisor start and after `db/restore-db.sh`). Verified: the monitor API returns live data — 33 open shadow positions across 18 symbols, 6 target_touched, 0 stop-loss observed, 36 legacy Task-76 rows honestly labeled pending_entry.
- Forward plan: daemon next fire 2026-12-02 17:00 PKT; its per-symbol fetch spans last_stored_date → session, so it backfills Nov 27–30 + Dec 1–2 in one pass once the provider publishes them (the CI daily pipeline at 18:00 PKT is the second net).
- Honest gap at time of writing: Nov 27, 30, Dec 1 EOD bars do not exist upstream yet — nothing to ingest; paper trading is current with every bar the provider has published.
