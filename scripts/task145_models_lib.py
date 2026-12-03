#!/usr/bin/env python3
"""
Task 145 — shared library for registry-model activation.

Every generator that activates a remaining registry model imports this module
so the store conventions stay identical to the core 5 (generate_live_predictions.py)
and the 18 Tier-1 (task138_tier1_models.py):

- Universe: manifest.universe.symbols, PREDICTION_MANIFEST env override
  (default data/backtest_reports/runs/liquid_all_20261202/manifest.json —
  the 481-symbol liquid universe, same manifests as the production chunks).
- Store: PredictionHistory via generate_live_predictions.record_prediction —
  dedupKey = symbol|modelId|horizon|dataCutoff, kind=prospective, idempotent.
- modelId: EXACT registry name. modelVersion: states the model's BUY rule.
- Horizons 5/10/21. Skip-if-complete: a (model, horizon) whose predictions for
  the current cutoff already cover every predictable symbol is not recomputed.
- Long-only store: the lifecycle (prospective-lifecycle.ts) only acts on
  signal="BUY"; a rule engine's SELL is recorded as HOLD with the negative
  score preserved in predictedReturn (documented per model in modelVersion).
- Status ledger: data/backtest_reports/models_activation_status.json —
  one entry per registry model (status live|blocked, script, predictions,
  BUY rule, blocked reason) updated by the mark() helper after each run.
"""
import os
import json
import time
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

import generate_live_predictions as glp
from walk_forward_backtesting import FC, load, add_features
from ml_integrity import add_forward_returns, add_target_maturity_dates, HORIZONS

DB_PATH = glp.DB_PATH
UNIVERSE_MANIFEST = Path(os.environ.get(
    "PREDICTION_MANIFEST",
    "data/backtest_reports/runs/liquid_all_20261202/manifest.json"))
STATUS_PATH = Path("data/backtest_reports/models_activation_status.json")
BUY_THRESHOLD_REG = glp.SIGNAL_THRESHOLD  # +1% forecast return -> BUY
RAM_FLOOR_MB = 1200  # same guard as run_prediction_chunks.sh


def ram_available_mb() -> int:
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1])
    except Exception:
        pass
    return RAM_FLOOR_MB + 1


def ram_ok() -> bool:
    return ram_available_mb() >= RAM_FLOOR_MB


def universe_symbols() -> list:
    manifest = json.loads(UNIVERSE_MANIFEST.read_text())
    syms = manifest.get("universe", {}).get("symbols") or manifest.get("symbols") or []
    if not syms:
        raise RuntimeError(f"manifest {UNIVERSE_MANIFEST} has no universe.symbols")
    return list(syms)


def latest_cutoff() -> str:
    d = glp.get_latest_cutoff(DB_PATH)
    if not d:
        raise RuntimeError("no OHLCV data in DB")
    return d


def cutoff_ms(cutoff: str) -> int:
    return int(pd.Timestamp(cutoff, tz="UTC").value // 10**6)


def load_frame(symbols) -> pd.DataFrame:
    """DB OHLCV + features + forward-return targets (immature left NaN)."""
    df = load(stocks=symbols, source="db")
    if df.empty:
        raise RuntimeError("no OHLCV rows loaded for the universe")
    df = add_forward_returns(df)
    df = add_target_maturity_dates(df)
    return df


def latest_bars(df: pd.DataFrame) -> pd.DataFrame:
    """The latest complete bar per symbol with finite features (the prediction row)."""
    lb = df.loc[df.groupby("symbol")["date"].idxmax()]
    return lb.dropna(subset=FC)


def done_counts(cutoff: str, symbols) -> dict:
    """(modelId|horizon) -> rows already written for this cutoff, universe-wide.
    Same skip-if-complete layout as task138_tier1_models.py."""
    conn = sqlite3.connect(str(DB_PATH))
    try:
        ph = ",".join("?" * len(symbols))
        rows = conn.execute(
            "SELECT modelId || '|' || horizon, COUNT(*) FROM PredictionHistory "
            f"WHERE dataCutoff=? AND symbol IN ({ph}) GROUP BY modelId, horizon",
            (cutoff, *symbols)).fetchall()
        return dict(rows)
    finally:
        conn.close()


def mark_done(done: dict, model_id: str, horizons=HORIZONS) -> bool:
    """True when every horizon of model_id is already fully covered."""
    return all(done.get(f"{model_id}|{h}", 0) > 0 for h in horizons)


def record(symbol, model_id, horizon, cutoff, predicted_return, signal,
           reference_price, model_version, prediction_ts=None,
           confidence_type="uncalibrated"):
    """Write one prospective prediction (idempotent via dedupKey)."""
    return glp.record_prediction(
        db_path=DB_PATH, symbol=symbol, model_id=model_id, horizon=int(horizon),
        prediction_ts=prediction_ts if prediction_ts is not None else int(time.time() * 1000),
        predicted_return=float(predicted_return), signal=signal,
        reference_price=reference_price, data_cutoff=cutoff,
        model_version=model_version)


def long_only(signal: str) -> str:
    """SELL -> HOLD (the prospective lifecycle is long-only, BUY entries only);
    the negative score stays in predictedReturn."""
    return "BUY" if signal == "BUY" else "HOLD"


def load_status() -> dict:
    if STATUS_PATH.exists():
        return json.loads(STATUS_PATH.read_text())
    return {
        "task": "task145_models_activation",
        "generatedAt": None,
        "conventions": {
            "store": "PredictionHistory (dedupKey symbol|modelId|horizon|dataCutoff, kind=prospective)",
            "universe": "data/backtest_reports/runs/liquid_all_20261202/manifest.json (481 symbols)",
            "horizons": HORIZONS,
            "sellPolicy": "rule SELL -> HOLD (long-only store), negative score kept in predictedReturn",
            "idempotency": "skip-if-complete per (modelId, horizon, dataCutoff), like task138",
        },
        "models": {},
    }


def mark(model_id: str, status: str, script: str, predictions: int,
         buy_rule: str, blocked_reason: str = None):
    st = load_status()
    st["models"][model_id] = {
        "status": status,
        "script": script,
        "predictionsWritten": int(predictions),
        "buyRule": buy_rule,
        "blockedReason": blocked_reason,
        "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    st["generatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    n_live = sum(1 for m in st["models"].values() if m["status"] == "live")
    n_blocked = sum(1 for m in st["models"].values() if m["status"] == "blocked")
    st["summary"] = {"live": n_live, "blocked": n_blocked,
                     "total": len(st["models"])}
    STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATUS_PATH.write_text(json.dumps(st, indent=2))
    return st


def count_written(cutoff: str, model_id: str, horizons=HORIZONS) -> int:
    conn = sqlite3.connect(str(DB_PATH))
    try:
        ph = ",".join(str(int(h)) for h in horizons)
        n = conn.execute(
            f"SELECT COUNT(*) FROM PredictionHistory WHERE modelId=? AND dataCutoff=? "
            f"AND horizon IN ({ph})", (model_id, cutoff)).fetchone()[0]
        return int(n)
    finally:
        conn.close()


def seeded_cap(X, y, n, seed=42):
    """task138 precedent: cap slow-learner training rows with a seeded sample."""
    if len(y) <= n:
        return X, y
    rng = np.random.RandomState(seed)
    idx = rng.choice(len(y), size=n, replace=False)
    return X[idx], y[idx]
