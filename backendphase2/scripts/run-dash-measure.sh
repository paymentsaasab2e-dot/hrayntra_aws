#!/bin/bash
set -euo pipefail
sed -i 's/\r$//' /tmp/dash-measure.mjs
docker cp /tmp/dash-measure.mjs backendphase2-testing:/app/scripts/dash-measure.mjs
ls -la /app/scripts/dash-measure.mjs 2>/dev/null || docker exec backendphase2-testing ls -la /app/scripts/dash-measure.mjs
docker exec -w /app backendphase2-testing node /app/scripts/dash-measure.mjs
