#!/bin/bash
# L1: disable Clients slim list and recreate API only.
set -euo pipefail
APP_DIR="${1:-/home/ubuntu/apps/hrayntra_aws}"
ENVF="$APP_DIR/backendphase2/.env"
SERVICE="${2:-backendphase2}"

if [[ ! -f "$ENVF" ]]; then
  echo "Missing $ENVF" >&2
  exit 1
fi

if grep -q '^CLIENTS_SLIM_ENABLED=' "$ENVF"; then
  sed -i 's/^CLIENTS_SLIM_ENABLED=.*/CLIENTS_SLIM_ENABLED=0/' "$ENVF"
else
  echo 'CLIENTS_SLIM_ENABLED=0' >> "$ENVF"
fi

grep -E '^(CLIENTS_SLIM_ENABLED|DASHBOARD_CACHE_ENABLED|TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF" || true
cd "$APP_DIR"
docker compose up -d --force-recreate --no-build --no-deps "$SERVICE"
sleep 8
# recover compose orphan name conflicts
if ! docker ps --format '{{.Names}}' | grep -qx "$SERVICE"; then
  docker ps -a --filter name="$SERVICE" --format '{{.ID}} {{.Names}} {{.Status}}' || true
  for id in $(docker ps -aq --filter name=backendphase2); do
    name=$(docker inspect -f '{{.Name}}' "$id" | sed 's#^/##')
    if [ "$name" != "backendphase2" ] && [ "$name" != "backendphase2-testing" ] && [[ "$name" == *backendphase2* ]]; then
      docker rm -f "$id" || true
    fi
  done
  docker compose up -d --no-build --no-deps "$SERVICE"
  sleep 8
fi
docker exec "$SERVICE" sh -c 'echo runtime CLIENTS_SLIM=${CLIENTS_SLIM_ENABLED:-u} DASH=${DASHBOARD_CACHE_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u} GCI=${HQ_GCI_ENABLED:-u}'
echo L1_CLIENTS_DONE
