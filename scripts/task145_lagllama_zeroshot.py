#!/usr/bin/env python3
"""
Task 151 — Lag-Llama as a prospective per-symbol zero-shot foundation-model
generator (was blocked: anonymous HF egress 429).

Definition: the time-series-foundation-models/lag-llama GitHub repo (cloned
at /home/z/my-project/lag_llama, outside this repository) and its official
lag-llama.ckpt checkpoint, downloaded from HF with the READ token stored in
.zcredentials/hf_token.local (gitignored, never printed or committed).

Zero-shot protocol (same as Chronos / Moirai / the statistical group): the
last 100 closes go in as one daily-frequency series per symbol, 20 sample
paths are drawn, and predictedReturn(h) = median_path(h) / last_close - 1
for h = 5/10/21.

Fidelity notes (pandas 2.2 / torch 2.15 compatibility, all verified against
the checkpoint at load time):
- pandas>=2.2 renames offset aliases (Q->QE, M->ME, H->h, T->min, S->s);
  gluonts's lag table still dispatches on legacy names. to_offset is wrapped
  so get_lags_for_frequency reproduces the checkpoint's exact trained lag
  set; the constructed lag list is asserted equal to the checkpoint's
  model_kwargs.lags_seq before any prediction.
- torch>=2.6's safe loader needs the checkpoint's pickled globals
  (StudentTOutput, NegativeLogLikelihood) allowlisted.
- The estimator is constructed with the checkpoint's own hyper-parameters
  (n_layer=8, n_embd_per_head=16, n_head=9, scaling=robust, time_feat=True)
  so load_from_checkpoint cannot silently rebuild a wrong-sized net.

BUY rule (same as the statistical group): BUY when the forecast return over
the horizon exceeds +1%.

Blocked policy: if the checkpoint download still returns HTTP 429 / a block
EVEN WITH the token, the model is marked blocked in the status ledger with
the exact error and the script exits 4 — no retry loop. A cached checkpoint
is used cache-first when the network call fails, so nightly re-runs never
re-download.

Store conventions: see task145_models_lib.py (idempotent, skip-if-complete,
horizons 5/10/21, 481-symbol liquid universe, cutoff = latest DB cutoff).

Usage: python3 scripts/task145_lagllama_zeroshot.py
"""
import sys, os, time, sqlite3, argparse, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

os.environ.setdefault("HF_HOME", "/home/z/my-project/.hf_cache")

import numpy as np

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_lagllama_zeroshot.py"
REPO_ROOT = "/home/z/my-project/repo_latent_v_2"
TOKEN_FILE = os.path.join(REPO_ROOT, ".zcredentials/hf_token.local")
LAGLLAMA_REPO = "/home/z/my-project/lag_llama"
HF_REPO = "time-series-foundation-models/lag-llama"
MODEL_ID = "Lag-Llama"
VERSION = ("foundation zero-shot Lag-Llama (time-series-foundation-models/"
           "lag-llama lag-llama.ckpt): LagLlamaEstimator with context_length="
           "100 closes freq=D and the checkpoint's exact trained lag set "
           "(asserted at load), median of 20 sampled paths at h=5/10/21; "
           "BUY when the median forecast return over the horizon > +1%; "
           "score = forecast return; SELL->HOLD (long-only)")
LOOKBACK = 100
NUM_SAMPLES = 20
TIME_BUDGET_S = 480  # wall-clock guard: finish the window cleanly and resume


def done_symbols(cutoff: str, model_id: str) -> set:
    """Symbols whose (modelId, horizon 5/10/21, dataCutoff) rows are all in."""
    conn = sqlite3.connect(str(L.DB_PATH))
    try:
        rows = conn.execute(
            "SELECT symbol, COUNT(DISTINCT horizon) FROM PredictionHistory "
            "WHERE modelId=? AND dataCutoff=? AND horizon IN (5, 10, 21) "
            "GROUP BY symbol", (model_id, cutoff)).fetchall()
        return {s for s, n in rows if n >= 3}
    finally:
        conn.close()


def apply_token():
    token = ""
    if os.path.exists(TOKEN_FILE):
        token = Path(TOKEN_FILE).read_text().strip()
    if token:
        os.environ["HF_TOKEN"] = token
        os.environ["HUGGING_FACE_HUB_TOKEN"] = token


def patch_pandas22_offsets():
    """gluonts's lag table dispatches on legacy pandas offset names."""
    sys.path.insert(0, LAGLLAMA_REPO)
    from pandas.tseries.frequencies import to_offset as _raw_to_offset
    import gluonts.time_feature.lag as _gl
    _MAP = {"QE": "Q", "ME": "M", "YE": "A", "h": "H", "min": "T", "s": "S"}

    class _OffWrap:
        def __init__(self, o, name):
            self._o, self._name = o, name
        @property
        def n(self):
            return self._o.n
        @property
        def name(self):
            return self._name

    def _to_offset_compat(freq_str):
        o = _raw_to_offset(freq_str)
        nm = o.name
        for k, v in _MAP.items():
            if nm == k or nm.startswith(k + "-"):
                nm = v
                break
        return _OffWrap(o, nm)

    _gl.to_offset = _to_offset_compat


def load_predictor():
    import torch
    from huggingface_hub import hf_hub_download
    from gluonts.torch.distributions.studentT import StudentTOutput
    from gluonts.torch.modules.loss import NegativeLogLikelihood
    torch.serialization.add_safe_globals([StudentTOutput, NegativeLogLikelihood])
    from lag_llama.gluon.estimator import LagLlamaEstimator

    try:
        ckpt_file = hf_hub_download(HF_REPO, "lag-llama.ckpt")
    except Exception as net_err:
        try:
            ckpt_file = hf_hub_download(HF_REPO, "lag-llama.ckpt",
                                        local_files_only=True)
        except Exception:
            raise net_err
    estimator = LagLlamaEstimator(
        ckpt_path=ckpt_file,
        prediction_length=21,
        context_length=LOOKBACK,
        n_layer=8,
        n_embd_per_head=16,
        n_head=9,
        scaling="robust",
        time_feat=True,
        dropout=0.0,
        device=torch.device("cpu"),
        num_parallel_samples=NUM_SAMPLES,
    )
    ref = torch.load(ckpt_file, map_location="cpu", weights_only=False)
    ckpt_lags = sorted(ref["hyper_parameters"]["model_kwargs"]["lags_seq"])
    if estimator.lags_seq != ckpt_lags:
        raise RuntimeError(
            "constructed lag set differs from the checkpoint's trained lag "
            f"set ({len(estimator.lags_seq)} vs {len(ckpt_lags)} lags)")
    predictor = estimator.create_predictor(
        transformation=estimator.create_transformation(),
        module=estimator.create_lightning_module(),
    )
    return predictor


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0,
                    help="process at most N not-yet-done symbols this window")
    args = ap.parse_args()

    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"lag-llama: {len(symbols)} symbols, cutoff {cutoff}", flush=True)

    done_syms = done_symbols(cutoff, MODEL_ID)
    if args.limit > 0:
        todo = [s for s in symbols if s not in done_syms][:args.limit]
    else:
        todo = [s for s in symbols if s not in done_syms]
    todo_set = set(todo)
    if not todo_set:
        print(f"  = {MODEL_ID}: already complete for {cutoff}, skipped")
        return
    print(f"  {len(done_syms)} symbols already done, {len(todo_set)} todo "
          f"this window", flush=True)

    import torch
    torch.set_num_threads(2)
    torch.manual_seed(42)
    np.random.seed(42)
    apply_token()
    try:
        patch_pandas22_offsets()
        predictor = load_predictor()
    except Exception as e:
        L.mark(MODEL_ID, "blocked", SCRIPT, L.count_written(cutoff, MODEL_ID),
               VERSION,
               f"BLOCKED: HF checkpoint download / load failed WITH the HF "
               f"READ token attached: {type(e).__name__}: {e} (bounded single "
               f"attempt per run, no retry loop)")
        print(f"  ! {MODEL_ID} blocked: {type(e).__name__}: {e}", flush=True)
        sys.exit(4)

    import pandas as pd
    from gluonts.dataset.common import ListDataset
    df = L.load_frame([s for s in todo_set] or symbols)
    df = df.sort_values(["symbol", "date"])
    entries, metas = [], []
    for sym, sdf in df.groupby("symbol"):
        if sym not in todo_set:
            continue
        sdf = sdf.sort_values("date")
        cp = float(sdf["close"].iloc[-1])
        if cp <= 0 or len(sdf) < LOOKBACK:
            continue
        window = sdf.tail(LOOKBACK)
        entries.append({"target": window["close"].tolist(),
                        "start": pd.Timestamp(window["date"].iloc[0])})
        metas.append((sym, cp))
    n_buy = n_written = n_fail = n_skip = 0
    t0 = time.time()
    interrupted = False
    ds = ListDataset(entries, freq="D")
    fcit = predictor.predict(ds, num_samples=NUM_SAMPLES)
    for (sym, cp), fc in zip(metas, fcit):
        if time.time() - t0 > TIME_BUDGET_S:
            interrupted = True
            break
        try:
            samples = np.asarray(fc.samples)  # [num_samples, 21]
            rs = [float(np.median(samples[:, h - 1])) / cp - 1.0
                  for h in HORIZONS]
        except Exception:
            n_fail += 1
            continue
        for h, r in zip(HORIZONS, rs):
            r = float(r) if np.isfinite(r) else 0.0
            sig = L.long_only("BUY" if r > 0.01 else "HOLD")
            if sig == "BUY":
                n_buy += 1
            L.record(sym, MODEL_ID, h, cutoff, r, sig, cp, VERSION,
                     prediction_ts=ts)
            n_written += 1
        if n_written % 300 == 0 and n_written:
            print(f"    ... {n_written // 3}/{len(metas)} symbols "
                  f"({time.time()-t0:.0f}s)", flush=True)
    n_skip = len(todo_set) - len(metas)
    final_n = L.count_written(cutoff, MODEL_ID)
    L.mark(MODEL_ID, "live", SCRIPT, final_n, VERSION)
    flag = " (window interrupted, re-run to resume)" if interrupted else ""
    print(f"  + {MODEL_ID}: +{n_written} rows this window ({n_buy} BUY, "
          f"{n_fail} forecast failures, {n_skip} skipped), total {final_n} "
          f"rows{flag} ({time.time()-t0:.0f}s)", flush=True)


if __name__ == "__main__":
    main()
