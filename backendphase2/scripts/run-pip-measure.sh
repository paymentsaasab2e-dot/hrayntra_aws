#!/bin/bash
set -euo pipefail
sed -i 's/\r$//' /tmp/pip-measure.mjs
docker cp /tmp/pip-measure.mjs backendphase2-testing:/app/scripts/pip-measure.mjs
docker exec -w /app backendphase2-testing node /app/scripts/pip-measure.mjs
