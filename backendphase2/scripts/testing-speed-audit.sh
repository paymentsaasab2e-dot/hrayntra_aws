#!/bin/bash
set -euo pipefail
echo "===== TESTING_AUDIT ====="
echo "now=$(date -u +%Y-%m-%dT%H:%M:%SZ)"

echo "----- testing git -----"
cd /home/ubuntu/apps/hrayntra_testing
git fetch origin main speed-proven-phase2 >/dev/null 2>&1 || true
echo testing_head=$(git rev-parse --short HEAD)
echo testing_branch=$(git rev-parse --abbrev-ref HEAD)
echo origin_main=$(git rev-parse --short origin/main)
echo origin_speed=$(git rev-parse --short origin/speed-proven-phase2)
git log --oneline HEAD..origin/main | head -15 || true
echo "behind_main_count=$(git rev-list --count HEAD..origin/main 2>/dev/null || echo ?)"
git log --oneline HEAD..origin/speed-proven-phase2 | head -10 || true

echo "----- testing container flags -----"
docker exec backendphase2-testing sh -c 'echo GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} TJD=${TJD_ENABLED:-u} DASH=${DASHBOARD_CACHE_ENABLED:-u} CLIENTS=${CLIENTS_SLIM_ENABLED:-u} LEADS=${LEADS_SLIM_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u} INT=${INTERVIEWS_SLIM_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} ORG_CACHE=${CANDIDATE_ORG_CACHE_ENABLED:-u} ORG_TTL=${CANDIDATE_ORG_CACHE_TTL_SEC:-u} AUTH_TTL=${AUTH_LOCAL_CACHE_TTL_SEC:-u}'
echo testing_image=$(docker inspect -f '{{.Image}}' backendphase2-testing)
echo "----- live for compare -----"
docker exec backendphase2 sh -c 'echo LIVE GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} TJD=${TJD_ENABLED:-u} DASH=${DASHBOARD_CACHE_ENABLED:-u} CLIENTS=${CLIENTS_SLIM_ENABLED:-u} LEADS=${LEADS_SLIM_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u} INT=${INTERVIEWS_SLIM_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} ORG_CACHE=${CANDIDATE_ORG_CACHE_ENABLED:-u}' || true

echo "----- testing .env speed flags -----"
ENVF=/home/ubuntu/apps/hrayntra_testing/backendphase2/.env
grep -E '^(HQ_GCI_ENABLED|TCD_ENABLED|TJD_ENABLED|DASHBOARD_CACHE_ENABLED|CLIENTS_SLIM_ENABLED|LEADS_SLIM_ENABLED|PLACEMENTS_SLIM_ENABLED|INTERVIEWS_SLIM_ENABLED|PIPELINE_SLIM_ENABLED|CANDIDATE_ORG_CACHE_ENABLED|CANDIDATE_ORG_CACHE_TTL_SEC|AUTH_LOCAL_CACHE_TTL_SEC)=' "$ENVF" || true

echo "----- code presence in testing container -----"
docker exec backendphase2-testing sh -c '
  test -f /app/src/modules/candidate/tenant-candidate-directory/tcd.list.service.js && echo TCD_MOD=yes || echo TCD_MOD=no
  test -f /app/src/modules/job/tenant-job-directory/tjd.list.service.js && echo TJD_MOD=yes || echo TJD_MOD=no
  test -f /app/src/modules/dashboard/tile-cache/dashboardTileCache.js && echo DASH_MOD=yes || echo DASH_MOD=no
  test -f /app/src/modules/hq/global-candidate-index/gci.list.service.js && echo GCI_MOD=yes || echo GCI_MOD=no
  grep -n "listAllCandidates" -A5 /app/src/modules/hq/hq-portal.service.js | head -12
  grep -n "CANDIDATE_ORG_CACHE" /app/src/services/candidateRetrieval/cacheKeys.js | head -10
  grep -n "PLACEMENTS_SLIM\|PIPELINE_SLIM\|CLIENTS_SLIM\|LEADS_SLIM\|DASHBOARD_CACHE\|TCD_ENABLED\|TJD_ENABLED" /app/src/config/env.js | head -30
'

echo "----- hq counts -----"
docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({gci:db.global_candidate_index.countDocuments(), tcd:db.tenant_candidate_directory.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})'
echo AUDIT_DONE
