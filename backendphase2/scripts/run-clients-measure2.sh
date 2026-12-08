#!/bin/bash
set -euo pipefail
# Restart testing API so in-memory merge cache is cold
cd /home/ubuntu/apps/hrayntra_testing
docker compose up -d --force-recreate --no-build --no-deps backendphase2 2>/dev/null || true
sleep 8
sed -i 's/\r$//' /tmp/clients-measure2.mjs
docker cp /tmp/clients-measure2.mjs backendphase2-testing:/app/scripts/clients-measure2.mjs
docker exec backendphase2-testing sh -c 'echo up DASH=${DASHBOARD_CACHE_ENABLED:-u} TJD=${TJD_ENABLED:-u} TCD=${TCD_ENABLED:-u}'
docker exec -w /app backendphase2-testing node /app/scripts/clients-measure2.mjs
