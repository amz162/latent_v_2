#!/usr/bin/env python3
"""
Task 151 — Moirai (Salesforce) as a prospective per-symbol zero-shot
foundation-model generator (was blocked: anonymous HF egress 429).

Definition: Salesforce/moirai-1.1-R-small via uni2ts 1.1.1, loaded with the
HF READ token stored in .zcredentials/hf_token.local (gitignored, never
printed or committed). uni2ts is installed --no-deps on the shared venv
(torch 2.15.0+cpu, numpy 2.1.3 kept intact for the rest of the task145
stack); its inference deps are a pinned minimal set.

Zero-shot protocol (same as Chronos / the statistical group): the last 100
closes go in as the context window, the model runs with patch_size="auto"
(uni2ts's own per-series patch selection; the future region is dummy-padded
with observed=False / pad=True exactly like the TestSplitSampler), 20 sample
paths are drawn, and predictedReturn(h) = median_path(h) / last_close - 1
for h = 5/10/21. The forward() API carries no calendar features (documented
deviation, same as the Chronos t5 pipeline).

BUY rule (same as the statistical group): BUY when the forecast return over
the horizon exceeds +1%.

Blocked policy: if the checkpoint download still returns HTTP 429 / a block
EVEN WITH the token, the model is marked blocked in the status ledger with
the exact error and the script exits 4 — no retry loop. A cached checkpoint
is used cache-first when the network call fails, so nightly re-runs never
re-download.

Store conventions: see task145_models_lib.py (idempotent, skip-if-complete,
horizons 5/10/21, 481-symbol liquid universe, cutoff = latest DB cutoff).

Usage: python3 scripts/task145_moirai_zeroshot.py
"""
import sys, os, time, sqlite3, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

os.environ.setdefault("HF_HOME", "/home/z/my-project/.hf_cache")

import numpy as np

import task145_models_lib as L
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_moirai_zeroshot.py"
REPO_ROOT = "/home/z/my-project/repo_latent_v_2"
TOKEN_FILE = os.path.join(REPO_ROOT, ".zcredentials/hf_token.local")
HF_REPO = "Salesforce/moirai-1.1-R-small"
MODEL_ID = "Moirai (Salesforce)"
VERSION = ("foundation zero-shot Moirai (Salesforce/moirai-1.1-R-small, "
           "uni2ts 1.1.1): patch_size=auto forward over the last 100 closes "
           "(+21 dummy-padded future steps), median of 20 sampled paths at "
           "h=5/10/21; BUY when the median forecast return over the horizon "
           "> +1%; score = forecast return; SELL->HOLD (long-only); no "
           "calendar features (uni2ts forward API)")
LOOKBACK = 100
NUM_SAMPLES = 20
BATCH = 32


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


def load_model():
    from huggingface_hub import snapshot_download
    from uni2ts.model.moirai import MoiraiForecast, MoiraiModule
    try:
        path = snapshot_download(HF_REPO)
    except Exception as net_err:
        try:
            path = snapshot_download(HF_REPO, local_files_only=True)
        except Exception:
            raise net_err
    module = MoiraiModule.from_pretrained(path)
    model = MoiraiForecast(
        module=module,
        prediction_length=21,
        context_length=LOOKBACK,
        patch_size="auto",
        num_samples=NUM_SAMPLES,
        target_dim=1,
        feat_dynamic_real_dim=0,
        past_feat_dynamic_real_dim=0,
    )
    model.eval()
    return model


def moirai_batch(model, closes_batch):
    """One forward over B symbols; returns samples [B, num_samples, 21]."""
    import torch
    plen = model.hparams.prediction_length
    clen = model.hparams.context_length
    B = len(closes_batch)
    past = torch.zeros(B, clen + plen, 1)
    obs = torch.zeros(B, clen + plen, 1, dtype=torch.bool)
    pad = torch.zeros(B, clen + plen, dtype=torch.bool)
    for i, c in enumerate(closes_batch):
        past[i, :clen, 0] = torch.tensor(np.asarray(c, dtype=np.float32))
        obs[i, :clen, 0] = True
        pad[i, clen:] = True
    with torch.no_grad():
        s = model(past_target=past, past_observed_target=obs,
                  past_is_pad=pad)
    return s.numpy()


def main():
    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)
    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"moirai: {len(symbols)} symbols, cutoff {cutoff}", flush=True)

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
        model = load_model()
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
    # batch the symbols that have a full context window
    rows = []
    for sym, sdf in df.groupby("symbol"):
        if sym not in todo_set:
            continue
        sdf = sdf.sort_values("date")
        cp = float(sdf["close"].iloc[-1])
        if cp <= 0 or len(sdf) < LOOKBACK:
            continue
        rows.append((sym, cp, sdf["close"].tail(LOOKBACK).values.astype(np.float32)))
    n_buy = n_written = n_fail = n_skip = 0
    t0 = time.time()
    for i in range(0, len(rows), BATCH):
        chunk = rows[i:i + BATCH]
        try:
            arr = moirai_batch(model, [r[2] for r in chunk])
        except Exception:
            n_fail += len(chunk)
            continue
        for j, (sym, cp, _) in enumerate(chunk):
            samples = arr[j]  # [num_samples, 21]
            rs = [float(np.median(samples[:, h - 1])) / cp - 1.0 for h in HORIZONS]
            for h, r in zip(HORIZONS, rs):
                r = float(r) if np.isfinite(r) else 0.0
                sig = L.long_only("BUY" if r > 0.01 else "HOLD")
                if sig == "BUY":
                    n_buy += 1
                L.record(sym, MODEL_ID, h, cutoff, r, sig, cp, VERSION,
                         prediction_ts=ts)
                n_written += 1
    n_skip = len(df.groupby("symbol")) - len(rows)
    L.mark(MODEL_ID, "live", SCRIPT, L.count_written(cutoff, MODEL_ID), VERSION)
    print(f"  + {MODEL_ID}: {n_written} rows, {n_buy} BUY, {n_fail} forecast "
          f"failures, {n_skip} skipped (<{LOOKBACK} bars) "
          f"({time.time()-t0:.0f}s)", flush=True)


if __name__ == "__main__":
    main()
