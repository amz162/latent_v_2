#!/bin/bash
# Chunked live-prediction cycle (Task 133 expansion): 5 chunks x ~97 symbols.
# Each chunk run is idempotent (dedupKey) — safe to re-run; memory is logged
# before/after each chunk and a chunk is skipped if available RAM < 1200 MB.
cd /home/hatch/workspace/latent-v2
export TMPDIR=/home/hatch/workspace/.tmp
for i in 1 2 3 4 5; do
  avail=$(free -m | awk '/^Mem:/{print $7}')
  echo "[chunk $i] available RAM before: ${avail} MB"
  if [ "$avail" -lt 1200 ]; then echo "[chunk $i] SKIPPED — low memory"; continue; fi
  PREDICTION_MANIFEST=data/backtest_reports/runs/liquid_all_20261202_chunk$i/manifest.json \
    PYTHONUNBUFFERED=1 .venv-ml/bin/python scripts/generate_live_predictions.py \
    >> predictions_chunks.log 2>&1
  echo "[chunk $i] done rc=$? — predictions in DB now: $(sqlite3 db/custom.db 'SELECT COUNT(*) FROM PredictionHistory')"
done
echo "ALL CHUNKS DONE"
