#!/bin/bash
# TCD Phase 3 preflight — no writes. Confirm live DNS, counts, GCI, RestartCount.
set -euo pipefail
echo '===== live API env ====='
docker exec backendphase2 printenv HEADQUARTERS_DATABASE_URL
docker exec backendphase2 sh -c 'printenv TCD_ENABLED || echo TCD_ENABLED_unset'
docker exec backendphase2 printenv HQ_GCI_ENABLED
echo '===== inspect ====='
echo -n 'mongodb_restarts='; docker inspect -f '{{.RestartCount}}' mongodb
echo -n 'mongodb_started='; docker inspect -f '{{.State.StartedAt}}' mongodb
echo -n 'gci='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'api='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' backendphase2
docker ps --format '{{.Names}}' | grep -E '^tcd-indexer$' || echo 'tcd-indexer not running'
echo '===== sidecar counts ====='
docker run --rm --network host --entrypoint mongosh mongo:6 \
  mongodb://127.0.0.1:27017/headquarters --quiet --eval '
    print("GCI", db.global_candidate_index.countDocuments());
    print("TCD", db.tenant_candidate_directory.countDocuments());
    print("COMMONS", db.getSiblingDB("candidatecommon").candidate_commons.countDocuments());
    print("PORTAL", db.getSiblingDB("jobportal_phase2").candidates.countDocuments());
    print("INF01", db.getSiblingDB("inf01").candidates.countDocuments());
    print("TES01", db.getSiblingDB("tes01").candidates.countDocuments());
  '
echo PREFLIGHT_OK
