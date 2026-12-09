#!/bin/bash
set -euo pipefail
echo "===== HEU16_TESTING ====="
TEST_APP=/home/ubuntu/apps/hrayntra_testing
CTN=backendphase2-testing
cd "$TEST_APP"
git fetch origin speed-proven-phase2
git checkout speed-proven-phase2
git pull --ff-only origin speed-proven-phase2
echo head=$(git rev-parse --short HEAD)

ENVF="$TEST_APP/backendphase2/.env"
for key in BILLING_SLIM_ENABLED CONTACTS_SLIM_ENABLED JOB_DRAWER_LEAN_ENABLED CANDIDATE_DRAWER_LEAN_ENABLED REPORTS_SLIM_ENABLED; do
  if grep -q "^${key}=" "$ENVF"; then sed -i "s/^${key}=.*/${key}=1/" "$ENVF"; else printf '\n%s=1\n' "$key" >> "$ENVF"; fi
done
grep -E '^(BILLING_SLIM_ENABLED|CONTACTS_SLIM_ENABLED|JOB_DRAWER_LEAN_ENABLED|CANDIDATE_DRAWER_LEAN_ENABLED|REPORTS_SLIM_ENABLED|JOB_DRAWER_CANDIDATES_FAST_ENABLED|TCD_ENABLED|TJD_ENABLED)=' "$ENVF"

docker compose build backendphase2 2>&1 | tail -20
docker compose up -d --force-recreate --no-deps backendphase2
sleep 14
docker exec "$CTN" sh -c 'echo runtime BILL=$BILLING_SLIM_ENABLED CONT=$CONTACTS_SLIM_ENABLED JOBL=$JOB_DRAWER_LEAN_ENABLED CANDL=$CANDIDATE_DRAWER_LEAN_ENABLED REP=$REPORTS_SLIM_ENABLED TCD=$TCD_ENABLED TJD=$TJD_ENABLED DRAWER=$JOB_DRAWER_CANDIDATES_FAST_ENABLED'

timeout 180s docker exec -w /app "$CTN" node /app/scripts/heu16-wave2-prove.mjs inf01
echo TESTING_PASS
