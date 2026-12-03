#!/usr/bin/env python3
"""
Task 145 Group 1 — Rule engines (16 live registry models) as prospective
generators. Macro Engine (GM) is handled separately by task145_macro_engine.py
(blocked until the MacroSeries SBP feed lands).

The ORIGINAL rule logic is recovered verbatim from the research/production
implementations (never re-invented):
  - GM Tier (Technical/Fundamental/Announcements): production signal
    definitions in scripts/train_all_models_db.py (gm_technical / gm_fundamental /
    gm_announcements), confirmed canonical by Task 98 Track A
    (scripts/task98_gm_pillars.py prod_* functions).
    Announcements Engine additionally consumes the LIVE CompanyAnnouncement DPS
    feed (instructed) via the Task 98 Track-B event-intensity scorer: keyword
    weights, [t-31d, t-1d] window, 0.0008 + 0.0006*kw per filing, trailing
    180-bar centering (min 60), 1-bar lag.
  - X Tier (9 strategies): production x_strategy() definitions in
    scripts/train_all_models_db.py (the same definitions Task 83 batch6 and
    Task 98 backtested). "Meta-Label CG" in x_strategy is superseded by the
    proper OOF pipeline of scripts/task98_meta_label_cg.py (below).
  - Meta-Label CG (X): the proper OOF pipeline of scripts/task98_meta_label_cg.py
    (CG labels build_labels(horizon=h, tp_mult=1.0) from task83 batch5,
    LightGBM/XGBoost components, TimeSeriesSplit(5) OOF probabilities,
    LightGBM meta on [p_lgb, p_xgb, rsi_14, bb_pct_b, return_7d],
    BUY at raw_prob >= 0.55 per the registry definition).
  - Gian Tier: the ORIGINAL research implementations scripts/train_gian_model.py
    (odd square-root S/R levels, 2% entry zone), scripts/train_gian_extender.py
    (fixed GANN grid, 2% entry zone), scripts/train_m_ensemble.py (touch-count
    S/R: 0.5xATR touch, 1xATR clustering, 250-bar lookback, top-3 by touch
    count, 2% entry zone). SL/TP stay with the platform ATR policy
    (compute_risk_levels.ts) at trade time — same convention as GoldenCross
    (task136) — so only signal + strength score are recorded here.

Store conventions: see task145_models_lib.py (dedupKey
symbol|modelId|horizon|dataCutoff, kind=prospective, skip-if-complete,
SELL->HOLD long-only mapping with the negative score preserved, horizons 5/10/21,
481-symbol liquid universe). predictedReturn is a signed strength score in
return units — each model's BUY rule is stated verbatim in its modelVersion.

Usage: python3 scripts/task145_rule_engines.py [--skip-meta-label]
"""
import sys, os, json, time, math, argparse, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd

import task145_models_lib as L
from walk_forward_backtesting import FC
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_rule_engines.py"
ENTRY_ZONE = 0.02  # Gian tier: within 2% of a level = "near" (train_gian_*.py)

# Fixed GANN grid — verbatim from scripts/train_gian_extender.py
# (Pine Script "Linear GANN 2.0": squares of consecutive odd numbers + extras).
GANN_LEVELS = [
    1.0, 5.0, 9.0, 17.0, 25.0, 37.0, 49.0, 65.0, 81.0, 101.0, 121.0, 145.0, 169.0, 197.0, 225.0, 257.0, 289.0, 325.0, 361.0, 401.0,
    441.0, 485.0, 529.0, 577.0, 625.0, 677.0, 729.0, 785.0, 841.0, 901.0, 961.0, 1025.0, 1089.0, 1157.0, 1225.0, 1297.0, 1369.0, 1445.0, 1521.0, 1601.0,
    1681.0, 1765.0, 1849.0, 1937.0, 2025.0, 2117.0, 2209.0, 2305.0, 2401.0, 2501.0, 2601.0, 2705.0, 2809.0, 2917.0, 3025.0, 3137.0, 3249.0, 3365.0, 3481.0, 3601.0,
    3721.0, 3845.0, 3969.0, 4097.0, 4225.0, 4357.0, 4489.0, 4625.0, 4761.0, 4901.0, 5041.0, 5185.0, 5329.0, 5477.0, 5625.0, 5777.0, 5929.0, 6085.0, 6241.0, 6401.0,
    6561.0, 6725.0, 6889.0, 7057.0, 7225.0, 7397.0, 7569.0, 7745.0, 7921.0, 8101.0, 8281.0, 8465.0, 8649.0, 8837.0, 9025.0, 9217.0, 9409.0, 9605.0, 9801.0, 10001.0,
]
for _i in range(101, 401, 2):
    GANN_LEVELS.append(float(_i * _i))
    GANN_LEVELS.append(float(_i * _i + 2 * (_i - 1)))
GANN_LEVELS = sorted(set(GANN_LEVELS))


def make_odd(n: int) -> int:
    n = int(n)
    return n + 1 if n % 2 == 0 else n


def compute_gian_levels(cp: float):
    """Verbatim from scripts/train_gian_model.py compute_gian_levels()."""
    cp = 1.0 if (cp is None or cp <= 0 or not math.isfinite(cp)) else cp
    x = int(math.isqrt(int(cp)))
    if x % 2 == 0:
        x += 1
    s1 = make_odd(x * x)
    r1 = make_odd((x + 1) * (x + 1))
    s2 = make_odd((x - 1) * (x - 1))
    r2 = make_odd((x + 2) * (x + 2))
    s3 = make_odd((x - 2) * (x - 2))
    r3 = make_odd((x + 3) * (x + 3))
    return s1, s2, s3, r1, r2, r3


def near_levels(cp, supports, resistances, zone=ENTRY_ZONE):
    """The shared 2%-entry-zone rule from train_gian_model.py /
    train_gian_extender.py / train_m_ensemble.py compute_*_signal()."""
    s_d = [(abs(cp - s) / cp, s) for s in supports if s > 0]
    r_d = [(abs(cp - r) / cp, r) for r in resistances if r > 0]
    near_s = [d for d in s_d if d[0] < zone]
    near_r = [d for d in r_d if d[0] < zone]
    if near_s and not near_r:
        return "BUY", -near_s[0][0]
    if near_r and not near_s:
        return "SELL", near_r[0][0]
    if near_s and near_r:
        if min(near_s) < min(near_r):
            return "BUY", -min(near_s)[0]
        return "SELL", min(near_r)[0]
    return "HOLD", 0.0


def find_touch_sr(highs, lows, atrs, cp, n_levels=3):
    """Verbatim logic from scripts/train_m_ensemble.py find_touch_sr_levels():
    touch = high/low within 0.5xATR of a level; cluster within 1xATR;
    250-bar lookback; top clusters by touch count; 3 supports / 3 resistances."""
    if len(highs) < 50:
        return [], []
    atr = float(atrs[-1]) if np.isfinite(atrs[-1]) and atrs[-1] > 0 else cp * 0.02
    touch_radius, cluster_radius = atr * 0.5, atr * 1.0
    candidates = []
    for h, l in zip(highs, lows):
        candidates.append((float(h), "R"))
        candidates.append((float(l), "S"))
    if not candidates:
        return [], []
    candidates.sort(key=lambda x: x[0])
    clusters = []
    cur = {"prices": [candidates[0][0]], "types": [candidates[0][1]]}
    for price, typ in candidates[1:]:
        if price - cur["prices"][-1] <= cluster_radius:
            cur["prices"].append(price)
            cur["types"].append(typ)
        else:
            clusters.append(cur)
            cur = {"prices": [price], "types": [typ]}
    clusters.append(cur)
    centers = [{"center": float(np.mean(c["prices"])), "count": len(c["types"])}
               for c in clusters]
    supports = sorted([c for c in centers if c["center"] < cp], key=lambda x: -x["center"])
    resistances = sorted([c for c in centers if c["center"] >= cp], key=lambda x: x["center"])
    supports = sorted(supports, key=lambda x: (-x["count"], -x["center"]))[:n_levels]
    resistances = sorted(resistances, key=lambda x: (-x["count"], x["center"]))[:n_levels]
    return ([c["center"] for c in supports], [c["center"] for c in resistances])


# ─── CompanyAnnouncement live DPS feed → Announcements Engine event score ────
KEYWORDS = {  # verbatim weights from scripts/task98_gm_pillars.py
    "dividend": 1.0, "cash dividend": 1.2, "board meeting": 1.5,
    "accounts": 0.8, "result": 0.8, "bonus": 1.0, "right": 0.8,
    "quarterly report": 1.0, "annual report": 1.0,
}


def announcement_scores(cutoff_ms: int, events_by_sym: dict):
    """Task 98 Track-B filings scorer applied to the CompanyAnnouncement DPS
    feed: raw(t) = sum(0.0008 + 0.0006*kw) over events in [t-31d, t-1d],
    centered by the trailing-180-bar mean (min 60) of the same series.
    Returns {symbol: centered_score_at_latest_bar}."""
    day_ms = 86_400_000
    out = {}
    for sym, evs in events_by_sym.items():
        evs = sorted(evs)
        # evaluate the score over the last 180 sessions ending just before the
        # cutoff bar (1-bar lag: nothing published on the cutoff bar itself)
        grid = [cutoff_ms - day_ms - i * day_ms for i in range(180)][::-1]
        raw = []
        j = 0
        for t in grid:
            while j < len(evs) and evs[j][0] < t - 31 * day_ms:
                j += 1
            s, k = 0.0, j
            while k < len(evs) and evs[k][0] <= t - day_ms:
                s += 0.0008 + 0.0006 * evs[k][1]
                k += 1
            raw.append(s)
        arr = np.array(raw)
        center = arr.mean() if len(arr) >= 60 else 0.0
        out[sym] = float(arr[-1] - center)
    return out


def load_events():
    import sqlite3
    conn = sqlite3.connect(str(L.DB_PATH))
    try:
        rows = conn.execute(
            "SELECT symbol, title, publishedAt FROM CompanyAnnouncement "
            "WHERE publishedAt IS NOT NULL").fetchall()
    finally:
        conn.close()
    by_sym = {}
    for sym, title, ts in rows:
        try:
            ts = int(ts)
        except (TypeError, ValueError):
            continue
        desc = str(title or "").lower()
        kw = sum(w for k, w in KEYWORDS.items() if k in desc)
        by_sym.setdefault(str(sym).upper(), []).append((ts, kw))
    return by_sym


# ─── Meta-Label CG (X): task98_meta_label_cg.py pipeline ────────────────────
META_FEATURES = ["rsi_14", "bb_pct_b", "return_7d"]
META_BUDGET = 60000  # seeded training cap (task138 precedent, documented)


def build_labels(df, horizon, tp_mult=1.0):
    """Verbatim from scripts/task83_batch5_classifiers.py build_labels()
    (CG labels: TP1 = tp_mult*R before SL within `horizon` bars)."""
    labels = []
    for sym, sdf in df.groupby("symbol"):
        sdf = sdf.sort_values("date").reset_index(drop=True)
        closes = sdf["close"].values
        highs = sdf["high"].values
        lows = sdf["low"].values
        atr = sdf["atr_14"].values if "atr_14" in sdf else np.ones(len(sdf)) * closes * 0.02
        dates = sdf["date"].values
        for i in range(20, len(sdf) - horizon):
            entry = closes[i]
            atr_val = atr[i] if atr[i] > 0 else entry * 0.02
            support = np.min(lows[max(0, i - 20):i]) - 0.15 * atr_val
            atr_stop = entry - 0.8 * atr_val
            sl = max(support, atr_stop)
            if abs(entry - sl) < 0.5 * atr_val:
                sl = entry - 0.5 * atr_val
            R = abs(entry - sl)
            if R <= 0:
                continue
            tp1 = entry + tp_mult * R
            hit_tp1 = hit_sl = False
            for j in range(i + 1, min(i + 1 + horizon, len(sdf))):
                if highs[j] >= tp1:
                    hit_tp1 = True
                    break
                if lows[j] <= sl:
                    hit_sl = True
                    break
            labels.append({"symbol": sym, "date": dates[i], "y": int(hit_tp1), "idx": i})
    return pd.DataFrame(labels)


def meta_label_predict(df, latest_bars_df, h):
    """The exact task98 pipeline, trained per horizon on capped rows."""
    import lightgbm as lgb
    import xgboost as xgb
    from sklearn.model_selection import TimeSeriesSplit

    def make_lgb():
        return lgb.LGBMClassifier(n_estimators=100, max_depth=4, learning_rate=0.05,
                                  random_state=42, verbose=-1)

    def make_xgb():
        return xgb.XGBClassifier(n_estimators=100, max_depth=4, learning_rate=0.05,
                                 random_state=42, eval_metric="logloss")

    lbl = build_labels(df, horizon=h, tp_mult=1.0)
    lbl = lbl.merge(df[["symbol", "date"] + FC], on=["symbol", "date"], how="left").dropna(subset=FC)
    lbl = lbl.sort_values(["symbol", "date"]).reset_index(drop=True)
    if len(lbl) < 200:
        return None, f"only {len(lbl)} labelled rows"
    if len(lbl) > META_BUDGET:  # seeded cap (task138 precedent), whole frame stays aligned
        rng = np.random.RandomState(42)
        keep = np.sort(rng.choice(len(lbl), size=META_BUDGET, replace=False))
        lbl = lbl.iloc[keep].reset_index(drop=True)
    X_all = lbl[FC].values
    y_all = lbl["y"].values
    # OOF probabilities from the 2 CG components (TimeSeriesSplit(5))
    tscv = TimeSeriesSplit(n_splits=5)
    oof = np.zeros((len(X_all), 2))
    comps = [make_lgb, make_xgb]
    for ci, factory in enumerate(comps):
        for _, (fit_idx, val_idx) in enumerate(tscv.split(X_all)):
            clf = factory()
            clf.fit(X_all[fit_idx], y_all[fit_idx])
            oof[val_idx, ci] = clf.predict_proba(X_all[val_idx])[:, 1]
    M_all = lbl[META_FEATURES].values
    Z_all = np.column_stack([oof, M_all])
    meta = lgb.LGBMClassifier(n_estimators=50, max_depth=3, learning_rate=0.05,
                              random_state=42, verbose=-1)
    meta.fit(Z_all, y_all)
    # latest-bar component probabilities from full-data component fits
    Xp = latest_bars_df[FC].values
    test_probs = [factory().fit(X_all, y_all).predict_proba(Xp)[:, 1] for factory in comps]
    Mp = latest_bars_df[META_FEATURES].values
    Zp = np.column_stack(test_probs + [Mp])
    prob = meta.predict_proba(Zp)[:, 1]
    return prob, None


# ─── main ────────────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-meta-label", action="store_true",
                    help="skip the Meta-Label CG (X) training (debug)")
    args = ap.parse_args()

    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"rule engines: 16 models x {len(symbols)} symbols, cutoff {cutoff}")
    df = L.load_frame(symbols)
    lb = L.latest_bars(df).copy()
    lb["symbol"] = lb["symbol"].astype(str).str.upper()
    n_pred = len(lb)
    done = L.done_counts(cutoff, list(lb["symbol"]))

    # per-symbol trailing views for rules that need more than the latest bar
    df = df.sort_values(["symbol", "date"])
    tail = {}
    for sym, sdf in df.groupby("symbol"):
        tail[sym.upper()] = {
            "high20": float(sdf["high"].tail(20).max()),
            "low20": float(sdf["low"].tail(20).min()),
            "low3": float(sdf["low"].tail(3).min()),
            "bw10": float(sdf["bb_width"].tail(10).mean()),
            "bw50": float(sdf["bb_width"].tail(50).mean()),
            "highs": sdf["high"].tail(250).values,
            "lows": sdf["low"].tail(250).values,
            "atrs": sdf["atr_14"].tail(250).values,
        }

    ev_scores = announcement_scores(L.cutoff_ms(cutoff), load_events())
    ev_hits = sum(1 for v in ev_scores.values() if abs(v) > 1e-9)

    # (modelId, fn(lb_row, tail_row) -> (signal, score), version)
    def gm_technical(r, t):
        rsi, macd, bb = float(r["rsi_14"]), float(r["macd"]), float(r["bb_pct_b"])
        score = 0
        if rsi < 30: score += 2
        elif rsi < 50: score += 1
        elif rsi > 70: score -= 2
        if macd > 0: score += 1
        if bb < 0.2: score += 1
        elif bb > 0.8: score -= 1
        sig = "BUY" if score > 0 else "SELL" if score < 0 else "HOLD"
        return sig, score * 0.01

    def gm_announcements(r, t):
        ret7, ret30 = float(r["return_7d"]), float(r["return_30d"])
        score = ret7 * 100 + ret30 * 50 + ev_scores.get(r["symbol"], 0.0)
        sig = "BUY" if score > 1 else "SELL" if score < -1 else "HOLD"
        return sig, score / 100

    def gm_fundamental(r, t):
        sma20, sma50, vol = float(r["price_sma_20_ratio"]), float(r["price_sma_50_ratio"]), float(r["volatility_14d"])
        score = (sma20 - 1) * 10 + (sma50 - 1) * 5 - vol * 100
        sig = "BUY" if score > 0.5 else "SELL" if score < -0.5 else "HOLD"
        return sig, score / 100

    def x_trend_multitf(r, t):
        s20, s50 = float(r["price_sma_20_ratio"]), float(r["price_sma_50_ratio"])
        sig = "BUY" if s20 > 1 and s50 > 1 else "SELL" if s20 < 1 and s50 < 1 else "HOLD"
        return sig, (s20 - 1) + (s50 - 1)

    def x_breakout(r, t):
        cp, vol = float(r["close"]), float(r["volume_sma_20_ratio"])
        hi, lo = t["high20"], t["low20"]
        if cp > hi and vol > 1.5: return "BUY", (cp / hi - 1)
        if cp < lo and vol > 1.5: return "SELL", (cp / lo - 1)
        return "HOLD", 0.0

    def x_pullback(r, t):
        cp, s20r, s50r = float(r["close"]), float(r["price_sma_20_ratio"]), float(r["price_sma_50_ratio"])
        if s50r > 1 and t["low3"] < s20r * cp:
            return "BUY", s50r - 1
        return "HOLD", 0.0

    def x_rsi_div(r, t):
        rsi = float(r["rsi_14"])
        if rsi < 30: return "BUY", (30 - rsi) / 100
        if rsi > 70: return "SELL", -(rsi - 70) / 100
        return "HOLD", 0.0

    def x_bb_mr(r, t):
        bb = float(r["bb_pct_b"])
        if bb < 0.1: return "BUY", (0.1 - bb)
        if bb > 0.9: return "SELL", -(bb - 0.9)
        return "HOLD", 0.0

    def x_vol_contr(r, t):
        bw10, bw50 = t["bw10"], t["bw50"]
        if bw50 > 0 and bw10 < bw50 * 0.8:
            return "BUY", 1 - bw10 / (bw50 * 0.8)
        return "HOLD", 0.0

    def x_rel_strength(r, t):
        ret30 = float(r["return_30d"])
        if ret30 > 0.02: return "BUY", ret30 - 0.02
        if ret30 < -0.02: return "SELL", ret30 + 0.02
        return "HOLD", 0.0

    def x_market_regime(r, t):
        s50 = float(r["price_sma_50_ratio"])
        if s50 > 1.02: return "BUY", s50 - 1.02
        if s50 < 0.98: return "SELL", s50 - 0.98
        return "HOLD", 0.0

    def x_triple_barrier(r, t):
        cp, s50 = float(r["close"]), float(r["price_sma_50_ratio"])
        atr = float(r["atr_14"]) if np.isfinite(r["atr_14"]) else cp * 0.02
        if cp > 0 and atr / cp < 0.05 and s50 > 1:
            return "BUY", s50 - 1
        return "HOLD", 0.0

    def gian(r, t):
        cp = float(r["close"])
        s1, s2, s3, r1, r2, r3 = compute_gian_levels(cp)
        sig, sc = near_levels(cp, [s1, s2, s3], [r1, r2, r3])
        return sig, sc

    def gian_ext(r, t):
        cp = float(r["close"])
        levels = np.array(GANN_LEVELS)
        below = np.sort(levels[levels <= cp])[::-1][:3]
        above = np.sort(levels[levels > cp])[:3]
        sig, sc = near_levels(cp, list(below), list(above))
        return sig, sc

    def m_ens(r, t):
        cp = float(r["close"])
        sup, res = find_touch_sr(t["highs"], t["lows"], t["atrs"], cp)
        sig, sc = near_levels(cp, sup, res)
        return sig, sc

    RULES = [
        ("Technical Engine (GM)", gm_technical,
         "gm_technical rule: BUY when score(RSI<30 +2 /RSI<50 +1/RSI>70 -2, MACD>0 +1, %B<0.2 +1 /%B>0.8 -1) > 0; SELL->HOLD (long-only); score = rule score x 0.01 (train_all_models_db.py production definition)"),
        ("Announcements Engine (GM)", gm_announcements,
         "gm_announcements rule: BUY when ret7d*100 + ret30d*50 + DPS event-intensity (CompanyAnnouncement live feed, task98 trackB scorer, 1-bar lag, 180-bar centered) > +1; SELL->HOLD (long-only); score = raw score / 100"),
        ("Fundamental Engine (GM)", gm_fundamental,
         "gm_fundamental rule: BUY when (P/SMA20-1)*10 + (P/SMA50-1)*5 - 14d-volatility*100 > +0.5; SELL->HOLD (long-only); score = rule score / 100 (train_all_models_db.py production definition)"),
        ("Trend Multi-TF (X)", x_trend_multitf,
         "x_strategy rule: BUY when price > SMA20 AND price > SMA50 (both ratios > 1); SELL->HOLD (long-only); score = sum of SMA20/50 deviations (train_all_models_db.py x_strategy)"),
        ("Breakout RelVol (X)", x_breakout,
         "x_strategy rule: BUY when close > 20-day high AND volume > 1.5x 50d-relative average; SELL->HOLD (long-only); score = breakout distance (train_all_models_db.py x_strategy)"),
        ("Trend Pullback (X)", x_pullback,
         "x_strategy rule: BUY when price > SMA50 AND the 3-bar low touched SMA20 (pullback in uptrend); never SELL; score = SMA50 deviation (train_all_models_db.py x_strategy)"),
        ("RSI Divergence (X)", x_rsi_div,
         "x_strategy rule: BUY when RSI(14) < 30 (oversold); SELL->HOLD (long-only) when RSI > 70; score = distance past the RSI band (train_all_models_db.py x_strategy)"),
        ("BB Mean Reversion (X)", x_bb_mr,
         "x_strategy rule: BUY when Bollinger %B < 0.1 (below lower band); SELL->HOLD (long-only) when %B > 0.9; score = distance past the band (train_all_models_db.py x_strategy)"),
        ("Vol Contraction (X)", x_vol_contr,
         "x_strategy rule: BUY when mean BB width (10d) < 0.8 x mean BB width (50d) (volatility contraction); never SELL; score = contraction depth (train_all_models_db.py x_strategy)"),
        ("Relative Strength (X)", x_rel_strength,
         "x_strategy rule: BUY when 30d return > +2%; SELL->HOLD (long-only) when < -2%; score = return minus the band (train_all_models_db.py x_strategy; production uses 30d absolute return)"),
        ("Market Regime (X)", x_market_regime,
         "x_strategy rule: BUY when price > 1.02 x SMA50 (uptrend regime); SELL->HOLD (long-only) when < 0.98 x SMA50; score = distance past the regime band (train_all_models_db.py x_strategy)"),
        ("Triple Barrier Dyn (X)", x_triple_barrier,
         "x_strategy rule: BUY when ATR/price < 5% (low volatility) AND price > SMA50; never SELL; score = SMA50 deviation (train_all_models_db.py x_strategy)"),
        ("Gian-Ensemble (GIAN)", gian,
         "Gian rule (train_gian_model.py): BUY when price is within 2% of an odd square-root support S1/S2/S3 (X=odd(floor(sqrt(P))), S=odd((X-k)^2)) and not nearer a resistance; SELL->HOLD (long-only); score = negative proximity to the level (2% zone)"),
        ("Gian-Extender (GIAN-EXT)", gian_ext,
         "Gian-Extender rule (train_gian_extender.py): BUY when price is within 2% of a fixed GANN grid level below price (Linear GANN 2.0 odd-square grid); SELL->HOLD (long-only); score = negative proximity to the level (2% zone)"),
        ("M-Ensemble (M)", m_ens,
         "M-Ensemble rule (train_m_ensemble.py): BUY when price is within 2% of a touch-count support (0.5xATR touch, 1xATR cluster, 250-bar lookback, top-3 clusters); SELL->HOLD (long-only); score = negative proximity to the level (2% zone)"),
    ]

    written = 0
    for model_id, fn, version in RULES:
        if all(done.get(f"{model_id}|{h}", 0) >= n_pred for h in HORIZONS):
            print(f"  = {model_id}: already complete for {cutoff}, skipped")
            continue
        for h in HORIZONS:
            n_buy = 0
            for _, r in lb.iterrows():
                t = tail.get(r["symbol"])
                if t is None:
                    continue
                try:
                    sig, score = fn(r, t)
                except Exception:
                    continue
                sig = L.long_only(sig)
                if sig == "BUY":
                    n_buy += 1
                L.record(r["symbol"], model_id, h, cutoff, score, sig,
                         r["close"], version, prediction_ts=ts, confidence_type="rule")
                written += 1
        L.mark(model_id, "live", SCRIPT, L.count_written(cutoff, model_id), version)
        print(f"  + {model_id}: {n_buy} BUY at {cutoff}")

    if not args.skip_meta_label:
        model_id = "Meta-Label CG (X)"
        version = ("meta-label CG (task98_meta_label_cg.py OOF pipeline): BUY when meta "
                   "P(TP1=1R-before-SL within h bars) >= 0.55; score = centred probability "
                   "p-0.5; components LightGBM/XGBoost(100,4,0.05) TimeSeriesSplit(5) OOF + "
                   "meta LightGBM(50,3,0.05); labels build_labels(horizon=h, tp_mult=1.0); "
                   "training rows capped at 60000 seeded (bounded CPU profile); SELL n/a")
        if all(done.get(f"{model_id}|{h}", 0) >= n_pred for h in HORIZONS):
            print(f"  = {model_id}: already complete, skipped")
        else:
            for h in HORIZONS:
                prob, err = meta_label_predict(df, lb, h)
                if prob is None:
                    print(f"  SKIP {model_id} {h}d: {err}")
                    continue
                n_buy = 0
                for i, (_, r) in enumerate(lb.iterrows()):
                    p = float(prob[i])
                    sig = "BUY" if p >= 0.55 else "HOLD"
                    if sig == "BUY":
                        n_buy += 1
                    L.record(r["symbol"], model_id, h, cutoff, p - 0.5, sig,
                             r["close"], version, prediction_ts=ts)
                    written += 1
                print(f"  + {model_id} {h}d: {n_buy} BUY (raw_prob >= 0.55)")
            L.mark(model_id, "live", SCRIPT, L.count_written(cutoff, model_id), version)

    print(f"DONE rule engines: {written} prediction rows written this run; "
          f"announcement-event symbols: {ev_hits}")
    print("MACRO ENGINE (GM) is handled by scripts/task145_macro_engine.py (blocked until the SBP feed lands)")


if __name__ == "__main__":
    main()
