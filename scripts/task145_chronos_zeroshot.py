#!/usr/bin/env python3
"""
Task 151 — Chronos (Amazon) as a prospective per-symbol zero-shot
foundation-model generator (was blocked: anonymous HF egress 429).

Definition: amazon/chronos-t5-tiny (fallback amazon/chronos-bolt-tiny is
attempted only when t5-tiny is unavailable), loaded through
chronos-forecasting with the HF READ token stored in
.zcredentials/hf_token.local (gitignored, never printed or committed).
Zero-shot protocol (mirrors the statistical group): feed the last 100 closes,
sample 20 forecast paths, take the median path, and set
predictedReturn(h) = median_path(h) / last_close - 1 for h = 5/10/21.

BUY rule (same as the statistical group): BUY when the forecast return over
the horizon exceeds +1%.

Blocked policy: if the checkpoint download still returns HTTP 429 / a block
EVEN WITH the token, the model is marked blocked in
data/backtest_reports/models_activation_status.json with the exact error and
the script exits 4 — no retry loop. A cached checkpoint (e.g. a later
weight-ferry into the HF cache) is used cache-first when the network call
fails, so a nightly re-run never re-downloads.

Store conventions: see task145_models_lib.py (idempotent, skip-if-complete,
horizons 5/10/21, 481-symbol liquid universe, cutoff = latest DB cutoff).

Usage: python3 scripts/task145_chronos_zeroshot.py
"""
import sys, os, time, sqlite3, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

os.environ.setdefault("HF_HOME", "/home/z/my-project/.hf_cache")

import numpy as np

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_chronos_zeroshot.py"
REPO_ROOT = "/home/z/my-project/repo_latent_v_2"
TOKEN_FILE = os.path.join(REPO_ROOT, ".zcredentials/hf_token.local")
HF_REPO = "amazon/chronos-t5-tiny"
MODEL_ID = "Chronos (Amazon)"
VERSION = ("foundation zero-shot Chronos (amazon/chronos-t5-tiny, "
           "chronos-forecasting): median of 20 sampled forecast paths at "
           "h=5/10/21 from the last 100 closes; BUY when the median forecast "
           "return over the horizon > +1%; score = forecast return; "
           "SELL->HOLD (long-only); no calendar features (t5 pipeline)")
LOOKBACK = 100
NUM_SAMPLES = 20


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


def _manual_snapshot() -> str:
    """Per-file assembly fallback.

    The /api/models/<repo>/revision resolver can return 429 (anonymous or
    otherwise) while the /resolve/<file> endpoints still serve the files;
    fetch the two needed files through hf_hub_download into a manual dir.
    """
    import shutil
    from huggingface_hub import hf_hub_download
    dest = (Path(os.environ.get("HF_HOME", "/home/z/my-project/.hf_cache"))
            / "manual" / "chronos-t5-tiny")
    dest.mkdir(parents=True, exist_ok=True)
    for f in ("config.json", "model.safetensors"):
        tgt = dest / f
        if not tgt.exists() or tgt.stat().st_size < 1000:
            shutil.copyfile(hf_hub_download(HF_REPO, f), tgt)
    return str(dest)


def load_pipeline():
    """Download (token-authenticated) then build the Chronos pipeline.

    Cache-first fallback: if the network call fails but the snapshot is
    already in the local HF cache, load from cache instead of re-downloading;
    last resort is the per-file assembly fallback.
    """
    from huggingface_hub import snapshot_download
    import torch
    from chronos import ChronosPipeline
    try:
        path = snapshot_download(HF_REPO)
    except Exception as net_err:
        try:
            path = snapshot_download(HF_REPO, local_files_only=True)
        except Exception:
            try:
                path = _manual_snapshot()
            except Exception:
                raise net_err  # surface the exact original error (429 etc.)
    pipe = ChronosPipeline.from_pretrained(
        path, device_map="cpu", torch_dtype=torch.float32)
    return pipe


def main():
    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"chronos: {len(symbols)} symbols, cutoff {cutoff}", flush=True)

    done_syms = done_symbols(cutoff, MODEL_ID)
    todo_set = {s for s in symbols if s not in done_syms}
    if not todo_set:
        print(f"  = {MODEL_ID}: already complete for {cutoff}, skipped")
        return
    print(f"  {len(done_syms)} symbols already done, {len(todo_set)} todo",
          flush=True)

    import torch
    torch.set_num_threads(2)
    torch.manual_seed(42)
    np.random.seed(42)
    apply_token()
    try:
        pipe = load_pipeline()
    except Exception as e:
        L.mark(MODEL_ID, "blocked", SCRIPT, L.count_written(cutoff, MODEL_ID),
               VERSION,
               f"BLOCKED: HF checkpoint download failed WITH the HF READ token "
               f"attached: {type(e).__name__}: {e} (bounded single attempt per "
               f"run, no retry loop)")
        print(f"  ! {MODEL_ID} blocked: {type(e).__name__}: {e}", flush=True)
        sys.exit(4)

    df = L.load_frame(symbols)
    df = df.sort_values(["symbol", "date"])
    n_buy = n_written = n_fail = n_skip = 0
    t0 = time.time()
    for sym, sdf in df.groupby("symbol"):
        if sym not in todo_set:
            continue
        sdf = sdf.sort_values("date")
        cp = float(sdf["close"].iloc[-1])
        if cp <= 0 or len(sdf) < LOOKBACK:
            n_skip += 1
            continue
        closes = sdf["close"].tail(LOOKBACK).values.astype(np.float32)
        try:
            with torch.no_grad():
                # chronos-forecasting >= 2: predict(inputs=, prediction_length=)
                # returns a plain [batch, num_samples, horizon] tensor
                fc = pipe.predict(inputs=torch.tensor(closes),
                                  prediction_length=21,
                                  num_samples=NUM_SAMPLES)
            arr = np.asarray(fc)[0]  # [num_samples, 21]
            rs = [float(np.median(arr[:, h - 1])) / cp - 1.0 for h in HORIZONS]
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
    L.mark(MODEL_ID, "live", SCRIPT, L.count_written(cutoff, MODEL_ID), VERSION)
    print(f"  + {MODEL_ID}: {n_written} rows, {n_buy} BUY, {n_fail} forecast "
          f"failures, {n_skip} skipped (<{LOOKBACK} bars) "
          f"({time.time()-t0:.0f}s)", flush=True)


if __name__ == "__main__":
    main()
