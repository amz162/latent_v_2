# Latent.pk — agent ops notes

## Git authentication (GitHub)
- The repo `amz162/latent_v_2` is **PUBLIC**. A token that is committed to the
  repo is world-readable and GitHub secret scanning **auto-revokes it within
  minutes** (this killed both historically stored tokens).
- Tokens live ONLY in untracked, gitignored files: `.git/credentials` (armed
  store) and optionally `.zcredentials/github_token.local` (durable backup).
- NEVER print, echo, or log the token; NEVER commit any token file.
- To arm git credentials in any session: write the fresh token to
  `.zcredentials/github_token.local`, then `bash scripts/gh_auth.sh` (then plain
  `git push origin main` / `git fetch` work).
- Full recovery chain and rules: `.zcredentials/README.md`.

## After a sandbox recycle
- The workspace may be reset to a bare scaffold. The pre-recycle workspace
  (untracked files, no `.git/`) is preserved at `/tmp/my-project` — restore with
  `rsync -a /tmp/my-project/ /home/z/my-project/`, then `bash scripts/gh_auth.sh`.
- If `.git/` is missing but files are present: `git init -b main`,
  `git remote add origin https://github.com/amz162/latent_v_2.git`,
  arm credentials, `git fetch origin main`, `git reset --soft origin/main`,
  review `git diff --cached --stat`, then commit (single restoration commit) and push.

## Runtime
- DB: `gunzip -kf db/custom.db.gz` (raw 152 MB is gitignored; gz copy is the committed one).
- Install: `bun install`. Verify: `bun run build`. Dev: `bun run dev` (port 3000).
- Task 107 QA suites: `python3 scripts/task107_v2_tests.py`, `python3 scripts/task107_v1_tests.py`.

## Open-access mode (Task 131 — user directive, active)
- **The platform currently OPENS WITHOUT ANY SIGN-IN.** `OPEN_ACCESS_MODE=true`
  in `.env` routes every anonymous request through the shared kiosk identity
  (`src/lib/latent/beta-access.ts`), and `/` redirects straight to `/dashboard`.
  `BETA_ONBOARDING_ENABLED=false` hides the beta/invitation experience.
- Sign-in/login UI is REMOVED from: landing header (now "Open Platform"),
  AppShell access notice (falls back to the dashboard button, no `/login` link).
  The `/login` and `/admin/login` ROUTES still exist by URL (admin plane intact)
  — do not treat them as regressions.
- **Do not re-enable any auth gate unless the user explicitly says to turn it
  back on.** Reverting = set `OPEN_ACCESS_MODE=false` in `.env` only.
- Kiosk identity must exist in the DB (STANDARD plan, ACTIVE): seed with
  `DATABASE_URL=file:$PWD/db/custom.db bun scripts/task129_seed_kiosk.ts`
  (idempotent; the supervisor and `db/restore-db.sh` now run it automatically).

## CRITICAL env pitfall (Task 131 — cost hours, read before any restart)
- The sandbox exports `DATABASE_URL=file:/home/z/my-project/db/custom.db`
  (a non-repo path) into every shell, and the historical committed `.env`
  pointed at the SAME path. `@next/env` does NOT override pre-existing
  process.env values — so the server silently connects to the wrong/empty DB
  and every kiosk lookup fails with Prisma "Error code 14: Unable to open the
  database file" while UI still renders. The authoritative DB is
  `<repo>/db/custom.db` (restored from `db/custom.db.gz`).
- Fix (now built-in): `scripts/server_supervisor.sh` sources the repo `.env`
  with override semantics before launching. Keep the repo `.env` DATABASE_URL
  pointing at `file:/home/z/my-project/repo_latent_v_2/db/custom.db`.
- One-command restart after recycle: `bash scripts/start_server.sh`
  (prod runtime, supervisor self-heals, seeds kiosk, health-checks).
