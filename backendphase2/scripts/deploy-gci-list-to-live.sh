#!/bin/bash
# Deploy GCI list path onto a live backendphase2 IMAGE that predates GCI.
# Used in Phase 4: live was main 823587af (23 Nov) with no GCI module.
# Flag-only restart is a no-op on that image.
#
# Does NOT rebuild from main. Does NOT restart gci-indexer.
# Recreates backendphase2 only (--no-deps --no-build after docker commit).
#
# Usage (on EC2, after files exist in ~/apps/hrayntra_aws/backendphase2):
#   bash scripts/deploy-gci-list-to-live.sh
set -euo pipefail
ROOT=/home/ubuntu/apps/hrayntra_aws
APP="$ROOT/backendphase2"
cd "$ROOT"

test -d "$APP/src/modules/hq/global-candidate-index"
grep -q HQ_GCI_ENABLED "$APP/src/config/env.js"
grep -q gciListService "$APP/src/modules/hq/hq-portal.service.js"

# Keep L1 working: merge block must still exist until Phase 5 delete.
grep -q getJobPortalPrismaClient "$APP/src/modules/hq/hq-portal.service.js"

if grep -q '^HQ_GCI_ENABLED=' "$APP/.env"; then
  sed -i 's/^HQ_GCI_ENABLED=.*/HQ_GCI_ENABLED=1/' "$APP/.env"
else
  printf '\nHQ_GCI_ENABLED=1\n' >> "$APP/.env"
fi

docker tag hrayntra_aws-backendphase2:latest hrayntra_aws-backendphase2:pre-gci-phase4 2>/dev/null \
  || docker tag hrayntra_aws-backendphase2 hrayntra_aws-backendphase2:pre-gci-phase4 || true

docker exec backendphase2 mkdir -p /app/src/modules/hq/global-candidate-index
docker cp "$APP/src/modules/hq/global-candidate-index/." backendphase2:/app/src/modules/hq/global-candidate-index/
docker cp "$APP/src/config/env.js" backendphase2:/app/src/config/env.js
docker cp "$APP/src/modules/hq/hq-portal.service.js" backendphase2:/app/src/modules/hq/hq-portal.service.js
docker commit backendphase2 hrayntra_aws-backendphase2:latest

# Recreate API only — gci-indexer stays up on hrayntra_aws_app-network.
docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 8
docker exec backendphase2 printenv HQ_GCI_ENABLED
docker ps --filter name=gci-indexer --format '{{.Names}} {{.Status}}'
docker ps --filter name=backendphase2 --format '{{.Names}} {{.Status}}'
