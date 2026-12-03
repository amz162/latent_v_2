#!/usr/bin/env python3
"""
Task 145 Group 3 — Statistical models (5 registry models) as prospective
per-symbol univariate generators.

The ORIGINAL implementations are recovered verbatim from the production
CL-tier code in scripts/train_all_models_db.py (train_arima / train_hw /
train_garch / train_prophet / train_kalman) — the same definitions the
registry's CL tier exposes:

  ARIMA          ARIMA(1,1,1) on the last 100 closes; forecast 21 sessions;
                 predictedReturn(h) = (forecast_h - close)/close.
  Holt-Winters   ExponentialSmoothing(trend="add", seasonal=None) on the last
                 100 closes; same forecast-return mapping.
  GARCH          GARCH(1,1) (arch package) on the last 100 daily returns;
                 predictedReturn = mean forecast sigma over the 21-session
                 horizon (the production return-proxy: r5=r10=r21=sigma);
                 BUY when the forecast exceeds +1%. Production failure
                 fallback kept verbatim: mean 14d volatility.
  Kalman Filter  the production Kalman-like filter (exponential smoothing +
                 trend, alpha=0.3, last 50 closes); state + h*trend.
  Prophet        Prophet (no seasonality terms) on the last 100 closes;
                 yhat at day 5/10/21 of a calendar-day forecast (production
                 semantics; PSX trading days differ — documented deviation).
                 Production failure fallback kept verbatim: SMA20 forecast.

BUY rule (user instruction for the statistical group): BUY when the forecast
return over the horizon exceeds +1% (GARCH: forecast sigma > +1%, the
production proxy). The fallbacks are deterministic functions of the symbol's
own data (never fabricated values) and are flagged in modelVersion.

Store conventions: see task145_models_lib.py (idempotent, skip-if-complete,
horizons 5/10/21, 481-symbol liquid universe). One fit per symbol per model
covers all three horizons; skip-if-complete is checked per model before any
fitting to keep re-runs cheap.

Usage: python3 scripts/task145_statistical.py [--models ARIMA,Prophet]
"""
import sys, os, json, time, argparse, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_statistical.py"

VERSIONS = {
    "ARIMA": "statistical ARIMA(1,1,1) on last 100 closes (train_all_models_db.py train_arima): BUY when forecast return over the horizon > +1%; score = forecast return; SELL->HOLD (long-only)",
    "Holt-Winters": "statistical Holt-Winters ExponentialSmoothing(trend=add, seasonal=None) on last 100 closes (train_all_models_db.py train_hw): BUY when forecast return over the horizon > +1%; score = forecast return; SELL->HOLD (long-only)",
    "GARCH": "statistical GARCH(1,1) mean forecast sigma over 21 sessions (train_all_models_db.py train_garch, arch package): BUY when forecast sigma > +1% (production return-proxy r5=r10=r21=sigma); fallback on fit failure = mean 14d volatility (production fallback, data-derived); SELL->HOLD (long-only)",
    "Kalman Filter": "statistical Kalman-like filter (alpha=0.3 smoothing + trend on last 50 closes, train_all_models_db.py train_kalman): BUY when forecast return over the horizon (state + h*trend) > +1%; score = forecast return; SELL->HOLD (long-only)",
    "Prophet": "statistical Prophet (no seasonality) on last 100 closes, calendar-day yhat at day 5/10/21 (train_all_models_db.py train_prophet): BUY when forecast return over the horizon > +1%; fallback on fit failure = SMA20 forecast (production fallback, data-derived); SELL->HOLD (long-only)",
}


def fit_arima(closes, cp):
    from statsmodels.tsa.arima.model import ARIMA
    m = ARIMA(closes, order=(1, 1, 1)).fit()
    f = m.forecast(21)
    return [(f[h - 1] - cp) / cp for h in HORIZONS]


def fit_hw(closes, cp):
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
    m = ExponentialSmoothing(closes, trend="add", seasonal=None).fit()
    f = m.forecast(21)
    return [(f[h - 1] - cp) / cp for h in HORIZONS]


def fit_garch(rets, cp, vol14):
    """Production train_garch: sigma proxy for all horizons; fallback = vol14."""
    try:
        from arch import arch_model
        m = arch_model(rets, vol="Garch", p=1, q=1).fit(disp="off")
        f = m.forecast(horizon=21)
        vol = float(np.mean(np.sqrt(f.variance.values[-1, :])))
        if not np.isfinite(vol) or vol <= 0:
            raise ValueError("non-finite sigma")
        return [vol, vol, vol]
    except Exception:
        return [vol14, vol14, vol14]  # production fallback (data-derived)


def fit_kalman(closes, cp):
    """Production train_kalman: alpha=0.3 smoothing + trend on last 50 closes."""
    c = closes[-50:]
    alpha, state, trend = 0.3, float(c[0]), 0.0
    for i in range(1, len(c)):
        pred = state + trend
        state = alpha * c[i] + (1 - alpha) * pred
        trend = alpha * (c[i] - state) + (1 - alpha) * trend
    return [(state + h * trend - cp) / cp for h in HORIZONS]


def fit_prophet(dates, closes, cp):
    from prophet import Prophet
    d = pd.DataFrame({"ds": pd.to_datetime(dates), "y": closes})
    m = Prophet(daily_seasonality=False, weekly_seasonality=False,
                yearly_seasonality=False)
    m.fit(d)
    f = m.predict(pd.DataFrame({"ds": pd.date_range(start=d["ds"].iloc[-1],
                                                    periods=22, freq="D")[1:]}))
    return [(f["yhat"].iloc[h - 1] - cp) / cp for h in HORIZONS]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="ARIMA,Holt-Winters,GARCH,Kalman Filter,Prophet")
    args = ap.parse_args()
    wanted = [m.strip() for m in args.models.split(",") if m.strip()]

    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"statistical: {wanted} x {len(symbols)} symbols, cutoff {cutoff}")

    done = L.done_counts(cutoff, symbols)
    todo = []
    for m in wanted:
        if all(done.get(f"{m}|{h}", 0) > 0 for h in HORIZONS):
            print(f"  = {m}: already complete for {cutoff}, skipped")
        else:
            todo.append(m)
    if not todo:
        return

    df = L.load_frame(symbols)
    df = df.sort_values(["symbol", "date"])
    direct = {"ARIMA": fit_arima, "Holt-Winters": fit_hw, "Kalman Filter": fit_kalman}
    for model_id in todo:
        if not L.ram_ok():
            print(f"PAUSE: RAM {L.ram_available_mb()}MB low — re-run to resume")
            sys.exit(3)
        n_buy = 0
        written = 0
        n_fail = 0
        t0 = time.time()
        for sym, sdf in df.groupby("symbol"):
            sdf = sdf.sort_values("date")
            cp = float(sdf["close"].iloc[-1])
            if cp <= 0 or len(sdf) < 100:
                continue
            closes = sdf["close"].tail(100).values
            rets = sdf["close"].pct_change().dropna().tail(100).values
            vol14 = float(sdf["volatility_14d"].tail(14).mean() or 0.02)
            try:
                if model_id in direct:
                    rs = direct[model_id](closes, cp)
                elif model_id == "GARCH":
                    rs = fit_garch(rets, cp, vol14)
                elif model_id == "Prophet":
                    try:
                        dates = pd.to_datetime(sdf["date"].tail(100))
                        rs = fit_prophet(dates, closes, cp)
                    except Exception:
                        sma = float(sdf["close"].tail(20).mean())
                        rs = [(sma - cp) / cp] * 3  # production fallback
                else:
                    continue
            except Exception:
                n_fail += 1
                continue
            for h, r in zip(HORIZONS, rs):
                r = float(r) if np.isfinite(r) else 0.0
                sig = L.long_only("BUY" if r > 0.01 else "HOLD")
                if sig == "BUY":
                    n_buy += 1
                L.record(sym, model_id, h, cutoff, r, sig, cp,
                         VERSIONS[model_id], prediction_ts=ts)
                written += 1
        L.mark(model_id, "live", SCRIPT, L.count_written(cutoff, model_id),
               VERSIONS[model_id])
        print(f"  + {model_id}: {written} rows, {n_buy} BUY, {n_fail} fit failures "
              f"({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
