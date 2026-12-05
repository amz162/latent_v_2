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

GIT_CRED = "store --file=/home/hatch/workspace/latent-v2/.git/credentials"


def _git(*args: str) -> tuple[int, str]:
    import subprocess
    r = subprocess.run(["git", "-c", f"credential.helper={GIT_CRED}", *args],
                       cwd=REPO, capture_output=True, text=True, timeout=900)
    return r.returncode, (r.stdout + r.stderr).strip()[-300:]


def git_bus_pull() -> None:
    """z.ai bus (inbound): fetch GLM decision files the z.ai-side run pushed."""
    try:
        rc, out = _git("pull", "--ff-only", "origin", "main")
        log(f"git bus pull rc={rc}: {out.splitlines()[-1] if out else ''}")
    except Exception as e:  # noqa: BLE001
        log(f"git bus pull failed: {e}")


def git_bus_push() -> None:
    """z.ai bus (outbound): refresh the DB snapshot from the live DB and push
    the data files the z.ai-side GLM run needs (DB snapshot, financials,
    news cache, GLM tracker outputs). Data only — code changes stay
    deliberate manual commits."""
    import gzip
    import shutil
    try:
        tmp = os.path.join(REPO, "db", "_bus_snapshot.db")
        src = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
        dst = sqlite3.connect(str(tmp))
        with dst:
            src.backup(dst)
        dst.close(); src.close()
        with open(tmp, "rb") as f_in, gzip.open(os.path.join(REPO, "db", "custom.db.gz"), "wb", compresslevel=6) as f_out:
            shutil.copyfileobj(f_in, f_out, 1024 * 1024)
        os.unlink(tmp) if os.path.exists(tmp) else None
    except Exception as e:  # noqa: BLE001
        log(f"git bus: snapshot refresh failed: {e}")
        return
    paths = ["db/custom.db.gz", "data/cache/task111/news", "data/news",
             "data/financials", "data/backtest_reports/task112",
             "data/companies.json", "data/company_fundamentals.json",
             "data/sector_multiples.json"]
    _git("add", *paths)
    _rc, out = _git("status", "--porcelain", "--", *paths)
    if not out:
        log("git bus push: nothing new")
        return
    rc, out = _git("commit", "-m", f"data bus: nightly {datetime.now(PKT).strftime('%Y-%m-%d')}", "--", *paths)
    if rc != 0:
        log(f"git bus commit failed: {out}")
        return
    rc, out = _git("push", "origin", "main")
    log(f"git bus push rc={rc}: {out.splitlines()[-1] if out else ''}")


def news_fetch() -> None:
    """Dawn / Business Recorder / The News RSS -> GLM news cache (deduped,
    source-labelled). See scripts/task133_news.py."""
    import subprocess
    try:
        r = subprocess.run([os.path.join(REPO, ".venv-feed", "bin", "python"),
                            os.path.join(REPO, "scripts", "task133_news.py")],
                           capture_output=True, text=True, timeout=600)
        tail = (r.stdout.strip().splitlines() or [""])[-1]
        log(f"news fetch rc={r.returncode}: {tail}")
    except Exception as e:  # noqa: BLE001
        log(f"news fetch failed: {e}")


def glm_watchdog() -> None:
    """Warn loudly if the newest REAL GLM decision is >48h old — that
    means the z.ai-side nightly schedule (GLM_SCHEDULER.md) is paused,
    expired or failing. Silence = the loop is alive."""
    import glob as _glob

    hist_dir = os.path.join(REPO, "data/backtest_reports/task112/llm_signal_history")
    newest = None
    for fp in _glob.glob(os.path.join(hist_dir, "*.json")):
        try:
            with open(fp) as f:
                r = json.load(f)
        except Exception:  # noqa: BLE001
            continue
        if r.get("recordType") == "REAL_LLM_DECISION" and r.get("provider") == "zai":
            ts = r.get("decisionTimestamp") or ""
            if ts and (newest is None or ts > newest):
                newest = ts
    if newest is None:
        log("GLM WATCHDOG: no REAL GLM decisions found at all — the z.ai-side run has never delivered")
        return
    try:
        age_h = (datetime.now(PKT) - datetime.fromisoformat(newest.replace("Z", "+00:00"))).total_seconds() / 3600
    except Exception:  # noqa: BLE001
        return
    if age_h > 48:
        log(f"GLM WATCHDOG: newest REAL GLM decision is {age_h:.0f}h old ({newest}) — check the z.ai-side schedule (GLM_SCHEDULER.md)")
    else:
        log(f"GLM watchdog ok: newest REAL decision {age_h:.0f}h old")


def daily_paper_cycle() -> None:
    """After the EOD data lands: chunked predictions (481 liquid symbols),
    risk levels, the prospective paper-trading lifecycle, and the GLM
    outcome-tracker refresh. Each step is idempotent; a failed step is
    logged and never blocks the feed."""
    import subprocess
    git_bus_pull()   # z.ai bus inbound: GLM decisions pushed from the z.ai run
    try:
        _con = db()
        predictions_import(_con)   # Task 165: merge z.ai prediction exports the pull just landed
        _con.close()
    except Exception as e:  # noqa: BLE001
        log(f"predictions_import failed: {e}")
    glm_watchdog()
    log("TIME_UP disabled per user instruction 2026-12-05 — trades resolve on price exits only")
    news_fetch()     # fresh Dawn/BR/The News cache for tonight's GLM evidence
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    env = dict(os.environ, DATABASE_URL=f"file:{os.path.join(root, 'db', 'custom.db')}",
               TMPDIR="/home/hatch/workspace/.tmp")
    steps = [
        ["bash", "run_prediction_chunks.sh"],
        ["bash", "run_prediction_chunks_tier1.sh"],
        ["bun", "scripts/task136_golden_cross_signals.ts"],
        ["bun", "scripts/task137_gc_trend_filter.ts"],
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
    git_bus_push()   # z.ai bus outbound: fresh DB + data for tonight's z.ai-side GLM run


class _DpsPost:
    """POST helper for DPS AJAX endpoints (announcements / payouts) built on
    the psxdata library's BaseScraper so the X-Req-Id token is handled."""

    def __init__(self):
        from psxdata.scrapers.base import BaseScraper

        class _P(BaseScraper):
            def post(self, path, data):
                return self._request("POST", "https://dps.psx.com.pk" + path, data=data).text

        self._p = _P()

    def post(self, path, data):
        return self._p.post(path, data)


def _classify_announcement(title: str) -> str:
    t = title.lower()
    if "other than financial results" in t:
        return "other"
    if "dividend" in t or "payout" in t:
        return "dividend"
    if "financial result" in t or "results for" in t or "quarterly" in t or "accounts for" in t:
        return "result"
    if "annual general meeting" in t or "agm" in t or "extraordinary general" in t or "eogm" in t:
        return "agm"
    return "other"


def announcements_harvest(con: sqlite3.Connection, pages: int = 20) -> dict:
    """Company announcements from POST dps.psx.com.pk/announcements into the
    existing CompanyAnnouncement table (source='dps')."""
    import hashlib
    from bs4 import BeautifulSoup

    dps = _DpsPost()
    inserted = seen = 0
    for page in range(pages):
        html = dps.post("/announcements", {
            "type": "C", "symbol": "", "query": "", "count": "50",
            "offset": str(page * 50), "date_from": "", "date_to": "", "page": "annc"})
        soup = BeautifulSoup(html, "html.parser")
        rows = soup.select("table tbody tr") or soup.select("table tr")
        batch = 0
        for tr in rows:
            tds = tr.find_all("td")
            if len(tds) < 5:
                continue
            date_s, time_s, symbol, name, title = (tds[i].get_text(strip=True) for i in range(5))
            a = tr.find("a", href=True)
            pdf = a["href"] if a else None
            if pdf and pdf.startswith("/"):
                pdf = "https://dps.psx.com.pk" + pdf
            try:
                dt = datetime.strptime(f"{date_s} {time_s}", "%b %d, %Y %I:%M %p").replace(tzinfo=PKT)
                pub_ms = int(dt.timestamp() * 1000)
                raw = f"{date_s} {time_s}"
            except ValueError:
                pub_ms, raw = None, f"{date_s} {time_s}"
            h = hashlib.sha1(f"{symbol}|{raw}|{title}".encode()).hexdigest()[:24]
            url = pdf or f"https://dps.psx.com.pk/announcements/companies#dps_{h}"
            cur = con.execute(
                "INSERT OR IGNORE INTO CompanyAnnouncement"
                " (id, symbol, company, source, kind, title, url, pdfUrl, publishedAt, publishedRaw, fetchedAt, createdAt)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (f"dps_{h}", symbol, name, "dps", _classify_announcement(title), title,
                 url, pdf, pub_ms, raw, int(time.time() * 1000), int(time.time() * 1000)))
            inserted += cur.rowcount
            batch += 1
            seen += 1
        con.commit()
        if batch < 50:
            break
    log(f"announcements: {seen} rows read, {inserted} new (source=dps)")
    return {"seen": seen, "inserted": inserted}


def payouts_harvest(con: sqlite3.Connection, pages: int = 10) -> dict:
    """Dividend payouts from POST dps.psx.com.pk/payouts (the PSX website's
    Payouts tab data) into DividendPayout."""
    import hashlib
    from psxdata.parsers.html import parse_html_table

    dps = _DpsPost()
    inserted = seen = 0
    for page in range(pages):
        html = dps.post("/payouts", {"symbol": "", "count": "100", "offset": str(page * 100)})
        rows = parse_html_table(html)
        for r in rows:
            sym = (r.get("symbol") or "").strip()
            ann = (r.get("dividend_announcement") or "").strip()
            at = (r.get("date_time_of_announcement") or "").strip()
            if not sym or not ann:
                continue
            try:
                iso = datetime.strptime(at, "%B %d, %Y %I:%M %p").strftime("%Y-%m-%d")
            except ValueError:
                iso = None
            h = hashlib.sha1(f"{sym}|{at}|{ann}".encode()).hexdigest()[:24]
            cur = con.execute(
                "INSERT OR IGNORE INTO DividendPayout"
                " (id, symbol, company, sector, announcement, announcedAt, announcedDate, bookClosure, createdAt)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (h, sym, r.get("company"), r.get("sector"), ann, at, iso,
                 r.get("book_closure_date"), datetime.now(timezone.utc).isoformat()))
            inserted += cur.rowcount
            seen += 1
        con.commit()
        if len(rows) < 100:
            break
    log(f"payouts: {seen} rows read, {inserted} new")
    return {"seen": seen, "inserted": inserted}


def index_harvest(con: sqlite3.Connection) -> dict:
    """KSE100 / KSE30 / ALLSHR daily levels from DPS (psxdata stocks())
    into IndexBar — keeps /api/psx/index-return off the dead provider."""
    from psxdata import stocks as psx_stocks

    total = 0
    for sym in ("KSE100", "KSE30", "ALLSHR", "KMI30"):
        try:
            df = psx_stocks(sym, cache=False)
        except Exception as e:  # noqa: BLE001
            log(f"index harvest {sym} failed: {e}")
            continue
        n = 0
        for _, r in df.iterrows():
            d = str(r["date"])[:10]
            cur = con.execute(
                "INSERT OR IGNORE INTO IndexBar (id, symbol, date, open, high, low, close, volume, source)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (f"{sym}|{d}", sym, d, float(r["open"]), float(r["high"]), float(r["low"]),
                 float(r["close"]), float(r.get("volume") or 0), "dps"))
            n += cur.rowcount
        con.commit()
        total += n
        log(f"index harvest {sym}: {n} new bars")
    return {"inserted": total}


def macro_import(con: sqlite3.Connection) -> dict:
    """Task 139 — import SBP macro rows that arrive via the GitHub bus.

    SBP EasyData is Cloudflare-blocked from this sandbox, so the fetch
    runs on the z.ai side (scripts/task139_macro_feed.py logic) which
    pushes data/macro/macro_series_latest.json; this step upserts those
    rows into MacroSeries. Absent file = no-op. Idempotent.
    """
    import hashlib
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "data", "macro", "macro_series_latest.json")
    if not os.path.exists(path):
        return {"imported": 0, "reason": "no bus file"}
    try:
        payload = json.loads(open(path).read())
        rows = payload.get("rows") or []
    except Exception as e:
        log(f"macro_import: unreadable bus file: {e}")
        return {"imported": 0, "reason": "bad file"}
    n = 0
    for row in rows:
        try:
            sid, date, value = row["seriesId"], str(row["date"])[:10], float(row["value"])
        except Exception:
            continue
        rid = hashlib.sha1(f"{sid}|{date}".encode()).hexdigest()[:24]
        con.execute(
            """INSERT INTO MacroSeries (id, seriesId, name, date, value, unit, source, fetchedAt)
               VALUES (?,?,?,?,?,?, 'sbp_easydata', datetime('now'))
               ON CONFLICT(seriesId, date) DO UPDATE SET value=excluded.value,
                 name=excluded.name, unit=excluded.unit, fetchedAt=excluded.fetchedAt""",
            (rid, sid, row.get("name"), date, value, row.get("unit")))
        n += 1
    con.commit()
    if n:
        log(f"macro_import: {n} macro rows upserted from the bus file")
    return {"imported": n}


def _bus_export_files(kind: str) -> list:
    """All bus export files for a kind ('predictions' | 'risk_levels'):
    the single file plus any .partN siblings, in stable order."""
    import glob as _glob
    bus = os.path.join(REPO, "data", "bus")
    files = set()
    for pat in (f"{kind}_export.jsonl.gz", f"{kind}_export.part*.jsonl.gz"):
        files.update(_glob.glob(os.path.join(bus, pat)))
    return sorted(files)


def _import_jsonl_gz(con: sqlite3.Connection, table: str, files: list) -> dict:
    """Insert rows from gzip JSONL export files into `table`, skipping
    rows that already exist (INSERT OR IGNORE against the table's
    unique keys). The column set is introspected from the live table;
    unknown JSON keys are ignored and missing nullable/defaulted
    columns are filled where the table requires them. Returns
    {read, inserted, skipped}."""
    import gzip
    import uuid
    cols = [r[1] for r in con.execute(f"PRAGMA table_info({table})")]
    colset = set(cols)
    read = inserted = skipped = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    for path in files:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:  # noqa: BLE001
                    skipped += 1
                    continue
                read += 1
                vals = {c: row[c] for c in cols if c in row and row[c] is not None}
                if table == "PredictionHistory":
                    if "dedupKey" in colset and not vals.get("dedupKey"):
                        # Established convention: symbol|modelId|{horizon}d|dataCutoff
                        vals["dedupKey"] = (f"{row.get('symbol')}|{row.get('modelId')}|"
                                            f"{row.get('horizon')}d|{row.get('dataCutoff')}")
                    if "dedupKey" not in colset:
                        # No dedupKey column: dedupe on the natural tuple.
                        hit = con.execute(
                            "SELECT 1 FROM PredictionHistory WHERE symbol=? AND modelId=?"
                            " AND horizon=? AND dataCutoff=? LIMIT 1",
                            (row.get("symbol"), row.get("modelId"),
                             row.get("horizon"), row.get("dataCutoff"))).fetchone()
                        if hit:
                            skipped += 1
                            continue
                if "id" in colset and not vals.get("id"):
                    vals["id"] = uuid.uuid4().hex
                for tc in ("createdAt", "updatedAt", "computedAt"):
                    if tc in colset and tc not in vals:
                        vals[tc] = now_iso
                names = list(vals.keys())
                cur = con.execute(
                    f"INSERT OR IGNORE INTO {table} ({', '.join(names)})"
                    f" VALUES ({', '.join('?' * len(names))})",
                    [vals[n] for n in names])
                if cur.rowcount == 1:
                    inserted += 1
                else:
                    skipped += 1
    return {"read": read, "inserted": inserted, "skipped": skipped}


def predictions_import(con: sqlite3.Connection) -> dict:
    """Task 165 — merge z.ai-side prediction exports that arrive via the
    GitHub bus into PredictionHistory / PredictionRiskLevels.

    The z.ai activation run (38 models, 54,834 rows @ 2026-12-03) lives
    only in the z.ai sandbox DB; instead of pushing a whole DB snapshot
    it exports row-level files — data/bus/predictions_export*.jsonl.gz
    and data/bus/risk_levels_export*.jsonl.gz (one JSON object per row,
    all columns) — which the daemon's nightly git pull lands here.
    Absent files = quiet no-op. Idempotent: dedupe on
    PredictionHistory.dedupKey (unique) / the (symbol, modelId,
    horizon, dataCutoff) tuple, and on PredictionRiskLevels.predictionId
    (unique). Existing rows are never overwritten or deleted."""
    totals = {}
    any_files = False
    for kind, table in (("predictions", "PredictionHistory"),
                        ("risk_levels", "PredictionRiskLevels")):
        files = _bus_export_files(kind)
        if not files:
            totals[table] = {"read": 0, "inserted": 0, "skipped": 0}
            continue
        any_files = True
        r = _import_jsonl_gz(con, table, files)
        totals[table] = r
        log(f"predictions_import: {table}: {r['read']} read / {r['inserted']} inserted"
            f" / {r['skipped']} skipped from {len(files)} file(s)")
    con.commit()
    if not any_files:
        log("predictions_import: no bus export — nothing to import")
    return totals


def market_meta() -> dict:
    """Nightly market metadata from the DPS screener + symbols list:
      data/companies.json           — every listed symbol + name + sector
      data/company_fundamentals.json — per symbol: sector, price, P/E,
                                       market cap, shares (= mcap/price),
                                       dividend yield
      data/sector_multiples.json    — per sector: median P/E (positive P/Es)
    These replace the dead psxdata-api upstreams behind /api/psx/companies,
    /api/psx/symbol-sectors, /api/psx/valuation and the fair-value route."""
    import statistics

    from psxdata import PSXClient

    c = PSXClient()
    syms = c.symbols(cache=False)
    scr = c.screener(cache=False)
    def _txt(v, fallback=""):
        try:
            import pandas as _pd
            if v is None or _pd.isna(v):
                return fallback
        except (TypeError, ValueError):
            pass
        return str(v)

    companies = []
    name_by_sym, sector_by_sym = {}, {}
    for _, r in syms.iterrows():
        s = str(r["symbol"])
        name_by_sym[s] = _txt(r.get("name"), s)
        sector_by_sym[s] = _txt(r.get("sector_name"))
        companies.append({"value": s, "label": name_by_sym[s],
                          "sector": sector_by_sym[s]})
    def _num(v):
        try:
            f = float(v)
            return None if f != f or f in (float("inf"), float("-inf")) else f
        except (TypeError, ValueError):
            return None

    fundamentals = {}
    sector_pes: dict[str, list[float]] = {}
    for _, r in scr.iterrows():
        s = str(r["symbol"])
        price = _num(r.get("price"))
        mcap = _num(r.get("market_cap"))
        pe = _num(r.get("pe_ratio"))
        sector = _txt(r.get("sector_name")) or sector_by_sym.get(s, "")
        fundamentals[s] = {
            "name": name_by_sym.get(s, s), "sector": sector, "price": price,
            "pe": pe, "marketCap": mcap,
            "shares": (mcap / price) if (mcap and price) else None,
            "dividendYield": _num(r.get("dividend_yield")),
        }
        if pe and pe > 0 and sector:
            sector_pes.setdefault(sector, []).append(pe)
    multiples = {sec: {"peMedian": round(statistics.median(v), 2), "count": len(v)}
                 for sec, v in sector_pes.items() if len(v) >= 3}
    data_dir = os.path.join(REPO, "data")
    for fname, payload in (("companies.json", companies),
                           ("company_fundamentals.json", fundamentals),
                           ("sector_multiples.json", multiples)):
        with open(os.path.join(data_dir, fname), "w") as f:
            json.dump(payload, f)
    # Task 135 — DB-first: the same metadata is upserted into
    # ListedSymbol / CompanyFundamental / SectorMultiple so routes serve
    # from the DB (fast, and available even if DPS is down tomorrow).
    # The symbols diff doubles as the new-listing (IPO) check.
    try:
        con = db()
        before = {r[0] for r in con.execute("SELECT symbol FROM ListedSymbol")}
        now_iso = datetime.now(PKT).isoformat()
        for _, r in syms.iterrows():
            s = str(r["symbol"])
            con.execute(
                "INSERT INTO ListedSymbol (symbol, name, sector, isEtf, isDebt, isGem, updatedAt)"
                " VALUES (?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET name=excluded.name,"
                " sector=excluded.sector, isEtf=excluded.isEtf, isDebt=excluded.isDebt,"
                " isGem=excluded.isGem, updatedAt=excluded.updatedAt",
                (s, name_by_sym.get(s, s), sector_by_sym.get(s, ""),
                 1 if r.get("is_etf") is True else 0,
                 1 if r.get("is_debt") is True else 0,
                 1 if r.get("is_gem") is True else 0, now_iso))
        for s, f in fundamentals.items():
            con.execute(
                "INSERT INTO CompanyFundamental (symbol, name, sector, price, pe, marketCap, shares, dividendYield, updatedAt)"
                " VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET name=excluded.name,"
                " sector=excluded.sector, price=excluded.price, pe=excluded.pe,"
                " marketCap=excluded.marketCap, shares=excluded.shares,"
                " dividendYield=excluded.dividendYield, updatedAt=excluded.updatedAt",
                (s, f["name"], f["sector"], f["price"], f["pe"], f["marketCap"],
                 f["shares"], f["dividendYield"], now_iso))
        for sec, m in multiples.items():
            con.execute(
                "INSERT INTO SectorMultiple (sector, peMedian, count, updatedAt) VALUES (?,?,?,?)"
                " ON CONFLICT(sector) DO UPDATE SET peMedian=excluded.peMedian,"
                " count=excluded.count, updatedAt=excluded.updatedAt",
                (sec, m["peMedian"], m["count"], now_iso))
        con.commit()
        new_syms = sorted({c["value"] for c in companies} - before) if before else []
        if new_syms:
            log(f"market meta: NEW listed symbols detected: {', '.join(new_syms[:20])}")
        con.close()
    except Exception as e:  # noqa: BLE001 — JSON files already written; DB is an accelerator
        log(f"market meta DB upsert failed: {e}")
    log(f"market meta: {len(companies)} companies, {len(fundamentals)} fundamentals, {len(multiples)} sector multiples")
    return {"companies": len(companies), "fundamentals": len(fundamentals), "sectors": len(multiples)}


# ---------------------------------------------------------------------------
# Task 152 — community scoring, price/announcement alerts, notifications.
# WhatsApp delivery is stubbed: dispatch_whatsapp() is the single place to
# wire a provider (Meta WhatsApp Business API) once the operator configures
# it; until then alerts land as in-app AppNotification rows only.
def dispatch_whatsapp(actor_id: str, text: str) -> None:
    log(f"whatsapp (not configured, in-app only) -> {actor_id}: {text[:80]}")


def _notify(con, actor_id, kind, title, body, symbol=None):
    import time as _t
    nid = "ntf_" + os.urandom(10).hex()
    con.execute(
        "INSERT INTO AppNotification (id, actorId, kind, title, body, symbol, isRead, createdAt) VALUES (?,?,?,?,?,?,0,?)",
        (nid, actor_id, kind, title, body, symbol, int(_t.time() * 1000)))
    con.commit()


def _first_touch_intraday(con, sym, date_str, direction, sl, tp):
    """Task 157: when a day's bar touches BOTH the SL and the TP of a trade
    call, walk that day's intraday snapshots in time order — the first
    snapshot price that crosses either level decides. Returns
    (status, level) or None when no snapshot crosses either level."""
    rows = con.execute(
        "SELECT price FROM IntradaySnapshot WHERE symbol=? AND substr(ts,1,10)=? AND price IS NOT NULL ORDER BY ts ASC",
        (sym, date_str)).fetchall()
    for (price,) in rows:
        if direction == "LONG":
            if price >= tp:
                return ("TP_HIT", tp)
            if price <= sl:
                return ("SL_HIT", sl)
        else:
            if price <= tp:
                return ("TP_HIT", tp)
            if price >= sl:
                return ("SL_HIT", sl)
    return None


def expire_trials(con) -> None:
    """Task 158c: revert free-Pro invite trials whose RewardGrant chain
    has fully expired. Mirrors expireTrials() in src/lib/latent/invite.ts:
    an actor is reverted only when (a) no grant is still active,
    (b) the latest chain started from BASIC (its prePlanKey), and
    (c) the actor's ProfileAccess is still STANDARD — a plan the user
    changed themselves in the meantime (e.g. PREMIUM) is left alone.
    DateTime columns are epoch-ms integers in this DB."""
    try:
        now_ms = int(time.time() * 1000)
        rows = con.execute(
            "SELECT actorId, MAX(expiresAt) FROM RewardGrant GROUP BY actorId"
        ).fetchall()
        reverted = 0
        for actor_id, max_exp in rows:
            if max_exp is None or max_exp > now_ms:
                continue  # a grant in this chain is still active
            if not actor_id.startswith("profile:"):
                continue  # local actors have no plan row
            start = con.execute(
                "SELECT prePlanKey FROM RewardGrant WHERE actorId = ? "
                "AND prePlanKey IS NOT NULL ORDER BY grantedAt DESC LIMIT 1",
                (actor_id,),
            ).fetchone()
            if not start or start[0] != "BASIC":
                continue
            profile_id = actor_id[len("profile:"):]
            cur = con.execute(
                "UPDATE ProfileAccess SET planKey = 'BASIC', updatedAt = ? "
                "WHERE profileId = ? AND planKey = 'STANDARD'",
                (now_ms, profile_id),
            )
            reverted += cur.rowcount
        if reverted:
            con.commit()
            log(f"expire_trials: reverted {reverted} expired invite trial(s) to BASIC")
    except Exception as e:
        log(f"expire_trials: skipped ({type(e).__name__} {str(e)[:120]})")


def score_trade_calls(con) -> None:
    """Task 157: resolve OPEN community trade calls by FIRST TOUCH of TP
    or SL. (Replaces the Task 152 30-day stance scoring — CommunityViewCall
    is dormant now and is neither written nor scored anymore.)

    Walk the symbol's daily bars from callDate (inclusive) forward. LONG:
    SL touched when low <= stopLoss, TP when high >= takeProfit; SHORT is
    mirrored. A day touching both is settled by the intraday snapshots
    (see _first_touch_intraday); with no intraday evidence the SL wins
    (conservative). TP pays round(10 x rMultiple) points, SL costs 10.
    Idempotent: only OPEN calls are walked and resolution flips status."""
    rows = con.execute(
        "SELECT id, actorId, symbol, direction, stopLoss, takeProfit, rMultiple, callDate FROM TradeCall WHERE status='OPEN'"
    ).fetchall()
    resolved = 0
    for cid, actor, sym, direction, sl, tp, rmult, call_date in rows:
        bars = con.execute(
            "SELECT date, high, low FROM OhlcvBar WHERE symbol=? AND date>=? ORDER BY date ASC",
            (sym, call_date)).fetchall()
        outcome = None
        for bdate, high, low in bars:
            if direction == "LONG":
                sl_hit = low <= sl
                tp_hit = high >= tp
            else:
                sl_hit = high >= sl
                tp_hit = low <= tp
            if not sl_hit and not tp_hit:
                continue
            if sl_hit and tp_hit:
                outcome = _first_touch_intraday(con, sym, bdate, direction, sl, tp) or ("SL_HIT", sl)
            elif tp_hit:
                outcome = ("TP_HIT", tp)
            else:
                outcome = ("SL_HIT", sl)
            break
        if not outcome:
            continue
        status, level = outcome
        pts = int(10 * rmult + 0.5) if status == "TP_HIT" else -10
        import time as _t
        con.execute(
            "UPDATE TradeCall SET status=?, points=?, resolvedPrice=?, resolvedAt=? WHERE id=? AND status='OPEN'",
            (status, pts, level, int(_t.time() * 1000), cid))
        con.execute(
            "UPDATE CommunityProfile SET points = points + ?, callsScored = callsScored + 1, callsHit = callsHit + ? WHERE actorId=?",
            (pts, 1 if status == "TP_HIT" else 0, actor))
        resolved += 1
    con.commit()
    if resolved:
        log(f"community: resolved {resolved} trade calls")


def check_price_alerts(con) -> None:
    """Fire ACTIVE price alerts against the latest intraday snapshot."""
    rows = con.execute(
        "SELECT id, actorId, symbol, direction, targetPrice FROM PriceAlert WHERE status='ACTIVE'"
    ).fetchall()
    for aid, actor, sym, direction, target in rows:
        snap = con.execute(
            "SELECT price FROM IntradaySnapshot WHERE symbol=? AND price IS NOT NULL ORDER BY ts DESC LIMIT 1",
            (sym,)).fetchone()
        if not snap:
            continue
        price = snap[0]
        hit = (direction == "ABOVE" and price >= target) or (direction == "BELOW" and price <= target)
        if hit:
            import time as _t
            con.execute("UPDATE PriceAlert SET status='TRIGGERED', triggeredAt=? WHERE id=?",
                        (int(_t.time() * 1000), aid))
            con.commit()
            msg = f"{sym} Rs {price:,.2f} par aa gaya hai (aap ka alert: {direction} Rs {target:,.2f})"
            _notify(con, actor, "PRICE_ALERT", f"Price Alert: {sym}", msg, sym)
            dispatch_whatsapp(actor, msg)


def notify_announcement_alerts(con, since_ms: int) -> None:
    """Notify AnnouncementAlert subscribers about announcements inserted
    after since_ms (captured before the harvest ran)."""
    rows = con.execute(
        "SELECT symbol, title FROM CompanyAnnouncement WHERE createdAt>? AND symbol IS NOT NULL",
        (since_ms,)).fetchall()
    sent = 0
    for sym, title in rows:
        subs = con.execute("SELECT actorId FROM AnnouncementAlert WHERE symbol=?", (sym,)).fetchall()
        for (actor,) in subs:
            _notify(con, actor, "ANNOUNCEMENT", f"{sym}: nayi announcement", (title or "")[:180], sym)
            sent += 1
    if sent:
        log(f"community: {sent} announcement-alert notifications sent")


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
                check_price_alerts(con)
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
                import time as _t0
                _ann_since = int(_t0.time() * 1000)
                _pre = con.execute("SELECT MAX(createdAt) FROM CompanyAnnouncement").fetchone()
                if _pre and _pre[0]: _ann_since = _pre[0]
                announcements_harvest(con)  # DPS company announcements -> CompanyAnnouncement
                notify_announcement_alerts(con, _ann_since)  # Task 152: alert subscribers
                payouts_harvest(con)        # DPS payouts tab -> DividendPayout
                index_harvest(con)          # KSE100/KSE30/ALLSHR levels -> IndexBar
                macro_import(con)           # SBP macro rows pushed via the bus -> MacroSeries
                market_meta()               # companies/fundamentals/sector multiples JSON
                last_eod_date = t.date()
                score_trade_calls(con)  # Task 157: resolve community trade calls on first TP/SL touch
                expire_trials(con)      # Task 158c: revert expired free-Pro invite trials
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
    ap.add_argument("cmd", choices=["board-once", "eod", "daemon", "today-sweep", "announcements", "payouts", "index", "meta", "predictions-import"])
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
    if args.cmd == "announcements":
        announcements_harvest(con)
        return 0
    if args.cmd == "payouts":
        payouts_harvest(con)
        return 0
    if args.cmd == "index":
        index_harvest(con)
        return 0
    if args.cmd == "meta":
        market_meta()
        return 0
    if args.cmd == "predictions-import":
        predictions_import(con)
        return 0
    daemon()
    return 0


if __name__ == "__main__":
    sys.exit(main())
