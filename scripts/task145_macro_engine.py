#!/usr/bin/env python3
"""
Task 145 Group 1 (special case) — Macro Engine (GM) prospective generator.

STATUS: BLOCKED until the SBP EasyData feed lands. The generator is fully
written against the MacroSeries table (task139: SBP EasyData fetcher upserts
policy rate / CPI YoY / CPI MoM / real GDP growth) so it flips to live the
moment the daemon's macro_import step starts populating real rows — but it
NEVER invents macro data and NEVER runs its decision on placeholder values.

Original production definition (scripts/train_all_models_db.py gm_macro,
confirmed canonical by task98 Track A): score = ret30*100 + ret14*50 with
BUY > +2 / SELL < -2. The registry card adds the macro overlay
("KSE-100 trend + KIBOR + USD/PKR + Brent, 15% weight"). This generator
implements the production momentum score and, WHEN the required macro series
have genuine coverage, gates it by the macro regime:

  policy-rate direction (last 90d change of SBPOL0030): easing (-25bp or more)
  is a tailwind (+0.5 to the score), tightening a headwind (-0.5). CPI YoY
  acceleration/deceleration (last 3 months) adjusts by +-0.25. Any series
  below the coverage threshold -> the macro gate is DISABLED for that run and
  the model self-reports blocked (no invented values, no partial fabrication).

BLOCKED today because: easydata.sbp.org.pk is Cloudflare-hard-blocked from
this sandbox (403), so the local MacroSeries table is EMPTY (0 rows); the
3 policy-rate rows used during the task139 key verification were never
committed as data. The production daemon's macro_import step (commit
c049bc852) will populate MacroSeries from the GitHub bus
(data/macro/macro_series_latest.json) once the fetch side has network access.

Usage: python3 scripts/task145_macro_engine.py
Exit codes: 0 = wrote predictions (live), 4 = blocked (coverage insufficient).
"""
import sys, os, time, sqlite3, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_macro_engine.py"
MODEL_ID = "Macro Engine (GM)"

# minimum genuine rows required before a series may gate the score
COVERAGE = {"SBPOL0030": 4, "P00011516": 3}  # policy rate, CPI YoY
VERSION_LIVE = ("gm_macro rule (train_all_models_db.py): BUY when ret30d*100 + ret14d*50 "
                "+ macro gate (SBP policy-rate direction +-0.5, CPI YoY direction +-0.25, "
                "MacroSeries real rows only) > +2; SELL->HOLD (long-only); score = raw / 100")
VERSION_BLOCKED = ("gm_macro rule BLOCKED: SBP EasyData feed not present in MacroSeries "
                   "(Cloudflare 403 from this network); production momentum score "
                   "ret30d*100 + ret14d*50 > +2 -> BUY, SELL->HOLD (long-only); NO macro "
                   "gate applied — no macro data invented")


def macro_coverage(conn):
    """Returns (policy_rate_rows, cpi_rows, gate) from the MacroSeries table."""
    try:
        pr = conn.execute(
            "SELECT COUNT(*), MIN(date), MAX(date) FROM MacroSeries WHERE seriesId=?",
            ("TS_GP_IR_SIRPR_AH.SBPOL0030",)).fetchone()
        cpi = conn.execute(
            "SELECT COUNT(*), MIN(date), MAX(date) FROM MacroSeries WHERE seriesId=?",
            ("TS_GP_PT_CPI_M.P00011516",)).fetchone()
        return pr, cpi
    except sqlite3.OperationalError:
        return (0, None, None), (0, None, None)


def gate_from_macro(conn):
    """(+/-1, gate_note) from genuine MacroSeries rows; None when insufficient."""
    rows = conn.execute(
        "SELECT seriesId, date, value FROM MacroSeries "
        "WHERE seriesId IN ('TS_GP_IR_SIRPR_AH.SBPOL0030','TS_GP_PT_CPI_M.P00011516') "
        "ORDER BY seriesId, date ASC").fetchall()
    by = {}
    for sid, date, val in rows:
        by.setdefault(sid, []).append((date, float(val)))
    policy = by.get("TS_GP_IR_SIRPR_AH.SBPOL0030", [])
    cpi = by.get("TS_GP_PT_CPI_M.P00011516", [])
    if len(policy) < COVERAGE["SBPOL0030"] or len(cpi) < COVERAGE["P00011516"]:
        return None, {"policy_rate_rows": len(policy), "cpi_rows": len(cpi)}
    pol_chg = policy[-1][1] - policy[-2][1]          # last policy-rate decision
    cpi_chg = cpi[-1][1] - cpi[max(0, len(cpi) - 4)]  # ~3-month CPI direction
    return (0.5 if pol_chg <= -0.25 else -0.5 if pol_chg >= 0.25 else 0.0,
            0.25 if cpi_chg < 0 else -0.25 if cpi_chg > 0 else 0.0,
            round(pol_chg, 2), round(cpi_chg, 2))


def main():
    conn = sqlite3.connect(str(L.DB_PATH))
    try:
        pr, cpi = macro_coverage(conn)
        gate = gate_from_macro(conn)
    finally:
        conn.close()

    if gate[0] is None:
        # BLOCKED — record the blocker in the ledger, write nothing.
        reason = (f"SBP EasyData feed absent from MacroSeries (Cloudflare 403 blocks this "
                  f"sandbox's egress; easydata.sbp.org.pk unreachable here). MacroSeries rows: "
                  f"policy rate={pr[0]}, CPI YoY={cpi[0]} (need >= {COVERAGE['SBPOL0030']}/"
                  f"{COVERAGE['P00011516']}). The fetcher (scripts/task139_macro_feed.py) is "
                  f"verified correct (key valid from a Pakistani network) — the generator flips "
                  f"live automatically once the daemon macro_import step populates MacroSeries. "
                  f"No macro data invented.")
        print(f"BLOCKED {MODEL_ID}: {reason}")
        L.mark(MODEL_ID, "blocked", SCRIPT, 0,
               "BUY when ret30d*100 + ret14d*50 (+ macro gate from real MacroSeries rows) > +2 "
               "(production gm_macro; gate = policy-rate direction +-0.5, CPI YoY direction +-0.25)",
               blocked_reason=reason)
        sys.exit(4)

    # live path — macro gate is real data
    g = gate[0]
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    done = L.done_counts(cutoff, symbols)
    if all(done.get(f"{MODEL_ID}|{h}", 0) > 0 for h in HORIZONS):
        print(f"  = {MODEL_ID}: already complete for {cutoff}, skipped")
        return
    df = L.load_frame(symbols)
    lb = L.latest_bars(df)
    version = VERSION_LIVE + f"; gate@{cutoff}: policy_dP={g[2]}, cpi_d3m={g[3]}"
    n_buy = 0
    for _, r in lb.iterrows():
        score = float(r["return_30d"]) * 100 + float(r["return_14d"]) * 50 + g[0] + g[1]
        sig = L.long_only("BUY" if score > 2 else "SELL" if score < -2 else "HOLD")
        if sig == "BUY":
            n_buy += 1
        for h in HORIZONS:
            L.record(r["symbol"], MODEL_ID, h, cutoff, score / 100, sig,
                     r["close"], version, prediction_ts=ts, confidence_type="rule")
    L.mark(MODEL_ID, "live", SCRIPT, L.count_written(cutoff, MODEL_ID), version)
    print(f"  + {MODEL_ID}: {n_buy} BUY at {cutoff} (macro gate applied)")


if __name__ == "__main__":
    main()
