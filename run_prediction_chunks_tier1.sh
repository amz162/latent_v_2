#!/bin/bash
# Tier-1 chunked prediction cycle (Task 138): the 18 sklearn-family models,
# same 5 chunk manifests as the core cycle. Idempotent + skip-if-complete,
# so a re-run only trains what is missing. RAM guard mirrors the core script.
cd /home/hatch/workspace/latent-v2
export TMPDIR=/home/hatch/workspace/.tmp
for i in 1 2 3 4 5; do
  avail=$(free -m | awk '/^Mem:/{print $7}')
  echo "[tier1 chunk $i] available RAM before: ${avail} MB"
  if [ "$avail" -lt 1200 ]; then echo "[tier1 chunk $i] SKIPPED — low memory"; continue; fi
  PREDICTION_MANIFEST=data/backtest_reports/runs/liquid_all_20261202_chunk$i/manifest.json \
    PYTHONUNBUFFERED=1 .venv-ml/bin/python scripts/task138_tier1_models.py \
    >> predictions_chunks_tier1.log 2>&1
  echo "[tier1 chunk $i] done rc=$?"
done
echo "TIER1 CHUNKS DONE"
