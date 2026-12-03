#!/usr/bin/env python3
"""
Task 145 Group 2 — Ensembles (4 registry models) materialized from the member
models' predictions at the same dataCutoff.

Definitions are the registry/production ensemble layer, recovered verbatim
from src/lib/latent/ensemble.ts (the code /api/models/registry exposes):

  Majority Vote        signal = strict plurality of member signals
                       (BUY only when buyCount > sellCount AND buyCount >
                       holdCount — majorityVoteEnsemble); score = vote margin
                       (buyCount - max(sellCount, holdCount)) / members.
  Probability-Weighted  score = mean member predictedReturn; BUY when > +1%,
                       SELL (-> HOLD, long-only) when < -1%
                       (probabilityWeightedEnsemble, avgRet > 0.01).
  Tier-Weighted        score = TIER_WEIGHTS-weighted mean member
                       predictedReturn (fallback weight 0.25, same as the
                       library); BUY when > +1% (tierWeightedEnsemble).
  Final Consensus      BUY when >= 2 of the three ensembles above are BUY
                       (computeFinalConsensus buyV >= 2); score = mean of the
                       three ensembles' scores.

Members: every modelId with prospective predictions at the same dataCutoff in
PredictionHistory (excluding the four ensemble modelIds themselves and the
research-only GLM-4.6), per horizon — i.e. the core 5 + Tier-1 18 (on the
production DB) + every task145 group activated before this script in the
nightly order + the strategy store (MLxGC-Filter, GoldenCross-7/30).
Tier weights are mapped from ALL_MODELS (src/lib/latent/ensemble.ts):
TIER_1 0.30 / TIER_2 0.20 / TIER_3 0.25 / TIER_4 0.10 / TIER_CL 0.15 /
TIER_CL_2 0.20 / TIER_PI 0.20 / TIER_GM 0.20 / TIER_CG 0.20 / TIER_X 0.20 /
TIER_GIAN 0.20, fallback 0.25 for supplemental models (ensemble.ts:
TIER_WEIGHTS[p.tier] || 0.25).

MUST RUN AFTER the member generators in the nightly cycle. Store conventions:
task145_models_lib.py (idempotent, skip-if-complete, horizons 5/10/21).

Usage: python3 scripts/task145_ensembles.py
"""
import sys, os, json, time, sqlite3, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_ensembles.py"

ENSEMBLE_IDS = ["Majority Vote", "Probability-Weighted", "Tier-Weighted",
                "Final Consensus"]
EXCLUDED_MEMBERS = set(ENSEMBLE_IDS) | {"GLM-4.6"}  # GLM-4.6 is research-only

TIER_WEIGHTS = {  # verbatim src/lib/latent/ensemble.ts
    "TIER_1": 0.30, "TIER_2": 0.20, "TIER_3": 0.25, "TIER_4": 0.10,
    "TIER_CL": 0.15, "TIER_CL_2": 0.20, "TIER_PI": 0.20, "TIER_GM": 0.20,
    "TIER_CG": 0.20, "TIER_X": 0.20, "TIER_GIAN": 0.20,
}
DEFAULT_W = 0.25  # ensemble.ts fallback: TIER_WEIGHTS[p.tier] || 0.25

TIER_BY_MODEL = {
    # core 5 (TIER_3 classical ML; Ridge Regression sits in TIER_CL per ALL_MODELS)
    **{m: "TIER_3" for m in ("XGBoost", "LightGBM", "CatBoost", "Random Forest")},
    "Ridge Regression": "TIER_CL",
    # Tier-1 SOTA deep learning
    **{m: "TIER_1" for m in ("PatchTST", "N-BEATS", "TimesNet", "Informer")},
    # hybrid + specialized
    "TabNet": "TIER_4", "Transformer-LSTM": "TIER_4",
    # CL tier statistical
    **{m: "TIER_CL" for m in ("ARIMA", "Holt-Winters", "GARCH", "Kalman Filter", "Prophet")},
    # deep/sequence canonical
    "LSTM": "TIER_3", "GRU": "TIER_3", "CNN-LSTM": "TIER_4",
}

VERSIONS = {
    "Majority Vote": "ensemble (src/lib/latent/ensemble.ts majorityVoteEnsemble): BUY when member "
                     "BUY votes strictly outnumber both SELL and HOLD votes; score = vote margin "
                     "(BUY - max(SELL, HOLD)) / members; SELL plurality -> HOLD (long-only), negative score",
    "Probability-Weighted": "ensemble (src/lib/latent/ensemble.ts probabilityWeightedEnsemble): BUY when the "
                            "mean member predictedReturn > +1%; SELL->HOLD (long-only) when < -1%; score = mean "
                            "member predictedReturn",
    "Tier-Weighted": "ensemble (src/lib/latent/ensemble.ts tierWeightedEnsemble): BUY when the TIER_WEIGHTS "
                     "-weighted mean member predictedReturn (fallback weight 0.25) > +1%; SELL->HOLD "
                     "(long-only) when < -1%; score = weighted mean",
    "Final Consensus": "ensemble (src/lib/latent/ensemble.ts computeFinalConsensus): BUY when >= 2 of {Majority "
                       "Vote, Probability-Weighted, Tier-Weighted} are BUY; score = mean of the three "
                       "ensembles' scores; SELL-majority -> HOLD (long-only), negative score",
}
MEMBER_NOTE = ("; members = all prospective modelIds at the cutoff (excluding ensembles + "
               "GLM-4.6), tier weights mapped from ALL_MODELS (suffix CL-2/PI/CG/GM/X/"
               "GIAN-EXT/GIAN/M -> their tiers, core 5 -> TIER_3, Ridge -> TIER_CL, "
               "PatchTST/N-BEATS/TimesNet/Informer -> TIER_1, fallback 0.25); horizons 5/10/21")


def member_tier(model_id: str) -> float:
    if model_id in TIER_BY_MODEL:
        return TIER_WEIGHTS[TIER_BY_MODEL[model_id]]
    for suf, tier in (("(CL-2)", "TIER_CL_2"), ("(PI)", "TIER_PI"), ("(CG)", "TIER_CG"),
                      ("(GM)", "TIER_GM"), ("(X)", "TIER_X"),
                      ("(GIAN-EXT)", "TIER_GIAN"), ("(GIAN)", "TIER_GIAN"),
                      ("(M)", "TIER_GIAN")):
        if model_id.endswith(suf):
            return TIER_WEIGHTS[tier]
    return DEFAULT_W


def load_members(cutoff, horizon):
    """(symbol -> [(modelId, predictedReturn, signal)]) at (cutoff, horizon)."""
    conn = sqlite3.connect(str(L.DB_PATH))
    try:
        rows = conn.execute(
            "SELECT symbol, modelId, predictedReturn, signal FROM PredictionHistory "
            "WHERE dataCutoff=? AND horizon=? AND kind='prospective'",
            (cutoff, horizon)).fetchall()
    finally:
        conn.close()
    members = {}
    for sym, mid, pr, sig in rows:
        if mid in EXCLUDED_MEMBERS:
            continue
        members.setdefault(sym, []).append((mid, float(pr) if pr is not None else 0.0, sig))
    return members


def latest_closes(cutoff):
    conn = sqlite3.connect(str(L.DB_PATH))
    try:
        rows = conn.execute(
            "SELECT p.symbol, p.entryPrice FROM PredictionHistory p "
            "WHERE p.dataCutoff=? AND p.entryPrice IS NOT NULL",
            (cutoff,)).fetchall()
    finally:
        conn.close()
    d = {}
    for sym, px in rows:
        d.setdefault(sym, float(px))
    return d


def main():
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"ensembles: 4 models x {len(symbols)} symbols, cutoff {cutoff}")
    done = L.done_counts(cutoff, symbols)
    closes = latest_closes(cutoff)

    for h in HORIZONS:
        members = load_members(cutoff, h)
        ens = {"Majority Vote": {}, "Probability-Weighted": {},
               "Tier-Weighted": {}, "Final Consensus": {}}
        for sym, ms in members.items():
            if not ms:
                continue
            n = len(ms)
            buy_c = sum(1 for _, _, s in ms if s == "BUY")
            sell_c = sum(1 for _, _, s in ms if s == "SELL")
            hold_c = n - buy_c - sell_c
            mean_ret = sum(p for _, p, _ in ms) / n
            w_sum = sum(member_tier(m) for m, _, _ in ms)
            w_ret = sum(p * member_tier(m) for m, p, _ in ms) / w_sum if w_sum > 0 else 0.0

            mv_sig = "BUY" if (buy_c > sell_c and buy_c > hold_c) else "HOLD"
            mv_score = (buy_c - max(sell_c, hold_c)) / n
            pw_sig = "BUY" if mean_ret > 0.01 else "HOLD"
            tw_sig = "BUY" if w_ret > 0.01 else "HOLD"
            buy_v = sum(1 for s in (mv_sig, pw_sig, tw_sig) if s == "BUY")
            sell_v = sum(1 for s in (mv_score, mean_ret, w_ret) if s < -0.01)
            fc_sig = "BUY" if buy_v >= 2 else "HOLD"
            fc_score = (mv_score + mean_ret + w_ret) / 3
            if sell_v >= 2 and fc_sig != "BUY":
                fc_score = -abs(fc_score)

            ens["Majority Vote"][sym] = (mv_score, mv_sig)
            ens["Probability-Weighted"][sym] = (mean_ret, pw_sig)
            ens["Tier-Weighted"][sym] = (w_ret, tw_sig)
            ens["Final Consensus"][sym] = (fc_score, fc_sig)

        n_members = max((len(v) for v in members.values()), default=0)
        for model_id in ENSEMBLE_IDS:
            if done.get(f"{model_id}|{h}", 0) > 0:
                print(f"  = {model_id} {h}d: already present, skipped")
                continue
            n_buy = 0
            for sym, (score, sig) in ens[model_id].items():
                if sig == "BUY":
                    n_buy += 1
                L.record(sym, model_id, h, cutoff, score, sig,
                         closes.get(sym), VERSIONS[model_id],
                         prediction_ts=ts, confidence_type="rule")
            print(f"  + {model_id} {h}d: {n_buy} BUY of {len(ens[model_id])} "
                  f"(members per symbol ~{n_members})")

    for model_id in ENSEMBLE_IDS:
        L.mark(model_id, "live", SCRIPT, L.count_written(cutoff, model_id),
               VERSIONS[model_id] + MEMBER_NOTE)
    print("DONE ensembles")


if __name__ == "__main__":
    main()
