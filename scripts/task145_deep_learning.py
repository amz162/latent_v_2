#!/usr/bin/env python3
"""
Task 145 Group 4 — Deep learning (8 global models + TabNet + 2 task99
reference adaptations) as prospective generators, and the foundation-model
blocker ledger.

Torch IS available (2.15.0+cpu), so this group is ATTEMPTED, with the honest
bounded-CPU-profile adaptation of the ORIGINAL research architectures (the
task138 row-cap precedent — every budget documented in each modelVersion):

  LSTM / GRU           task83 batch3 (scripts/task83_batch2_3.py): RNN(F,16) ->
                       Linear(16,1), Adam lr=0.01, MSE. Bounded: rows<=40000
                       seeded, epochs 10, batch 128 (original: 30 epochs, batch 64).
  CNN-LSTM             task83 batch7 (scripts/task83_batch7_remaining.py):
                       Conv1d(1,8,3,pad=1)->ReLU->LSTM(8,8)->Linear.
  N-BEATS              task83 batch7 NBEATS: 2 residual blocks (hidden 16),
                       backcast+forecast, summed.
  TimesNet             Conv1d(1,8,3) over the feature axis -> flatten -> Linear
                       (architecture recovered from the trained task84 TimesNet
                       checkpoint; the batch7 Conv2d reshape never trained).
  Informer             task83 batch7 Informer: features-as-tokens TransformerEncoder
                       (d_model=16, nhead=2, ff=32) -> mean-pool -> Linear.
  PatchTST             task83 batch4 (scripts/task83_batch4_dl.py): patch 4,
                       proj->d_model 16, nhead 2, TransformerEncoder, GAP -> Linear.
  Transformer-LSTM     features-as-19-step-time-axis TransformerEncoder(d8,
                       nhead2, ff16) -> LSTM(8) -> Linear (architecture recovered
                       from the trained task84 checkpoint via the task94/95 loader).
  TabNet               task83 batch7: pytorch-tabnet TabNetRegressor(n_d=8, n_a=8,
                       n_steps=3), bounded max_epochs=10, batch 128 / virtual 64.
  Reference LSTM —     task99 (scripts/task99_jw_models.py, attribution
  PSX Adaptation       github.com/jiewwantan/RNN_LSTM_trading_model, independent
                       PSX adaptation): stacked LSTM(96)->Drop(.25)->LSTM(32)->Drop->
                       Dense(3), RMSprop(lr=0.01, alpha=0.9, eps=1e-8,
                       weight_decay=2e-4), MAE loss, SEQ=30 time axis, one model
                       predicts all three horizons (reference_cpu_compact config,
                       documented deviation: epochs 500->14, batch 4->32).
  Reference CNN-LSTM — task99 JwConvLSTM: Conv(96,k8)->Conv(96,k6)->Drop->
  PSX Adaptation       MaxPool(3)->LSTM(64)->Dense(3), Adagrad(lr=0.01, eps=1e-8,
                       lr_decay=2e-4), SEQ=30, MAE loss.

BUY rule for every DL/reference model (user instruction): BUY when the forecast
return over the horizon exceeds +1%. predictedReturn = the model's forecast
forward return for that horizon. No mock data, no fake predictions: a model
that fails to train/fit is skipped with the error logged, never substituted.

FOUNDATION MODELS (5) are marked BLOCKED in the status ledger by this script
with the exact reasons — HF Hub is unreachable from this sandbox (HTTP 429 on
every request to huggingface.co, verified 2026-12-03), so zero-shot weights
cannot be downloaded and there is no offline checkpoint:
  Chronos (Amazon), Lag-Llama, Moirai (Salesforce), Time-LLM, FinGPT.

Usage: python3 scripts/task145_deep_learning.py [--models LSTM,GRU,...] [--foundation-only]
"""
import sys, os, json, time, gc, argparse, warnings
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
warnings.filterwarnings("ignore")

import numpy as np
import pandas as pd

import task145_models_lib as L
from walk_forward_backtesting import FC
from ml_integrity import HORIZONS

SCRIPT = "scripts/task145_deep_learning.py"
ROWS_BUDGET = 40000    # seeded cap per (model, horizon) — task138 precedent
EPOCHS = 10            # original 30/20 -> bounded CPU profile (documented)
BATCH = 128            # original 64 -> 128 (documented)
SEQ_BUDGET = 12000     # reference-model sequence cap (seeded)
SEQ_LEN = 30           # task99 PSX adaptation sequence length
REF_EPOCHS = 14        # task99 documented bound (500 -> 14)

GLOBAL_BUDGET_NOTE = (f"bounded CPU profile: rows<= {ROWS_BUDGET} seeded, epochs={EPOCHS}, "
                      f"batch={BATCH} (task138 row-cap precedent); original architecture "
                      f"recovered verbatim from the research implementation")


def _torch():
    import torch
    torch.set_num_threads(2)
    return torch


def global_train_predict(torch, net_cls, Xtr, ytr, Xp, epochs=EPOCHS, batch=BATCH, lr=0.01):
    """task83 train loop (Adam lr=0.01, MSE) on capped rows -> latest-bar preds."""
    import torch.nn as nn
    net = net_cls(len(FC))
    opt = torch.optim.Adam(net.parameters(), lr=lr)
    lf = nn.MSELoss()
    Xs = torch.from_numpy(Xtr[:, None, :])
    ys = torch.from_numpy(ytr.astype(np.float32))
    for _ in range(epochs):
        perm = torch.randperm(len(Xs))
        for i in range(0, len(Xs), batch):
            idx = perm[i:i + batch]
            opt.zero_grad()
            loss = lf(net(Xs[idx]), ys[idx])
            loss.backward()
            opt.step()
    with torch.no_grad():
        return net(torch.from_numpy(Xp[:, None, :])).numpy()


# ── task83 architectures (verbatim) ─────────────────────────────────────────
def arch_lstm(torch):
    import torch.nn as nn

    class Net(nn.Module):
        def __init__(self, din):
            super().__init__()
            self.rnn = nn.LSTM(din, 16, batch_first=True)
            self.fc = nn.Linear(16, 1)

        def forward(self, x):
            o, (hn, _) = self.rnn(x)
            return self.fc(hn[-1]).squeeze(-1)
    return Net


def arch_gru(torch):
    import torch.nn as nn

    class Net(nn.Module):
        def __init__(self, din):
            super().__init__()
            self.rnn = nn.GRU(din, 16, batch_first=True)
            self.fc = nn.Linear(16, 1)

        def forward(self, x):
            o, hn = self.rnn(x)
            return self.fc(hn[-1]).squeeze(-1)
    return Net


def arch_cnn_lstm(torch):
    import torch.nn as nn

    class Net(nn.Module):  # batch7 CNNLSTM (conv first — the saved-checkpoint variant)
        def __init__(self, din):
            super().__init__()
            self.cnn = nn.Conv1d(1, 8, 3, padding=1)
            self.lstm = nn.LSTM(8, 8, batch_first=True)
            self.fc = nn.Linear(8, 1)

        def forward(self, x):  # (N,1,F)
            c = torch.relu(self.cnn(x)).transpose(1, 2)  # (N,F,8)
            _, (hn, _) = self.lstm(c)
            return self.fc(hn[-1]).squeeze(-1)
    return Net


def arch_nbeats(torch):
    import torch.nn as nn

    class Net(nn.Module):  # batch7 NBEATS (2 blocks, hidden 16)
        def __init__(self, din):
            super().__init__()
            self.blocks = nn.ModuleList([nn.Sequential(
                nn.Linear(din, 16), nn.ReLU(), nn.Linear(16, 16), nn.ReLU(),
                nn.Linear(16, 16), nn.ReLU()) for _ in range(2)])
            self.bcs = nn.ModuleList([nn.Linear(16, din) for _ in range(2)])
            self.fcs = nn.ModuleList([nn.Linear(16, 1) for _ in range(2)])

        def forward(self, x):
            x = x.squeeze(1)
            fc = torch.zeros(x.shape[0])
            for i in range(len(self.blocks)):
                h = self.blocks[i](x)
                x = x - self.bcs[i](h)
                fc = fc + self.fcs[i](h).squeeze(-1)
            return fc
    return Net


def arch_timesnet(torch):
    import torch.nn as nn

    class Net(nn.Module):
        """TimesNet 2D-variation adaptation matching the WORKING trained
        checkpoint (data/backtest_reports/task84/models/TimesNet_*.pt:
        conv.weight (8,1,3) = Conv1d(1,8,k3) over the feature axis,
        fc.weight (1,152) = flatten(8*F) -> Linear). The batch7 Conv2d
        reshape variant never trained (shape error, logged in task83
        batch7_remaining.json); the task84 checkpoint is the genuine
        trained artifact, so its architecture is the recovered original."""
        def __init__(self, din):
            super().__init__()
            self.conv = nn.Conv1d(1, 8, kernel_size=3, padding=1)
            self.fc = nn.Linear(8 * din, 1)

        def forward(self, x):  # (N,1,F) -> conv over the feature axis
            c = torch.relu(self.conv(x)).flatten(1)  # (N, 8*F)
            return self.fc(c).squeeze(-1)
    return Net


def arch_informer(torch):
    import torch.nn as nn

    class Net(nn.Module):  # batch7 Informer (features-as-tokens encoder)
        def __init__(self, din):
            super().__init__()
            self.d_model = 16
            self.proj = nn.Linear(1, 16)
            self.pos = nn.Parameter(torch.zeros(1, din, 16))
            layer = nn.TransformerEncoderLayer(d_model=16, nhead=2, dim_feedforward=32,
                                               batch_first=True)
            self.encoder = nn.TransformerEncoder(layer, 1)
            self.fc = nn.Linear(16, 1)

        def forward(self, x):
            x = x.squeeze(1).unsqueeze(2)  # (N,F,1)
            x = self.proj(x) + self.pos
            x = self.encoder(x).mean(dim=1)
            return self.fc(x).squeeze(-1)
    return Net


def arch_patchtst(torch):
    import torch.nn as nn

    class Net(nn.Module):  # batch4 PatchTST (patch 4, d_model 16, nhead 2)
        def __init__(self, din, patch=4, d_model=16):
            super().__init__()
            self.patch = patch
            self.n_patches = (din + patch - 1) // patch
            self.proj = nn.Linear(patch, d_model)
            self.pos = nn.Parameter(torch.zeros(1, self.n_patches, d_model))
            layer = nn.TransformerEncoderLayer(d_model=d_model, nhead=2,
                                               dim_feedforward=32, batch_first=True)
            self.encoder = nn.TransformerEncoder(layer, 1)
            self.fc = nn.Linear(d_model, 1)

        def forward(self, x):
            x = x.squeeze(1)
            if x.shape[1] % self.patch != 0:
                pad = self.patch - x.shape[1] % self.patch
                x = torch.cat([x, torch.zeros(x.shape[0], pad)], dim=1)
            x = x.reshape(x.shape[0], self.n_patches, self.patch)
            x = self.proj(x) + self.pos
            x = self.encoder(x).mean(dim=1)
            return self.fc(x).squeeze(-1)
    return Net


def arch_transformer_lstm(torch):
    import torch.nn as nn

    class Net(nn.Module):
        """Transformer+LSTM hybrid matching the WORKING trained checkpoint
        (data/backtest_reports/task84/models/Transformer-LSTM_*.pt) and the
        task94/95 recovery architecture (TransformerLSTMInfer: the 19 FC
        features treated as a time axis of length 19, projected to d_model 8,
        TransformerEncoder(d8, nhead2, ff16) -> LSTM(8) -> Linear(8->1)).
        The batch4 variant (d_model=F, transposed input) never trained
        (embedding-dimension assertion, logged); the task94 reconstruction
        loaded the real weights, so it is the recovered original."""
        def __init__(self, seq_len=19, d_model=8):
            super().__init__()
            self.proj = nn.Linear(1, d_model)
            self.register_buffer("pos", torch.zeros(1, seq_len, d_model))
            layer = nn.TransformerEncoderLayer(d_model=d_model, nhead=2,
                                               dim_feedforward=16, batch_first=True)
            self.enc = nn.TransformerEncoder(layer, 1)
            self.lstm = nn.LSTM(d_model, d_model, batch_first=True)
            self.head = nn.Linear(d_model, 1)

        def forward(self, x):  # (N,1,F) -> features as a 19-step time axis
            x = x.squeeze(1).unsqueeze(2)  # (N, F, 1)
            h = self.proj(x) + self.pos[:, :x.shape[1], :]
            h = self.enc(h)
            out, _ = self.lstm(h)
            return self.head(out[:, -1, :]).squeeze(-1)
    return Net


# ── task99 reference architectures (verbatim, PSX adaptation) ───────────────
def build_ref_lstm(torch, n_features):
    import torch.nn as nn

    class JwStackedLSTM(nn.Module):
        """LSTM(96, seq) -> Drop(.25) -> LSTM(32) -> Drop(.25) -> Dense(3)."""
        def __init__(self):
            super().__init__()
            self.l1 = nn.LSTM(n_features, 96, batch_first=True)
            self.d1 = nn.Dropout(0.25)
            self.l2 = nn.LSTM(96, 32, batch_first=True)
            self.d2 = nn.Dropout(0.25)
            self.head = nn.Linear(32, 3)

        def forward(self, x):
            o, _ = self.l1(x)
            o = self.d1(o)
            _, (hn, _) = self.l2(o)
            return self.head(self.d2(hn[-1]))  # hn[-1]: (N, 32) last layer, last timestep
    return JwStackedLSTM()


def build_ref_cnn_lstm(torch, n_features):
    import torch.nn as nn

    class JwConvLSTM(nn.Module):
        """Conv(96,k8)->Conv(96,k6)->Drop(.25)->MaxPool(3)->LSTM(64)->Dense(3)."""
        def __init__(self):
            super().__init__()
            self.conv = nn.Sequential(
                nn.Conv1d(n_features, 96, kernel_size=8),
                nn.Conv1d(96, 96, kernel_size=6),
                nn.Dropout(0.25),
                nn.MaxPool1d(3),
            )
            self.lstm = nn.LSTM(96, 64, batch_first=True)
            self.drop = nn.Dropout(0.25)
            self.head = nn.Linear(64, 3)

        def forward(self, x):
            c = self.conv(x.permute(0, 2, 1))
            o, _ = self.lstm(c.permute(0, 2, 1))
            return self.head(self.drop(o[:, -1, :]))
    return JwConvLSTM()


def train_reference(torch, model, Xtr_seq, Ytr, Xp_seq, opt_name, epochs=REF_EPOCHS,
                    batch=32):
    import torch.nn as nn
    opt = (torch.optim.RMSprop(model.parameters(), lr=0.01, alpha=0.9, eps=1e-8,
                               weight_decay=0.0002) if opt_name == "rmsprop"
           else torch.optim.Adagrad(model.parameters(), lr=0.01, eps=1e-8,
                                    lr_decay=0.0002))
    lf = nn.L1Loss()  # reference loss = MAE (task99 documented)
    Xt = torch.from_numpy(Xtr_seq)
    Yt = torch.from_numpy(Ytr.astype(np.float32))
    for _ in range(epochs):
        perm = torch.randperm(len(Xt))
        for i in range(0, len(Xt), batch):
            idx = perm[i:i + batch]
            opt.zero_grad()
            loss = lf(model(Xt[idx]), Yt[idx])
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
    with torch.no_grad():
        return model(torch.from_numpy(Xp_seq)).numpy()  # (N, 3)


# ─── foundation-model blocker ledger ────────────────────────────────────────
FOUNDATION_BLOCKED = {
    "Chronos (Amazon)": "BLOCKED: chronos-forecasting installs cleanly, but the zero-shot "
                        "weights (amazon/chronos-t5-tiny) cannot be downloaded — every request to "
                        "huggingface.co returns HTTP 429 from this sandbox's egress (verified "
                        "2026-12-03, direct URL and via the library); no offline checkpoint exists "
                        "in the image. No fake zero-shot forecasts.",
    "Lag-Llama": "BLOCKED: requires the time-series-foundation-models/lag-llama repo + its HF "
                 "checkpoint; huggingface.co returns HTTP 429 on every request from this sandbox "
                 "(verified 2026-12-03) and the repo is not pip-installable. No offline weights.",
    "Moirai (Salesforce)": "BLOCKED: requires uni2ts + the Salesforce/moirai-1.1-R-small HF "
                           "checkpoint (the task95 smoke run used a dedicated .moirai-venv that no "
                           "longer exists in this image); huggingface.co returns HTTP 429 on every "
                           "request from this sandbox (verified 2026-12-03). No offline weights.",
    "Time-LLM": "BLOCKED: requires an LLM backbone (GPT-2/LLAMA family) downloaded from "
                "huggingface.co — HTTP 429 on every request from this sandbox (verified "
                "2026-12-03). The research side only ever produced an experimental_gpt2_baseline "
                "(n=4); no genuine Time-LLM checkpoint exists offline. No invented LLM forecasts.",
    "FinGPT": "BLOCKED: requires a FinGPT/financial-LLM checkpoint (multi-GB, HF-hosted; registry "
              "untrainedReason 'Requires BloombergGPT'); huggingface.co is unreachable from this "
              "sandbox (HTTP 429, verified 2026-12-03) and no offline checkpoint exists. "
              "Fine-tuning an LLM on 2 CPUs is also outside the compute envelope.",
}


def mark_foundation_blocked():
    for model_id, reason in FOUNDATION_BLOCKED.items():
        L.mark(model_id, "blocked", SCRIPT, 0,
               "BUY when forecast return over the horizon > +1% (not reachable — zero-shot "
               "foundation inference requires weights that cannot be downloaded here)",
               blocked_reason=reason)


# ─── main ────────────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="")
    ap.add_argument("--foundation-only", action="store_true")
    args = ap.parse_args()

    GLOBAL_MODELS = {
        "LSTM": arch_lstm, "GRU": arch_gru, "CNN-LSTM": arch_cnn_lstm,
        "N-BEATS": arch_nbeats, "TimesNet": arch_timesnet, "Informer": arch_informer,
        "PatchTST": arch_patchtst, "Transformer-LSTM": arch_transformer_lstm,
    }

    mark_foundation_blocked()

    if args.foundation_only:
        return
    if not L.ram_ok():
        print(f"SKIP run: RAM {L.ram_available_mb()}MB < {L.RAM_FLOOR_MB}MB (guard)")
        sys.exit(3)

    torch = _torch()

    cutoff = L.latest_cutoff()
    ts = int(time.time() * 1000)
    symbols = L.universe_symbols()
    print(f"deep learning: cutoff {cutoff}, {len(symbols)} symbols")
    df = L.load_frame(symbols)
    df = df.sort_values(["symbol", "date"]).reset_index(drop=True)

    # prediction rows: latest bar per symbol with finite features + >=30-bar history
    lb = L.latest_bars(df).copy()
    lb["symbol"] = lb["symbol"].astype(str).str.upper()
    latest_pos = {}
    for sym, sub in df.groupby("symbol"):
        sub = sub.dropna(subset=FC)
        if len(sub) < SEQ_LEN:
            continue
        latest_pos[str(sym).upper()] = len(sub) - 1

    done = L.done_counts(cutoff, list(lb["symbol"]))
    wanted = [m for m in args.models.split(",") if m] or \
        list(GLOBAL_MODELS) + ["TabNet", "Reference LSTM — PSX Adaptation",
                               "Reference CNN-LSTM — PSX Adaptation"]

    for model_id in wanted:
        if all(done.get(f"{model_id}|{h}", 0) >= len(lb) for h in HORIZONS):
            print(f"  = {model_id}: already complete for {cutoff}, skipped")
            continue
        t0 = time.time()
        try:
            if model_id in GLOBAL_MODELS:
                n_buy = run_global(torch, model_id, GLOBAL_MODELS[model_id], df, lb,
                                   cutoff, ts)
            elif model_id == "TabNet":
                n_buy = run_tabnet(df, lb, cutoff, ts)
            elif model_id.startswith("Reference"):
                n_buy = run_reference(torch, model_id, df, lb, latest_pos, cutoff, ts)
            else:
                print(f"  UNKNOWN model {model_id}")
                continue
            version = model_version(model_id)
            L.mark(model_id, "live", SCRIPT, L.count_written(cutoff, model_id), version)
            print(f"  + {model_id}: {n_buy} BUY total ({time.time()-t0:.0f}s)")
        except Exception as e:
            print(f"  FAIL {model_id}: {type(e).__name__}: {str(e)[:140]}")
        gc.collect()


def model_version(model_id):
    buy = ("BUY when forecast return over the horizon > +1%; score = forecast forward "
           "return; SELL->HOLD (long-only)")
    table = {
        "LSTM": f"LSTM(19->16)->Linear (task83 batch3 architecture; {GLOBAL_BUDGET_NOTE})",
        "GRU": f"GRU(19->16)->Linear (task83 batch3 architecture; {GLOBAL_BUDGET_NOTE})",
        "CNN-LSTM": f"Conv1d(1->8,k3)->LSTM(8)->Linear (task83 batch7 architecture; {GLOBAL_BUDGET_NOTE})",
        "N-BEATS": f"N-BEATS 2 residual blocks hidden 16, backcast+forecast (task83 batch7; {GLOBAL_BUDGET_NOTE})",
        "TimesNet": f"Conv1d(1->8,k3) over the feature axis -> flatten -> Linear (architecture recovered from the trained task84 TimesNet checkpoint; {GLOBAL_BUDGET_NOTE})",
        "Informer": f"features-as-tokens TransformerEncoder d16 nhead2 -> mean-pool (task83 batch7; {GLOBAL_BUDGET_NOTE})",
        "PatchTST": f"patch-4 -> d16 nhead2 TransformerEncoder -> GAP (task83 batch4; {GLOBAL_BUDGET_NOTE})",
        "Transformer-LSTM": f"features-as-19-step-time-axis TransformerEncoder(d8,nhead2,ff16) -> LSTM(8) -> Linear (architecture recovered from the trained task84 checkpoint via the task94/95 loader; {GLOBAL_BUDGET_NOTE})",
        "TabNet": f"TabNetRegressor(n_d=8, n_a=8, n_steps=3) pytorch-tabnet (task83 batch7; bounded: rows<= {ROWS_BUDGET} seeded, max_epochs={EPOCHS}, batch {BATCH}/virtual 64)",
        "Reference LSTM — PSX Adaptation": f"reference stacked LSTM(96)->LSTM(32), RMSprop lr=0.01 MAE loss, SEQ=30, 3-horizon head (task99 jw_reference_lstm reference_cpu_compact; documented deviations: epochs 500-> {REF_EPOCHS}, batch 4->32, rows<= {SEQ_BUDGET} seeded sequences)",
        "Reference CNN-LSTM — PSX Adaptation": f"reference Conv(96,k8)->Conv(96,k6)->Pool(3)->LSTM(64), Adagrad lr=0.01 MAE loss, SEQ=30, 3-horizon head (task99 jw_reference_cnn_lstm reference_cpu_compact; documented deviations: epochs 500-> {REF_EPOCHS}, batch 8->32, rows<= {SEQ_BUDGET} seeded sequences)",
    }
    return table[model_id] + "; " + buy


def run_global(torch, model_id, arch, df, lb, cutoff, ts):
    from sklearn.preprocessing import StandardScaler
    n_buy = 0
    for h in HORIZONS:
        tc = f"target_{h}d"
        elig = df.dropna(subset=[tc] + FC)
        elig = elig[np.isfinite(elig[tc])]
        if len(elig) < 200:
            print(f"    SKIP {model_id} {h}d: {len(elig)} eligible rows")
            continue
        X = elig[FC].values.astype(np.float32)
        y = elig[tc].values.astype(np.float32)
        X, y = L.seeded_cap(X, y, ROWS_BUDGET)
        sc = StandardScaler()
        Xtr = sc.fit_transform(X).astype(np.float32)
        Xp = sc.transform(lb[FC].values.astype(np.float32)).astype(np.float32)
        preds = global_train_predict(torch, arch(torch), Xtr, y, Xp)
        for i, (_, r) in enumerate(lb.iterrows()):
            pr = float(preds[i])
            if not np.isfinite(pr):
                continue
            sig = L.long_only("BUY" if pr > 0.01 else "HOLD")
            if sig == "BUY":
                n_buy += 1
            L.record(r["symbol"], model_id, h, cutoff, pr, sig, r["close"],
                     model_version(model_id), prediction_ts=ts)
        print(f"    {model_id} {h}d done ({len(Xtr)} train rows)")
    return n_buy


def run_tabnet(df, lb, cutoff, ts):
    from pytorch_tabnet.tab_model import TabNetRegressor
    n_buy = 0
    for h in HORIZONS:
        tc = f"target_{h}d"
        elig = df.dropna(subset=[tc] + FC)
        elig = elig[np.isfinite(elig[tc])]
        if len(elig) < 200:
            print(f"    SKIP TabNet {h}d: {len(elig)} eligible rows")
            continue
        X, y = L.seeded_cap(elig[FC].values.astype(np.float32),
                            elig[tc].values.reshape(-1, 1).astype(np.float32), ROWS_BUDGET)
        tnr = TabNetRegressor(n_d=8, n_a=8, n_steps=3, verbose=0,
                              device_name="cpu", seed=42)
        tnr.fit(X, y, max_epochs=EPOCHS, batch_size=BATCH, virtual_batch_size=64)
        p = tnr.predict(lb[FC].values.astype(np.float32)).flatten()
        for i, (_, r) in enumerate(lb.iterrows()):
            pr = float(p[i])
            if not np.isfinite(pr):
                continue
            sig = L.long_only("BUY" if pr > 0.01 else "HOLD")
            if sig == "BUY":
                n_buy += 1
            L.record(r["symbol"], "TabNet", h, cutoff, pr, sig, r["close"],
                     model_version("TabNet"), prediction_ts=ts)
        print(f"    TabNet {h}d done ({len(X)} train rows)")
    return n_buy


def run_reference(torch, model_id, df, lb, latest_pos, cutoff, ts):
    from sklearn.preprocessing import StandardScaler
    # training sequences: capped sample of rows with 30-bar history + mature target
    df_f = df.dropna(subset=FC).reset_index(drop=True)
    df_f["symbol"] = df_f["symbol"].astype(str).str.upper()
    ok = df_f.groupby("symbol").cumcount() >= SEQ_LEN - 1
    cand = df_f[ok & np.isfinite(df_f["target_21d"])]
    if len(cand) > SEQ_BUDGET:
        rng = np.random.RandomState(42)
        cand = cand.iloc[np.sort(rng.choice(len(cand), SEQ_BUDGET, replace=False))]
    sc = StandardScaler()
    sc.fit(df_f[FC].values.astype(np.float32))
    date_to_pos = {sym: pd.Series(np.arange(len(g)), index=g["date"].values)
                   for sym, g in df_f.groupby("symbol")}
    seqs, ys = [], []
    for _, row in cand.iterrows():
        pos = date_to_pos[row["symbol"]].get(row["date"])
        if pos is None or pos - SEQ_LEN + 1 < 0:
            continue
        vals = sc.transform(df_f.iloc[pos - SEQ_LEN + 1:pos + 1][FC].values).astype(np.float32)
        seqs.append(vals)
        ys.append([row["target_5d"], row["target_10d"], row["target_21d"]])
    if len(seqs) < 500:
        raise RuntimeError(f"only {len(seqs)} usable sequences")
    Xtr_seq = np.stack(seqs)
    Ytr = np.array(ys, dtype=np.float32)
    # prediction sequences: last 30 standardized bars per symbol
    Xp_seq, syms, closes = [], [], []
    for sym, sub in df_f.groupby("symbol"):
        if len(sub) < SEQ_LEN or sym not in latest_pos:
            continue
        Xp_seq.append(sc.transform(sub[FC].values[-SEQ_LEN:]).astype(np.float32))
        syms.append(sym)
        closes.append(float(sub["close"].iloc[-1]))
    Xp_seq = np.stack(Xp_seq)
    model = (build_ref_lstm(torch, len(FC)) if "LSTM" in model_id
             else build_ref_cnn_lstm(torch, len(FC)))
    opt_name = "rmsprop" if "LSTM" in model_id else "adagrad"
    preds = train_reference(torch, model, Xtr_seq, Ytr, Xp_seq, opt_name)  # (N,3)
    n_buy = 0
    for i, sym in enumerate(syms):
        for j, h in enumerate(HORIZONS):
            pr = float(preds[i, j])
            if not np.isfinite(pr):
                continue
            sig = L.long_only("BUY" if pr > 0.01 else "HOLD")
            if sig == "BUY":
                n_buy += 1
            L.record(sym, model_id, h, cutoff, pr, sig, closes[i],
                     model_version(model_id), prediction_ts=ts)
    print(f"    {model_id}: {len(Xtr_seq)} train sequences, {len(Xp_seq)} symbols")
    return n_buy


if __name__ == "__main__":
    main()
