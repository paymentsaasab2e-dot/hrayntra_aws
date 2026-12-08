#!/bin/bash
# TJD L1 — flag off + recreate live API only. Does not touch TCD/GCI/Mongo/indexers.
set -euo pipefail
ROOT=/home/ubuntu/apps/hrayntra_aws
ENVF="$ROOT/backendphase2/.env"
cd "$ROOT"

if grep -q '^TJD_ENABLED=' "$ENVF" 2>/dev/null; then
  sed -i 's/^TJD_ENABLED=.*/TJD_ENABLED=0/' "$ENVF"
else
  printf '\nTJD_ENABLED=0\n' >> "$ENVF"
fi

# Never clear TCD/GCI
grep -E '^(TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF" || true

docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 10
docker exec backendphase2 sh -c 'echo TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u} GCI=${HQ_GCI_ENABLED:-u}'
docker ps --filter name=^backendphase2$ --format '{{.Names}} {{.Status}} {{.StartedAt}}'
docker ps --filter name=tcd-indexer --format '{{.Names}} {{.Status}}'
docker ps --filter name=gci-indexer --format '{{.Names}} {{.Status}}'
echo L1_TJD_OK
