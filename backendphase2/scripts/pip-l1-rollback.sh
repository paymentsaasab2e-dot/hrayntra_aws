#!/bin/bash
# L1: disable Placements/Interviews/Pipeline slim flags and recreate API only.
set -euo pipefail
APP_DIR="${1:-/home/ubuntu/apps/hrayntra_aws}"
ENVF="$APP_DIR/backendphase2/.env"
SERVICE="${2:-backendphase2}"

if [[ ! -f "$ENVF" ]]; then
  echo "Missing $ENVF" >&2
  exit 1
fi

for key in PLACEMENTS_SLIM_ENABLED INTERVIEWS_SLIM_ENABLED PIPELINE_SLIM_ENABLED; do
  if grep -q "^${key}=" "$ENVF"; then
    sed -i "s/^${key}=.*/${key}=0/" "$ENVF"
  else
    echo "${key}=0" >> "$ENVF"
  fi
done

grep -E '^(PLACEMENTS_SLIM_ENABLED|INTERVIEWS_SLIM_ENABLED|PIPELINE_SLIM_ENABLED|LEADS_SLIM_ENABLED|CLIENTS_SLIM_ENABLED|DASHBOARD_CACHE_ENABLED|TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF" || true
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
docker exec "$SERVICE" sh -c 'echo runtime PLACE=${PLACEMENTS_SLIM_ENABLED:-u} INT=${INTERVIEWS_SLIM_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u}'
echo L1_PIP_DONE
