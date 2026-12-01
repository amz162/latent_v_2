#!/usr/bin/env bash
# One-command (re)start of the Latent.pk app after a sandbox recycle:
#   bash scripts/start_server.sh            -> PRODUCTION runtime (default, Task 118)
#   LATENT_RUNTIME=dev bash scripts/start_server.sh   -> rollback to dev runtime
# Idempotent: safe to run repeatedly. Cleans stale processes, launches
# the detached self-healing supervisor, waits for readiness, then runs
# the full health check. In prod mode the supervisor builds if .next is
# missing and serves `next start` (no per-request compiles).
set -u
# Task 129 fix: resolve from script location (was stale "/home/z/my-project").
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="${LATENT_RUNTIME:-prod}"
cd "$APP_DIR" || exit 1

echo "[1/3] clearing stale processes..."
pkill -9 -f "next de[v]" 2>/dev/null
pkill -9 -f "bun run de[v]" 2>/dev/null
pkill -9 -f "next star[t]" 2>/dev/null
pkill -9 -f "bun run star[t]" 2>/dev/null
pkill -9 -f "next-serve[r]" 2>/dev/null
pkill -f "server_supervisor.s[h]" 2>/dev/null
lsof -t -i tcp:3000 -s TCP:LISTEN 2>/dev/null | xargs -r kill -9 2>/dev/null
sleep 1

echo "[2/3] launching detached supervisor (runtime=$RUNTIME, survives terminal close)..."
LATENT_RUNTIME="$RUNTIME" setsid nohup bash "$APP_DIR/scripts/server_supervisor.sh" >/dev/null 2>&1 &
disown 2>/dev/null || true

echo "[3/3] waiting for http://localhost:3000 ..."
code="000"
# Task 131: `/` returns 307 -> /dashboard in open-access mode, so follow
# redirects and accept any 2xx/3xx verdict instead of requiring exactly 200.
for i in $(seq 1 90); do
  code=$(curl -s -L -o /dev/null -w '%{http_code}' -m 8 http://localhost:3000 2>/dev/null)
  case "$code" in
    2*|3*)
      echo "  server ready (HTTP $code) after ~$((i * 2))s"
      break
      ;;
  esac
  sleep 2
done
case "$code" in
  2*|3*) ;;
  *)
    echo "  FAILED: server did not come up; check:"
    echo "    - $APP_DIR/server-supervisor.log"
    echo "    - $APP_DIR/dev-server.log"
    echo "  rollback: LATENT_RUNTIME=dev bash scripts/start_server.sh"
    exit 1
    ;;
esac

echo ""
echo "running health check..."
python3 "$APP_DIR/scripts/server_health_check.py"
