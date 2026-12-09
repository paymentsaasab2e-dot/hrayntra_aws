#!/bin/bash
# L1: disable HEU-11..15 flags and recreate API only.
set -euo pipefail
APP_DIR="${1:-/home/ubuntu/apps/hrayntra_aws}"
ENVF="$APP_DIR/backendphase2/.env"
SERVICE="${2:-backendphase2}"

if [[ ! -f "$ENVF" ]]; then
  echo "Missing $ENVF" >&2
  exit 1
fi

for key in BILLING_SLIM_ENABLED CONTACTS_SLIM_ENABLED JOB_DRAWER_LEAN_ENABLED CANDIDATE_DRAWER_LEAN_ENABLED REPORTS_SLIM_ENABLED; do
  if grep -q "^${key}=" "$ENVF"; then
    sed -i "s/^${key}=.*/${key}=0/" "$ENVF"
  else
    echo "${key}=0" >> "$ENVF"
  fi
done

grep -E '^(BILLING_SLIM_ENABLED|CONTACTS_SLIM_ENABLED|JOB_DRAWER_LEAN_ENABLED|CANDIDATE_DRAWER_LEAN_ENABLED|REPORTS_SLIM_ENABLED|JOB_DRAWER_CANDIDATES_FAST_ENABLED|PIPELINE_SLIM_ENABLED|TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF" || true
cd "$APP_DIR"
docker stop "$SERVICE" || true
docker rm "$SERVICE" || true
for id in $(docker ps -aq --filter name=backendphase2); do
  name=$(docker inspect -f '{{.Name}}' "$id" | sed 's#^/##')
  if [ "$name" != "backendphase2" ] && [ "$name" != "backendphase2-testing" ] && [[ "$name" == *backendphase2* ]]; then
    docker rm -f "$id" || true
  fi
done
docker compose up -d --no-build --no-deps "$SERVICE"
sleep 8
docker exec "$SERVICE" sh -c 'echo runtime BILL=$BILLING_SLIM_ENABLED CONT=$CONTACTS_SLIM_ENABLED JOBL=$JOB_DRAWER_LEAN_ENABLED CANDL=$CANDIDATE_DRAWER_LEAN_ENABLED REP=$REPORTS_SLIM_ENABLED TCD=$TCD_ENABLED TJD=$TJD_ENABLED'
echo L1_HEU16_WAVE2_DONE
