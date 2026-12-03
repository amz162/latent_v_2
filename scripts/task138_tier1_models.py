#!/usr/bin/env python3
"""
Task 138 — Tier-1 model activation: every sklearn-family model in the
registry that can run on the validated feature matrix now produces
prospective predictions, judged by the same paper-trading machinery.

Conventions (identical judging for all):
- Regressors: predict forward return; BUY if predicted return > +1%
  (the platform SIGNAL_THRESHOLD, same as the core 5).
- Classifiers: train on label (forward return > 0); BUY if P(up) >= 0.55.
  predictedReturn stores the centred probability (p - 0.5) so the field
  stays a signed directional score; modelVersion marks the family
  ("clf_prob_centered") so nobody mistakes it for a return forecast.

modelIds are the EXACT registry names so the registry reconciliation and
the prediction store line up. Training rows are capped for the slow
learners (SVR/Huber/KNN/MLP) with a seeded sample — noted per model.
Idempotent via the shared record_prediction dedupKey.
"""
import sys, os, json, time, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd
import lightgbm as lgb
import xgboost as xgb
from sklearn.ensemble import (ExtraTreesRegressor, ExtraTreesClassifier,
                              RandomForestClassifier, HistGradientBoostingRegressor,
                              HistGradientBoostingClassifier)
from sklearn.linear_model import (ElasticNet, HuberRegressor, LinearRegression,
                                  LogisticRegression)
from sklearn.neural_network import MLPClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVR

import generate_live_predictions as glp
from walk_forward_backtesting import FC, load
from ml_integrity import (add_forward_returns, add_target_maturity_dates,
                          filter_by_target_maturity, HORIZONS)

RNG = np.random.RandomState(42)


def cap(X, y, n):
    if len(y) <= n:
        return X, y
    idx = RNG.choice(len(y), size=n, replace=False)
    return X[idx], y[idx]


def scaled(est):
    return Pipeline([("sc", StandardScaler()), ("m", est)])


# name -> (kind, factory, row_cap)
MODELS = {
    # --- Task79 supplemental regressors ---
    "ExtraTrees (Task79)": ("reg", lambda: ExtraTreesRegressor(
        n_estimators=150, max_depth=6, min_samples_leaf=10, random_state=42, n_jobs=-1), None),
    "HistGradientBoosting (Task79)": ("reg", lambda: HistGradientBoostingRegressor(
        max_iter=150, learning_rate=0.05, max_depth=3, random_state=42), None),
    "ElasticNet (Task79)": ("reg", lambda: scaled(ElasticNet(
        alpha=0.0005, l1_ratio=0.2, max_iter=5000, random_state=42)), None),
    "HuberRegressor (Task79)": ("reg", lambda: scaled(HuberRegressor(
        epsilon=1.35, alpha=0.0001, max_iter=500)), 40000),
    "SVR (Task79)": ("reg", lambda: scaled(SVR(C=0.5, epsilon=0.005)), 25000),
    # --- PI family ---
    "Linear Regression (PI)": ("reg", lambda: scaled(LinearRegression()), None),
    "Logistic Regression (PI)": ("clf", lambda: scaled(LogisticRegression(
        C=0.5, max_iter=1000, random_state=42)), None),
    "Pattern Matcher KNN (PI)": ("clf", lambda: scaled(KNeighborsClassifier(
        n_neighbors=25, weights="distance")), 40000),
    "Neural Network (PI)": ("clf", lambda: scaled(MLPClassifier(
        hidden_layer_sizes=(32,), max_iter=300, early_stopping=True,
        random_state=42)), 30000),
    # --- CG family (regressor variants) ---
    "LightGBM (CG)": ("reg", lambda: lgb.LGBMRegressor(
        n_estimators=200, num_leaves=31, learning_rate=0.03, subsample=0.8,
        colsample_bytree=0.8, random_state=42, verbose=-1), None),
    "XGBoost (CG)": ("reg", lambda: xgb.XGBRegressor(
        n_estimators=200, max_depth=4, learning_rate=0.03, subsample=0.8,
        colsample_bytree=0.8, random_state=42, n_jobs=-1), None),
    # --- CL-2 family (classifiers) ---
    "Logistic (CL-2)": ("clf", lambda: scaled(LogisticRegression(
        C=1.0, max_iter=1000, random_state=42)), None),
    "MLP (CL-2)": ("clf", lambda: scaled(MLPClassifier(
        hidden_layer_sizes=(64, 32), max_iter=300, early_stopping=True,
        random_state=42)), 30000),
    "RandomForest (CL-2)": ("clf", lambda: RandomForestClassifier(
        n_estimators=150, max_depth=6, min_samples_leaf=10, random_state=42, n_jobs=-1), None),
    "ExtraTrees (CL-2)": ("clf", lambda: ExtraTreesClassifier(
        n_estimators=150, max_depth=6, min_samples_leaf=10, random_state=42, n_jobs=-1), None),
    "HistGBM (CL-2)": ("clf", lambda: HistGradientBoostingClassifier(
        max_iter=150, learning_rate=0.05, max_depth=3, random_state=42), None),
    "LightGBM-A (CL-2)": ("clf", lambda: lgb.LGBMClassifier(
        n_estimators=150, num_leaves=15, learning_rate=0.03, random_state=42, verbose=-1), None),
    "LightGBM-B (CL-2)": ("clf", lambda: lgb.LGBMClassifier(
        n_estimators=300, num_leaves=31, learning_rate=0.02, random_state=42, verbose=-1), None),
}

BUY_THRESHOLD_REG = glp.SIGNAL_THRESHOLD  # +1%
BUY_THRESHOLD_CLF = 0.55


def main():
    manifest = json.loads(glp.MANIFEST_PATH.read_text())
    universe = manifest["universe"]["symbols"]
    latest_date_str = glp.get_latest_cutoff(glp.DB_PATH)
    if not latest_date_str:
        print("ERROR: no OHLCV data")
        sys.exit(2)
    latest_cutoff_ms = int(pd.Timestamp(latest_date_str, tz="UTC").value // 10**6)
    prediction_ts = int(time.time() * 1000)
    print(f"Tier-1: {len(MODELS)} models × {len(universe)} symbols, cutoff {latest_date_str}")

    df = load(stocks=universe, source="db")
    df = add_forward_returns(df)
    df = add_target_maturity_dates(df)
    latest_bars = df.loc[df.groupby("symbol")["date"].idxmax()].dropna(subset=FC)
    X_pred = latest_bars[FC].values
    n_pred_symbols = len(latest_bars)

    # Eligible training frames are model-independent — compute once per horizon.
    eligible_by_h = {}
    for h in HORIZONS:
        target_col = f"target_{h}d"
        e = filter_by_target_maturity(df, latest_cutoff_ms, h)
        e = e.dropna(subset=[target_col] + FC)
        eligible_by_h[h] = e[np.isfinite(e[target_col])]

    # Skip-if-complete: a (model, horizon) whose predictions for this cutoff
    # already cover every predictable symbol needs no retraining.
    import sqlite3 as _sq
    _conn = _sq.connect(str(glp.DB_PATH))
    _syms = list(latest_bars["symbol"])
    _ph = ",".join("?" * len(_syms))
    done_counts = dict(_conn.execute(
        "SELECT modelId || '|' || horizon, COUNT(*) FROM PredictionHistory "
        f"WHERE dataCutoff=? AND symbol IN ({_ph}) GROUP BY modelId, horizon",
        (latest_date_str, *_syms)).fetchall())
    _conn.close()

    for name, (kind, factory, row_cap) in MODELS.items():
        for h in HORIZONS:
            if done_counts.get(f"{name}|{h}", 0) >= n_pred_symbols:
                print(f"  = {name} {h}d: already complete, skipped")
                continue
            target_col = f"target_{h}d"
            eligible = eligible_by_h[h]
            if len(eligible) < 200:
                print(f"  SKIP {name} {h}d: {len(eligible)} rows")
                continue
            X_train = eligible[FC].values
            y_ret = eligible[target_col].values
            try:
                model = factory()
                if kind == "reg":
                    Xtr, ytr = cap(X_train, y_ret, row_cap) if row_cap else (X_train, y_ret)
                    model.fit(Xtr, ytr)
                    preds = model.predict(X_pred)
                    scores = [float(p) for p in preds]
                    is_buy = [s > BUY_THRESHOLD_REG for s in scores]
                    version = "tier1_reg"
                else:
                    y_bin = (y_ret > 0).astype(int)
                    if len(np.unique(y_bin)) < 2:
                        print(f"  SKIP {name} {h}d: single-class labels")
                        continue
                    Xtr, ytr = cap(X_train, y_bin, row_cap) if row_cap else (X_train, y_bin)
                    model.fit(Xtr, ytr)
                    proba = model.predict_proba(X_pred)[:, 1]
                    scores = [float(p) - 0.5 for p in proba]
                    is_buy = [float(p) >= BUY_THRESHOLD_CLF for p in proba]
                    version = "tier1_clf_prob_centered"
            except Exception as e:
                print(f"  FAIL {name} {h}d: {str(e)[:120]}")
                continue
            n_buy = 0
            for i, (_, row) in enumerate(latest_bars.iterrows()):
                signal = "BUY" if is_buy[i] else "HOLD"
                if signal == "BUY":
                    n_buy += 1
                glp.record_prediction(
                    db_path=glp.DB_PATH, symbol=row["symbol"], model_id=name,
                    horizon=h, prediction_ts=prediction_ts,
                    predicted_return=scores[i], signal=signal,
                    reference_price=row["close"], data_cutoff=latest_date_str,
                    model_version=version)
            print(f"  ✓ {name} {h}d: trained {len(eligible)} rows, {n_buy} BUY")


if __name__ == "__main__":
    main()
