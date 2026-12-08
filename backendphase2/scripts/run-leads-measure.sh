#!/bin/bash
set -euo pipefail
sed -i 's/\r$//' /tmp/leads-measure.mjs
docker cp /tmp/leads-measure.mjs backendphase2-testing:/app/scripts/leads-measure.mjs
docker exec -w /app backendphase2-testing node /app/scripts/leads-measure.mjs
