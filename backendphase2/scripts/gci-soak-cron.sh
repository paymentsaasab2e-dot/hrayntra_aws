#!/bin/bash
# Phase 5 soak sample every 6h. No source writes. No container restarts.
set -u
LOGDIR=/home/ubuntu/gci-indexer-logs
mkdir -p "$LOGDIR"
TS=$(date -u +%Y-%m-%dT%H:%M:%SZ)
{
  echo "=== soak $TS ==="
  docker exec backendphase2 printenv HQ_GCI_ENABLED || echo FLAG_MISSING
  docker exec backendphase2-testing printenv HQ_GCI_ENABLED || echo testing_missing
  docker ps --filter name=gci-indexer --format 'worker={{.Names}} {{.Status}}'
  docker ps --filter name=backendphase2 --format '{{.Names}} {{.Status}}'
  docker exec -w /app backendphase2 node /app/scripts/gci-soak-sample.mjs
  echo "-- api errors last 6h --"
  docker logs backendphase2 --since 6h 2>&1 | grep -ciE 'MongoServerError|uncaughtException|listAllCandidates' || true
  docker logs backendphase2 --since 6h 2>&1 | grep -ciE 'serving /hq/candidates from GCI' || true
  echo "-- worker errors --"
  grep -cE '"event":"(row_error|fatal|batch_errors)"' "$LOGDIR/gci-indexer.log" || true
  tail -n 3 "$LOGDIR/gci-indexer.log" || true
  echo
} >> "$LOGDIR/gci-soak.log" 2>&1
