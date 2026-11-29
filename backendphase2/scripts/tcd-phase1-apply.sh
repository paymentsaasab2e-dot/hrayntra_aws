#!/bin/bash
# Phase 1 apply: sidecar mongosh createCollection+indexes. Never mongodump.
# Never docker exec mongodump. Never recreate backendphase2 / gci-indexer.
set -euo pipefail
INDEXES=/tmp/tcd-phase1-indexes.js
EXPLAIN=/tmp/tcd-phase1-explain.js
[[ -f "${INDEXES}" && -f "${EXPLAIN}" ]] || { echo 'missing index/explain scripts'; exit 1; }

echo '===== BEFORE ====='
BEFORE_RESTARTS=$(docker inspect mongodb --format '{{.RestartCount}}')
BEFORE_STARTED=$(docker inspect mongodb --format '{{.State.StartedAt}}')
BEFORE_OOM=$(docker inspect mongodb --format '{{.State.OOMKilled}}')
echo "mongodb_restarts=${BEFORE_RESTARTS} started=${BEFORE_STARTED} oom=${BEFORE_OOM}"
docker inspect gci-indexer --format 'gci={{.State.Status}} started={{.State.StartedAt}}'
docker inspect backendphase2 --format 'api={{.State.Status}} started={{.State.StartedAt}}'
docker exec backendphase2 printenv HQ_GCI_ENABLED
docker exec backendphase2 printenv TCD_ENABLED || echo 'TCD_ENABLED unset on live'

echo '===== create empty TCD + indexes via sidecar mongosh ====='
docker run --rm --network host --entrypoint mongosh \
  -v "${INDEXES}:/indexes.js:ro" \
  mongo:6 \
  mongodb://127.0.0.1:27017/headquarters --quiet --file /indexes.js

echo '===== explain IXSCAN ====='
docker run --rm --network host --entrypoint mongosh \
  -v "${EXPLAIN}:/explain.js:ro" \
  mongo:6 \
  mongodb://127.0.0.1:27017/headquarters --quiet --file /explain.js

echo '===== AFTER ====='
AFTER_RESTARTS=$(docker inspect mongodb --format '{{.RestartCount}}')
AFTER_STARTED=$(docker inspect mongodb --format '{{.State.StartedAt}}')
AFTER_OOM=$(docker inspect mongodb --format '{{.State.OOMKilled}}')
echo "mongodb_restarts=${AFTER_RESTARTS} started=${AFTER_STARTED} oom=${AFTER_OOM}"
docker inspect gci-indexer --format 'gci={{.State.Status}} started={{.State.StartedAt}}'
docker inspect backendphase2 --format 'api={{.State.Status}} started={{.State.StartedAt}}'
docker exec backendphase2 printenv HQ_GCI_ENABLED

if [[ "${AFTER_RESTARTS}" != "${BEFORE_RESTARTS}" ]]; then
  echo "FAIL RestartCount increased ${BEFORE_RESTARTS} -> ${AFTER_RESTARTS}"
  exit 1
fi
if [[ "${AFTER_STARTED}" != "${BEFORE_STARTED}" ]]; then
  echo "FAIL mongodb StartedAt changed"
  exit 1
fi
echo 'PHASE1_APPLY_OK'
