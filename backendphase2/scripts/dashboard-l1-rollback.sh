#!/bin/bash
# L1: disable dashboard tile cache and recreate API only.
set -euo pipefail
APP_DIR="${1:-/home/ubuntu/apps/hrayntra_aws}"
ENVF="$APP_DIR/backendphase2/.env"
SERVICE="${2:-backendphase2}"

if [[ ! -f "$ENVF" ]]; then
  echo "Missing $ENVF" >&2
  exit 1
fi

if grep -q '^DASHBOARD_CACHE_ENABLED=' "$ENVF"; then
  sed -i 's/^DASHBOARD_CACHE_ENABLED=.*/DASHBOARD_CACHE_ENABLED=0/' "$ENVF"
else
  echo 'DASHBOARD_CACHE_ENABLED=0' >> "$ENVF"
fi

grep -E '^(DASHBOARD_CACHE_ENABLED|TJD_ENABLED|TCD_ENABLED|HQ_GCI_ENABLED)=' "$ENVF" || true
cd "$APP_DIR"
docker compose up -d --force-recreate --no-build --no-deps "$SERVICE"
sleep 8
docker exec "$SERVICE" sh -c 'echo runtime DASH=${DASHBOARD_CACHE_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u} GCI=${HQ_GCI_ENABLED:-u}'
echo L1_DASHBOARD_DONE
