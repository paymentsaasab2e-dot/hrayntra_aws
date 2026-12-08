#!/bin/bash
set -euo pipefail
sed -i 's/\r$//' /tmp/clients-measure.mjs
docker cp /tmp/clients-measure.mjs backendphase2-testing:/app/scripts/clients-measure.mjs
docker exec -w /app backendphase2-testing node /app/scripts/clients-measure.mjs
