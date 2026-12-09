#!/bin/bash
set -euo pipefail
ENVF=/home/ubuntu/apps/hrayntra_testing/backendphase2/.env
CTN=backendphase2-testing
cd /home/ubuntu/apps/hrayntra_testing

echo '=== BEFORE (flag off) ==='
if grep -q '^JOB_DRAWER_CANDIDATES_FAST_ENABLED=' "$ENVF"; then
  sed -i 's/^JOB_DRAWER_CANDIDATES_FAST_ENABLED=.*/JOB_DRAWER_CANDIDATES_FAST_ENABLED=0/' "$ENVF"
else
  echo 'JOB_DRAWER_CANDIDATES_FAST_ENABLED=0' >> "$ENVF"
fi
docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 10
docker exec -w /app "$CTN" node -e "import('./src/config/env.js').then(m=>console.log('DRAWER',m.env.JOB_DRAWER_CANDIDATES_FAST_ENABLED))"
timeout 90s docker exec -w /app "$CTN" node /app/scripts/drawer-cand-profile.mjs

echo '=== AFTER (flag on) ==='
sed -i 's/^JOB_DRAWER_CANDIDATES_FAST_ENABLED=.*/JOB_DRAWER_CANDIDATES_FAST_ENABLED=1/' "$ENVF"
docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 10
docker exec -w /app "$CTN" node -e "import('./src/config/env.js').then(m=>console.log('DRAWER',m.env.JOB_DRAWER_CANDIDATES_FAST_ENABLED))"
timeout 90s docker exec -w /app "$CTN" node /app/scripts/drawer-cand-profile.mjs
timeout 120s docker exec -w /app "$CTN" node /app/scripts/job-drawer-candidates-bench.mjs

docker exec "$CTN" sh -c 'echo TCD=$TCD_ENABLED TJD=$TJD_ENABLED DASH=$DASHBOARD_CACHE_ENABLED CLIENTS=$CLIENTS_SLIM_ENABLED LEADS=$LEADS_SLIM_ENABLED PLACE=$PLACEMENTS_SLIM_ENABLED INT=$INTERVIEWS_SLIM_ENABLED PIP=$PIPELINE_SLIM_ENABLED GCI=$HQ_GCI_ENABLED DRAWER=$JOB_DRAWER_CANDIDATES_FAST_ENABLED'
echo TESTING_PASS
