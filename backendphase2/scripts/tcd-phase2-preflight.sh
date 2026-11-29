#!/bin/bash
# Phase 2 preflight — live backendphase2 DNS + source counts. No TCD writes.
set -euo pipefail
echo '===== live API env (DNS) ====='
docker exec backendphase2 printenv HEADQUARTERS_DATABASE_URL
docker exec backendphase2 printenv JOB_PORTAL_DATABASE_URL
docker exec backendphase2 printenv CANDIDATE_COMMON_DATABASE_URL
docker exec backendphase2 printenv TCD_ENABLED || echo 'TCD_ENABLED unset'
docker exec backendphase2 printenv HQ_GCI_ENABLED
echo '===== mongodb ====='
docker inspect mongodb --format 'restarts={{.RestartCount}} started={{.State.StartedAt}} oom={{.State.OOMKilled}}'
docker inspect gci-indexer --format 'gci={{.State.Status}} started={{.State.StartedAt}}'
docker inspect backendphase2 --format 'api={{.State.Status}} started={{.State.StartedAt}}'
docker ps --format '{{.Names}}' | grep -E 'tcd-indexer' || echo 'tcd-indexer not running'
echo '===== sidecar source/TCD counts ====='
docker run --rm --network host --entrypoint mongosh mongo:6 \
  mongodb://127.0.0.1:27017/headquarters --quiet --eval '
    print("GCI", db.global_candidate_index.countDocuments());
    print("TCD", db.tenant_candidate_directory.countDocuments());
    print("COMMONS", db.getSiblingDB("candidatecommon").candidate_commons.countDocuments());
    print("PORTAL", db.getSiblingDB("jobportal_phase2").candidates.countDocuments());
    print("INF01", db.getSiblingDB("inf01").candidates.countDocuments());
    print("INF01_VISIBLE", db.getSiblingDB("inf01").candidates.countDocuments({ isDeleted: { $ne: true } }));
  '
echo PREFLIGHT_OK
