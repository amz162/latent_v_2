#!/usr/bin/env python3
"""
Task 145 Group 5 — PSX Cost-Aware Trade Classifier + PSX Net-Expectancy Meta
Model as prospective generators.

Both models' registry definitions live in scripts/task101_phases.py
(phase_cost_aware) and data/backtest_reports/task101/task101_model_registry.json;
the ORIGINAL logic is fully recoverable from the repo, so this group is
IMPLEMENTED (not blocked):

- Label cohort: the FROZEN task101 production-engine trade labels
  (data/backtest_reports/task101/trade_outcome_labels/labels.json — 11,521
  trades labelled by strategy-engine.ts (SL-first, gap-aware) + computeTradeCostsV2,
  cost profile psx_user_schedule_v2, zero slippage) over the frozen
  chronological 50/15/35 + 21-session-purge grid (samples.json: train 5935 /
  validation 1608 / final_test 3978). The grid is read DIRECTLY from
  samples.json — recomputing the split from the grown DB would drift the
  boundaries (verified: a fresh chronological_split on today's DB no longer
  reproduces the frozen partitions), and the frozen artifact is authoritative.
- Feature schema: 22 features = task100 FC (19) + xs_rank_5d + xs_breadth_5d +
  xs_disp_5d (point-in-time cross-sectional stats, _cross_sectional()). Features
  at each frozen decision date are looked up by (symbol, date) from the
  pilot25 history — add_features is backward-looking, so values reproduce the
  original _rebuild_grid_with_features() exactly.
- Train-median NaN fill, StandardScaler fit on train — verbatim phase_cost_aware
  (classifiers get scaled matrices, regressors raw median-filled ones).

PSX Cost-Aware Trade Classifier:
  FROZEN rule (task101_trade_expectancy_results.json): RandomForest
  (cls_fit101 protocol), strategy max_tp_step_trailing, isotonic calibration
  fitted on validation, threshold 0.4282 (q70), NO TRADE below threshold.
  BUY when calibrated P(net>0 after full PSX costs) >= 0.4282; score =
  calibrated probability - 0.5. Retraining is deterministic (seed 42, frozen
  cohort) — identical to the task101 protocol every run.

PSX Net-Expectancy Meta Model:
  Target C net-return regressor (fit_model101 LightGBM on fixed_first_hit
  netReturnPct) + Target D excursion regressors (HistGradientBoosting MFE/MAE)
  — the registry family definition. BUY when the forecast net return after
  full costs exceeds +1%; score = forecast net return (decimal).

Honest caveat carried over from task101 (kept in the modelVersion): the frozen
rule's final-test expectancy was net-negative (-0.53%/trade), so the classifier
stays a shadow-grade signal — the store judges it by the same prospective
machinery as everything else.

Usage: python3 scripts/task145_task101_models.py
"""
import sys, os, json, time, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd

import task145_models_lib as L
import task100_lib as T0
import task101_lib as T
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_task101_models.py"
STRATEGY_FROZEN = "max_tp_step_trailing"
THR_FROZEN = 0.4282  # q70 validation-calibrated probability (frozen pre-final-test)

# 22-feature schema (task101: task100 FC + the 3 cross-sectional stats)
FEAT22 = list(T0.FC) + ["xs_rank_5d", "xs_breadth_5d", "xs_disp_5d"]

VERSION_CA = ("PSX Cost-Aware Trade Classifier (task101 phase_cost_aware frozen rule): "
              "BUY when isotonic-calibrated P(realized net trade > 0 after full "
              "psx_user_schedule_v2 costs) >= 0.4282 (q70, frozen pre-final-test, strategy "
              "max_tp_step_trailing); NO TRADE below threshold -> HOLD; score = calibrated "
              "prob - 0.5; RandomForest(seed 42) on the frozen 11521-trade cohort, 22-feature "
              "schema, chronological 50/15/35 + 21-session purge; task101 caveat: final-test "
              "expectancy was net-negative (-0.53%/trade) — shadow-grade signal")
VERSION_NE = ("PSX Net-Expectancy Meta Model (task101 phase_cost_aware Target C/D): BUY when "
              "LightGBM forecast of realized net return % after full psx_user_schedule_v2 costs "
              "(fixed_first_hit) > +1%; score = forecast net return (decimal); Target D "
              "excursion regressors (HistGradientBoosting MFE/MAE) trained on the same frozen "
              "11521-trade cohort, 22-feature schema, chronological 50/15/35 + 21-session purge")


def cross_sectional(df: pd.DataFrame) -> pd.DataFrame:
    """Verbatim scripts/task101_phases.py _cross_sectional()."""
    out = df.sort_values(["symbol", "date"]).copy()
    out["r5t"] = out.groupby("symbol")["close"].pct_change(5)
    g = out.groupby("date")["r5t"]
    out["xs_rank_5d"] = g.rank(pct=True)
    out["xs_breadth_5d"] = g.transform("mean")
    out["xs_disp_5d"] = g.transform("std")
    return out.drop(columns=["r5t"])


def build_frozen_training_matrix():
    """The frozen label grid WITH the 22-feature matrix at each decision date.
    Grid (sample_id/partition/decision date) read DIRECTLY from
    data/backtest_reports/task101/trade_outcome_labels/samples.json; features
    looked up by (symbol, date) from the pilot25 history (bars <= decision
    date only — add_features is backward-looking)."""
    grid = json.loads((T.LABELS_DIR / "samples.json").read_text())["samples"]
    syms = sorted({s["symbol"] for s in grid})
    df = T0.load_dataset(syms)
    dfx = cross_sectional(df)
    idx = dfx.set_index(["symbol", "date"])[FEAT22]
    labels = json.loads((T.LABELS_DIR / "labels.json").read_text())["labels"]
    lab = {r["sample_id"]: r for r in labels}
    rows = []
    for s in grid:
        if s["sample_id"] not in lab:
            continue
        try:
            date_ms = int(str(s["sample_id"]).split("@")[1])
        except (IndexError, ValueError):
            continue
        key = (s["symbol"], date_ms)
        if key not in idx.index:
            continue
        rows.append({"sample_id": s["sample_id"], "partition": s["partition"],
                     "symbol": s["symbol"], "date": date_ms,
                     "features": [float(x) for x in idx.loc[key].values]})
    X = {p: np.array([r["features"] for r in rows if r["partition"] == p], dtype=np.float64)
         for p in ("train", "validation", "final_test")}
    med = np.nanmedian(X["train"], axis=0)
    med = np.where(np.isfinite(med), med, 0.0)
    for p in X:
        X[p] = np.where(np.isfinite(X[p]), X[p], med)
    from sklearn.preprocessing import StandardScaler
    sc = StandardScaler().fit(X["train"])
    Xs = {p: sc.transform(X[p]) for p in X}
    return X, Xs, rows, lab, sc, med


def latest_feature_matrix(symbols, sc, med):
    """22-feature matrix at the latest bar of the 481-symbol universe, using the
    SAME train median-fill + scaler (no refit on new data). Returns
    (lb, X_scaled, X_raw): classifiers get the scaled matrix (Xs protocol),
    regressors the median-filled raw matrix (X protocol) — exactly as
    phase_cost_aware fits them."""
    df = L.load_frame(symbols)
    dfx = cross_sectional(df)
    lb = dfx.loc[dfx.groupby("symbol")["date"].idxmax()].copy()
    lb = lb.dropna(subset=list(T0.FC))
    X = lb[FEAT22].values.astype(np.float64)
    X = np.where(np.isfinite(X), X, med)
    return lb, sc.transform(X), X


def main():
    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"task101 models: 2 models x {len(symbols)} symbols, cutoff {cutoff}")

    done = L.done_counts(cutoff, symbols)
    if all(done.get("PSX Cost-Aware Trade Classifier|" + str(h), 0) > 0 and
           done.get("PSX Net-Expectancy Meta Model|" + str(h), 0) > 0 for h in HORIZONS):
        print("  = both models already complete for this cutoff, skipped")
        return

    t0 = time.time()
    X, Xs, joined, lab, sc, med = build_frozen_training_matrix()
    by_part = {p: [r for r in joined if r["partition"] == p]
               for p in ("train", "validation", "final_test")}
    print(f"  frozen cohort: {len(joined)} joined samples "
          f"({ {p: len(v) for p, v in by_part.items()} }) in {time.time()-t0:.0f}s")

    lb, Xp_scaled, Xp_raw = latest_feature_matrix(symbols, sc, med)
    print(f"  scoring matrix: {len(lb)} symbols x {Xp_scaled.shape[1]} features")

    # ── PSX Cost-Aware Trade Classifier (frozen rule) ──
    from sklearn.isotonic import IsotonicRegression
    strat = STRATEGY_FROZEN
    y_tr = np.array([1.0 if lab[r["sample_id"]]["strategies"][strat]["positiveNet"] else 0.0
                     for r in by_part["train"]])
    y_va = np.array([1.0 if lab[r["sample_id"]]["strategies"][strat]["positiveNet"] else 0.0
                     for r in by_part["validation"]])
    clf = _cls_fit("RandomForest", Xs["train"], y_tr)
    pv = clf.predict_proba(Xs["validation"])[:, 1]
    iso = IsotonicRegression(out_of_bounds="clip").fit(pv, y_va)
    pt_raw = clf.predict_proba(Xp_scaled)[:, 1]
    pt_cal = iso.predict(pt_raw)
    n_buy = 0
    for i, (_, r) in enumerate(lb.iterrows()):
        p = float(pt_cal[i])
        sig = "BUY" if p >= THR_FROZEN else "HOLD"  # NO TRADE below frozen threshold
        if sig == "BUY":
            n_buy += 1
        for h in HORIZONS:
            L.record(r["symbol"], "PSX Cost-Aware Trade Classifier", h, cutoff,
                     p - 0.5, sig, r["close"], VERSION_CA, prediction_ts=ts)
    L.mark("PSX Cost-Aware Trade Classifier", "live", SCRIPT,
           L.count_written(cutoff, "PSX Cost-Aware Trade Classifier"), VERSION_CA)
    print(f"  + PSX Cost-Aware Trade Classifier: {n_buy} BUY (p_cal >= {THR_FROZEN})")

    # ── PSX Net-Expectancy Meta Model (Target C + Target D) ──
    net_tr = np.array([lab[r["sample_id"]]["strategies"]["fixed_first_hit"]["netReturnPct"]
                       for r in by_part["train"]])
    reg = T.fit_model101("LightGBM", X["train"], net_tr)
    net_pred = reg.predict(Xp_raw)  # forecast net return % after costs
    exc = {}
    for tgt in ("mfePct", "maePct"):
        y_d = np.array([lab[r["sample_id"]][tgt] for r in by_part["train"]])
        md = _reg_fit_hgb(X["train"], y_d)
        exc[tgt] = float(np.mean(md.predict(Xp_raw)))
    n_buy = 0
    for i, (_, r) in enumerate(lb.iterrows()):
        pr = float(net_pred[i]) / 100.0
        if not np.isfinite(pr):
            continue
        sig = L.long_only("BUY" if pr > 0.01 else "HOLD")
        if sig == "BUY":
            n_buy += 1
        for h in HORIZONS:
            L.record(r["symbol"], "PSX Net-Expectancy Meta Model", h, cutoff,
                     pr, sig, r["close"], VERSION_NE, prediction_ts=ts)
    L.mark("PSX Net-Expectancy Meta Model", "live", SCRIPT,
           L.count_written(cutoff, "PSX Net-Expectancy Meta Model"), VERSION_NE)
    print(f"  + PSX Net-Expectancy Meta Model: {n_buy} BUY "
          f"(forecast MFE {exc['mfePct']:.1f}% / MAE {exc['maePct']:.1f}%)")


def _cls_fit(name, Xtr, ytr):
    """Verbatim scripts/task101_phases.py cls_fit101() — RandomForest branch."""
    from sklearn.ensemble import RandomForestClassifier
    Xtr = np.asarray(Xtr, dtype=np.float64)
    ytr = np.asarray(ytr)
    if name == "RandomForest":
        m = RandomForestClassifier(n_estimators=150, max_depth=6, min_samples_leaf=15,
                                   max_features=0.7, random_state=42, n_jobs=2)
    else:
        raise ValueError(f"unknown classifier {name}")
    m.fit(Xtr, ytr)
    return m


def _reg_fit_hgb(Xtr, ytr):
    from sklearn.ensemble import HistGradientBoostingRegressor
    m = HistGradientBoostingRegressor(max_iter=150, max_depth=3, learning_rate=0.05,
                                      min_samples_leaf=20, l2_regularization=1.0,
                                      random_state=42)
    m.fit(np.asarray(Xtr, dtype=np.float64), np.asarray(ytr, dtype=np.float64))
    return m


if __name__ == "__main__":
    main()
