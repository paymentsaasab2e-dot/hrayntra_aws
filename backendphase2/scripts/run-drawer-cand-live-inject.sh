#!/bin/bash
set -euo pipefail
echo "===== DRAWER_CAND_LIVE ====="
SRC=/home/ubuntu/apps/hrayntra_testing/backendphase2
LIVE=/home/ubuntu/apps/hrayntra_aws
APP="$LIVE/backendphase2"
CTN=backendphase2
TS=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP=/home/ubuntu/drawer-cand-fast-live-backup-$TS
mkdir -p "$BACKUP" /tmp/drawer-cand-inject

cp -f "$SRC/src/modules/match/match.service.js" /tmp/drawer-cand-inject/
cp -f "$SRC/src/modules/candidate/candidate.service.js" /tmp/drawer-cand-inject/
cp -f "$SRC/src/config/env.js" /tmp/drawer-cand-inject/
cp -f "$SRC/scripts/drawer-cand-profile.mjs" /tmp/drawer-cand-inject/
cp -f "$SRC/scripts/job-drawer-candidates-bench.mjs" /tmp/drawer-cand-inject/
cp -f "$SRC/scripts/job-drawer-cand-l1-rollback.sh" "$APP/scripts/job-drawer-cand-l1-rollback.sh"
chmod +x "$APP/scripts/job-drawer-cand-l1-rollback.sh"

BEFORE=$(docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({tcd:db.tenant_candidate_directory.countDocuments(), gci:db.global_candidate_index.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})')
echo before=$BEFORE
echo pre=$(docker exec "$CTN" sh -c 'echo DRAWER=${JOB_DRAWER_CANDIDATES_FAST_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u} GCI=${HQ_GCI_ENABLED:-u} CLIENTS=${CLIENTS_SLIM_ENABLED:-u} LEADS=${LEADS_SLIM_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u}')

docker cp ${CTN}:/app/src/modules/match/match.service.js "$BACKUP/" || true
docker cp ${CTN}:/app/src/modules/candidate/candidate.service.js "$BACKUP/" || true
docker cp ${CTN}:/app/src/config/env.js "$BACKUP/" || true
cp -a "$APP/.env" "$BACKUP/dotenv"
docker tag hrayntra_aws-backendphase2:latest "hrayntra_aws-backendphase2:pre-drawer-cand-$TS" || true

docker cp /tmp/drawer-cand-inject/match.service.js ${CTN}:/app/src/modules/match/match.service.js
docker cp /tmp/drawer-cand-inject/candidate.service.js ${CTN}:/app/src/modules/candidate/candidate.service.js
docker cp /tmp/drawer-cand-inject/env.js ${CTN}:/app/src/config/env.js
docker cp /tmp/drawer-cand-inject/drawer-cand-profile.mjs ${CTN}:/app/scripts/drawer-cand-profile.mjs
docker cp /tmp/drawer-cand-inject/job-drawer-candidates-bench.mjs ${CTN}:/app/scripts/job-drawer-candidates-bench.mjs
cp -f /tmp/drawer-cand-inject/match.service.js "$APP/src/modules/match/"
cp -f /tmp/drawer-cand-inject/candidate.service.js "$APP/src/modules/candidate/"
cp -f /tmp/drawer-cand-inject/env.js "$APP/src/config/"

docker exec -w /app "$CTN" node -e "import('./src/config/env.js').then(()=>import('./src/modules/candidate/candidate.service.js')).then(()=>import('./src/modules/match/match.service.js')).then(()=>console.log('DRAWER_CAND_OK')).catch(e=>{console.error(e);process.exit(1)})"
docker commit "$CTN" hrayntra_aws-backendphase2:latest

ENVF="$APP/.env"
key=JOB_DRAWER_CANDIDATES_FAST_ENABLED
if grep -q "^${key}=" "$ENVF"; then sed -i "s/^${key}=.*/${key}=1/" "$ENVF"; else printf '\n%s=1\n' "$key" >> "$ENVF"; fi
grep -E '^(JOB_DRAWER_CANDIDATES_FAST_ENABLED|PIPELINE_SLIM_ENABLED|PLACEMENTS_SLIM_ENABLED|INTERVIEWS_SLIM_ENABLED|LEADS_SLIM_ENABLED|CLIENTS_SLIM_ENABLED|DASHBOARD_CACHE_ENABLED|TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF"

cd "$LIVE"
docker stop backendphase2 || true
docker rm backendphase2 || true
for id in $(docker ps -aq --filter name=backendphase2); do
  name=$(docker inspect -f '{{.Name}}' "$id" | sed 's#^/##')
  if [ "$name" != "backendphase2-testing" ] && [ "$name" != "backendphase2" ] && [[ "$name" == *backendphase2* ]]; then
    docker rm -f "$id" || true
  fi
done
docker compose up -d --no-build --no-deps backendphase2
sleep 14

if ! docker ps --format '{{.Names}}' | grep -qx backendphase2; then
  echo RECOVER_FAIL
  exit 1
fi

docker exec backendphase2 sh -c 'echo runtime DRAWER=${JOB_DRAWER_CANDIDATES_FAST_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u} GCI=${HQ_GCI_ENABLED:-u} CLIENTS=${CLIENTS_SLIM_ENABLED:-u} LEADS=${LEADS_SLIM_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u}'
docker exec -w /app backendphase2 node -e "import('./src/config/env.js').then(m=>console.log({DRAWER:m.env.JOB_DRAWER_CANDIDATES_FAST_ENABLED,PIP:m.env.PIPELINE_SLIM_ENABLED,TCD:m.env.TCD_ENABLED,TJD:m.env.TJD_ENABLED,GCI:m.env.HQ_GCI_ENABLED}))"

echo '===== LIVE PROFILE ====='
timeout 90s docker exec -w /app backendphase2 node /app/scripts/drawer-cand-profile.mjs
echo '===== LIVE BENCH ====='
timeout 120s docker exec -w /app backendphase2 node /app/scripts/job-drawer-candidates-bench.mjs

AFTER=$(docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({tcd:db.tenant_candidate_directory.countDocuments(), gci:db.global_candidate_index.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})')
echo after=$AFTER
echo backup=$BACKUP
echo LIVE_PASS
