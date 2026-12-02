#!/usr/bin/env python3
"""
Task 133 — Self-hosted PSX data feed (replaces the dead third-party provider).

Two free sources, each doing what it verifiably does best (live-tested
2 Dec 2026):

  1. Intraday snapshots — PSX DPS trading board via the maintained
     open-source `psxdata` library (GitHub v1.5.0), which handles the
     X-Req-Id token PSX has required since 24 Sep 2026. ONE board call
     returns the whole ready market (~494 symbols: bid/offer/LDCP/change/
     live volume). Poll cadence 120s during market hours — the same
     cadence Task 108's worker was designed for.

  2. EOD history — PSX Lens (https://api.psxlens.com, keyless). Its bars
     were verified against official PSX figures (OGDC 1 Dec 2026:
     C 308.78, Vol 771,711 — exact match). The old provider
     (psxdata-api.fastapicloud.dev) is NOT used: its EOD frontier froze
     at 26 Nov 2026, its last bar was a partial intraday snapshot
     mislabelled as EOD, and its /quote endpoint returns 503 since the
     DPS token change. The psxdata library's own historical route
     (dps.psx.com.pk/historical) also currently fails, so DPS is used
     only for the live board + quotes, where it works.

Storage: the app's own SQLite DB.
  - IntradaySnapshot (new table) — one row per symbol per board poll.
  - OhlcvBar (existing) — EOD bars upserted with source="psxlens".

Usage (run with the feed venv python):
  .venv-feed/bin/python scripts/task133_feed.py board-once
  .venv-feed/bin/python scripts/task133_feed.py eod [--limit 15]
  .venv-feed/bin/python scripts/task133_feed.py daemon

Daemon behaviour (Asia/Karachi):
  Mon–Fri 09:15–15:45  board poll every 120s
  daily at/after 17:00 EOD harvest (once per calendar day)
  otherwise idle-check every 60s
State is written to data/task133_feed_state.json after every cycle.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone

PKT = timezone(timedelta(hours=5))
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("TASK133_DB", os.path.join(REPO, "db", "custom.db"))
STATE_PATH = os.path.join(REPO, "data", "task133_feed_state.json")
LENS_BASE = "https://api.psxlens.com"
BOARD_POLL_SECONDS = 120


def now_pkt() -> datetime:
    return datetime.now(PKT)


def log(msg: str) -> None:
    print(f"[{now_pkt().isoformat(timespec='seconds')}] {msg}", flush=True)


def db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH, timeout=60)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute(
        """
        CREATE TABLE IF NOT EXISTS IntradaySnapshot (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            symbol    TEXT    NOT NULL,
            ts        TEXT    NOT NULL,  -- PKT ISO timestamp of the poll
            price     REAL,              -- last/current price (LDCP + change)
            bid       REAL,
            offer     REAL,
            ldcp      REAL,
            changePct REAL,
            volume    REAL,
            source    TEXT    NOT NULL DEFAULT 'dps_board'
        )
        """
    )
    con.execute("CREATE INDEX IF NOT EXISTS idx_snap_symbol_ts ON IntradaySnapshot(symbol, ts)")
    con.execute("CREATE INDEX IF NOT EXISTS idx_snap_ts ON IntradaySnapshot(ts)")
    return con


def write_state(patch: dict) -> None:
    state = {}
    if os.path.exists(STATE_PATH):
        try:
            state = json.load(open(STATE_PATH))
        except Exception:
            state = {}
    state.update(patch)
    state["updated_at"] = now_pkt().isoformat(timespec="seconds")
    tmp = STATE_PATH + ".tmp"
    json.dump(state, open(tmp, "w"), indent=1)
    os.replace(tmp, STATE_PATH)


# ─── Intraday board ──────────────────────────────────────────────────────────

def board_once(con: sqlite3.Connection) -> int:
    """Fetch the DPS ready-market board once; store one snapshot per symbol."""
    from psxdata.scrapers.realtime import RealtimeScraper

    df = RealtimeScraper().fetch("REG", "main")
    if df is None or len(df) == 0:
        log("board: EMPTY response from DPS")
        return 0
    ts = now_pkt().isoformat(timespec="seconds")
    rows = []
    for _, r in df.iterrows():
        ldcp = r.get("ldcp")
        change = r.get("change")
        if ldcp is None or str(ldcp) == "nan":
            continue
        price = float(ldcp) + float(change or 0)
        rows.append((
            str(r["symbol"]).upper(), ts, price,
            _f(r.get("bid_price")), _f(r.get("offer_price")), float(ldcp),
            (float(change) / float(ldcp) * 100.0) if ldcp else None,
            _f(r.get("volume")), "dps_board",
        ))
    con.executemany(
        "INSERT INTO IntradaySnapshot (symbol, ts, price, bid, offer, ldcp, changePct, volume, source)"
        " VALUES (?,?,?,?,?,?,?,?,?)",
        rows,
    )
    con.commit()
    log(f"board: stored {len(rows)} snapshots @ {ts}")
    write_state({"last_board_poll": ts, "last_board_rows": len(rows)})
    return len(rows)


def _f(v):
    try:
        if v is None or str(v) == "nan":
            return None
        return float(v)
    except Exception:
        return None


# ─── EOD harvest (PSX Lens) ──────────────────────────────────────────────────

def eod_harvest(con: sqlite3.Connection, limit: int = 15) -> dict:
    import requests

    syms = [r[0] for r in con.execute("SELECT DISTINCT symbol FROM OhlcvBar ORDER BY symbol")]
    log(f"eod: harvesting {len(syms)} symbols from PSX Lens (limit={limit})")
    sess = requests.Session()
    sess.headers["User-Agent"] = "LatentFeed/1.0 (task133)"
    upserts = 0
    skipped_null = 0
    covered_dates: dict[str, int] = {}
    failed = []
    for i, sym in enumerate(syms):
        try:
            resp = None
            for attempt in range(3):  # egress proxy is flaky — retry with backoff
                try:
                    resp = sess.get(f"{LENS_BASE}/v1/prices/{sym}", params={"limit": limit}, timeout=20)
                    break
                except Exception:
                    if attempt == 2:
                        raise
                    time.sleep(2 * (attempt + 1))
            if resp is None or resp.status_code != 200:
                failed.append(sym)
                continue
            bars = (resp.json() or {}).get("data") or []
            for b in bars:
                if None in (b.get("open"), b.get("high"), b.get("low"), b.get("close")):
                    skipped_null += 1  # Lens has null high/low for some illiquid/old rows; never fabricate a range
                    continue
                con.execute(
                    "INSERT INTO OhlcvBar (symbol, date, open, high, low, close, volume, source, updatedAt)"
                    " VALUES (?,?,?,?,?,?,?,?,?)"
                    " ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, high=excluded.high,"
                    " low=excluded.low, close=excluded.close, volume=excluded.volume,"
                    " source=excluded.source, updatedAt=excluded.updatedAt",
                    (sym, b["date"], b["open"], b["high"], b["low"], b["close"],
                     b.get("volume") or 0, "psxlens", now_pkt().isoformat(timespec="seconds")),
                )
                upserts += 1
                covered_dates[b["date"]] = covered_dates.get(b["date"], 0) + 1
        except Exception as e:
            failed.append(sym)
            log(f"eod: {sym} failed: {type(e).__name__} {str(e)[:120]}")
        con.commit()  # per-symbol commit: no long write locks, resumable progress
        if (i + 1) % 100 == 0:
            log(f"eod: {i + 1}/{len(syms)} symbols, {upserts} bars so far")
        time.sleep(0.55)  # stay well under the 120 req/min keyless limit
    con.commit()
    frontier = con.execute("SELECT MAX(date) FROM OhlcvBar").fetchone()[0]
    summary = {
        "eod_last_run": now_pkt().isoformat(timespec="seconds"),
        "eod_symbols": len(syms),
        "eod_bars_upserted": upserts,
        "eod_bars_skipped_null_ohlc": skipped_null,
        "eod_failed_symbols": len(failed),
        "db_frontier": frontier,
        "recent_coverage": {d: covered_dates[d] for d in sorted(covered_dates)[-6:]},
    }
    write_state(summary)
    log(f"eod: done — {upserts} bars, frontier={frontier}, failed={len(failed)}")
    return summary


# ─── Today's EOD bar from DPS historical (available minutes after close) ────

def today_sweep(con: sqlite3.Connection, workers: int = 6) -> dict:
    """Fetch DPS historical for every board symbol and insert only bars dated
    AFTER each symbol's current DB frontier (in practice: today's bar, which
    PSX Lens only publishes later in the evening). Existing rows are never
    overwritten — the two sources differ slightly on some sessions (e.g.
    OGDC 27 Nov 2026: DPS close 310.02 vs Lens/official 309.99), so the
    first writer wins and provenance stays in the `source` column."""
    from concurrent.futures import ThreadPoolExecutor
    from psxdata import PSXClient

    syms = [r[0] for r in con.execute(
        "SELECT symbol FROM (SELECT symbol, MAX(ts) mt FROM IntradaySnapshot GROUP BY symbol) ORDER BY symbol")]
    if not syms:
        syms = [r[0] for r in con.execute("SELECT DISTINCT symbol FROM OhlcvBar ORDER BY symbol")]
    frontier = {s: d for s, d in con.execute(
        "SELECT symbol, MAX(date) FROM OhlcvBar GROUP BY symbol")}
    log(f"today-sweep: {len(syms)} symbols via DPS historical (workers={workers})")

    def fetch(sym):
        try:
            df = PSXClient().stocks(sym)
            out = []
            for _, b in df.iterrows():
                d = str(b["date"])[:10]
                if d > (frontier.get(sym) or ""):
                    out.append((sym, d, float(b["open"]), float(b["high"]), float(b["low"]),
                                float(b["close"]), float(b.get("volume") or 0), "dps"))
            return sym, out, None
        except Exception as e:
            return sym, [], f"{type(e).__name__}: {str(e)[:120]}"

    inserted = 0
    failed = 0
    dates: dict[str, int] = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for sym, rows, err in ex.map(fetch, syms):
            if err:
                failed += 1
                continue
            for row in rows:
                con.execute(
                    "INSERT OR IGNORE INTO OhlcvBar (symbol, date, open, high, low, close, volume, source, updatedAt)"
                    " VALUES (?,?,?,?,?,?,?,?,?)",
                    (*row, now_pkt().isoformat(timespec="seconds")),
                )
                inserted += 1
                dates[row[1]] = dates.get(row[1], 0) + 1
            con.commit()
    new_frontier = con.execute("SELECT MAX(date) FROM OhlcvBar").fetchone()[0]
    summary = {"today_sweep_at": now_pkt().isoformat(timespec="seconds"),
               "today_sweep_inserted": inserted, "today_sweep_failed": failed,
               "today_sweep_dates": dates, "db_frontier": new_frontier}
    write_state(summary)
    log(f"today-sweep: done — inserted={inserted}, failed={failed}, frontier={new_frontier}, dates={dates}")
    return summary


# ─── Daemon ──────────────────────────────────────────────────────────────────

def daily_paper_cycle() -> None:
    """After the EOD data lands: chunked predictions (481 liquid symbols),
    risk levels, the prospective paper-trading lifecycle, and the GLM
    outcome-tracker refresh. Each step is idempotent; a failed step is
    logged and never blocks the feed."""
    import subprocess
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    env = dict(os.environ, DATABASE_URL=f"file:{os.path.join(root, 'db', 'custom.db')}",
               TMPDIR="/home/hatch/workspace/.tmp")
    steps = [
        ["bash", "run_prediction_chunks.sh"],
        ["bun", "scripts/compute_risk_levels.ts"],
        ["bun", "scripts/task133_glm_to_paper.ts"],
        ["bun", "scripts/prospective_paper_trading.ts"],
        [os.path.join(root, ".venv-ml", "bin", "python"), "scripts/task112_build_report.py"],
    ]
    for cmd in steps:
        try:
            r = subprocess.run(cmd, cwd=root, env=env, capture_output=True, text=True, timeout=3600)
            tail = (r.stdout or "").strip().splitlines()[-1:] or [""]
            log(f"daily-cycle: {' '.join(cmd[1:]) or cmd[0]} rc={r.returncode} {tail[0][:160]}")
        except Exception as e:
            log(f"daily-cycle: {cmd} failed: {type(e).__name__} {str(e)[:160]}")


def daemon() -> None:
    con = db()
    log("daemon: started (board 09:15–15:45 Mon–Fri every 120s; intraday paper cycle every ~30 min in market hours; EOD at/after 17:00)")
    last_eod_date = None
    last_intraday_cycle = 0.0
    cycle_proc = None
    while True:
        try:
            t = now_pkt()
            hm = t.hour * 60 + t.minute
            if t.weekday() < 5 and 9 * 60 + 15 <= hm <= 15 * 60 + 45:
                board_once(con)
                # Intraday paper-trading advancement: exits are judged on the
                # live snapshot path the SAME day (first touch), not left to
                # the evening EOD run. Non-blocking: polling continues while
                # the lifecycle subprocess runs.
                if time.time() - last_intraday_cycle >= 1800 and (cycle_proc is None or cycle_proc.poll() is not None):
                    import subprocess
                    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                    env = dict(os.environ, DATABASE_URL=f"file:{os.path.join(root, 'db', 'custom.db')}")
                    cycle_proc = subprocess.Popen(
                        ["bun", "scripts/prospective_paper_trading.ts"], cwd=root, env=env,
                        stdout=open(os.path.join(root, "intraday_cycle.log"), "a"),
                        stderr=subprocess.STDOUT)
                    last_intraday_cycle = time.time()
                    log("daemon: intraday paper cycle started (advances open trades on the live snapshot path)")
                time.sleep(BOARD_POLL_SECONDS)
                continue
            if hm >= 17 * 60 and last_eod_date != t.date():
                today_sweep(con)   # today's bar from DPS (Lens publishes it later)
                eod_harvest(con)   # Lens refresh of the recent window (overwrites with its values where present)
                last_eod_date = t.date()
                daily_paper_cycle()  # Task 133: predictions -> risk levels -> paper lifecycle -> GLM tracker
            time.sleep(60)
        except KeyboardInterrupt:
            log("daemon: stopped by signal")
            return
        except Exception as e:
            log(f"daemon: cycle error: {type(e).__name__} {str(e)[:200]} — retry in 60s")
            time.sleep(60)


def main() -> int:
    ap = argparse.ArgumentParser(description="Task 133 self-hosted PSX feed")
    ap.add_argument("cmd", choices=["board-once", "eod", "daemon", "today-sweep"])
    ap.add_argument("--limit", type=int, default=15, help="EOD bars per symbol to fetch")
    args = ap.parse_args()
    con = db()
    if args.cmd == "board-once":
        return 0 if board_once(con) > 0 else 1
    if args.cmd == "eod":
        eod_harvest(con, limit=args.limit)
        return 0
    if args.cmd == "today-sweep":
        today_sweep(con)
        return 0
    daemon()
    return 0


if __name__ == "__main__":
    sys.exit(main())
