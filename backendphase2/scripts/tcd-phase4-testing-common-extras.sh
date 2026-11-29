#!/bin/bash
# TCD Phase 4 testing retry — common extras. Testing API only.
# Never recreate live API. Never flip live TCD_ENABLED. Never touch GCI.
set -euo pipefail

echo '===== LIVE preflight (must stay frozen) ====='
echo -n 'live_api_started='; docker inspect -f '{{.State.StartedAt}}' backendphase2
echo -n 'live_mongo_restarts='; docker inspect -f '{{.RestartCount}}' mongodb
echo -n 'gci_status='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'tcd_indexer='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' tcd-indexer
docker inspect tcd-indexer --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}'
docker exec backendphase2 sh -c 'if [ "${TCD_ENABLED:-}" = "1" ]; then echo LIVE_TCD_ENABLED=1; exit 1; else echo LIVE_TCD_ENABLED_unset_or_0; fi'
docker exec backendphase2 sh -c 'echo LIVE_HQ_GCI_ENABLED=${HQ_GCI_ENABLED:-unset}'
if grep -q '^TCD_ENABLED=1' /home/ubuntu/apps/hrayntra_aws/backendphase2/.env 2>/dev/null; then
  echo 'REFUSING: live .env has TCD_ENABLED=1'
  exit 1
fi
echo live_env_TCD_not_1_ok

echo '===== testing git pull ====='
cd /home/ubuntu/apps/hrayntra_testing
git fetch origin speed-proven-phase2
git pull --ff-only origin speed-proven-phase2
echo -n 'testing_head='; git log -1 --oneline

echo '===== copy LF scripts ====='
python3 - <<'PY'
from pathlib import Path
pairs = [
  ('/home/ubuntu/apps/hrayntra_testing/backendphase2/scripts/tcd-indexer.mjs', '/tmp/tcd-indexer.mjs'),
  ('/home/ubuntu/apps/hrayntra_testing/backendphase2/scripts/tcd-tes01-common-extras-backfill.mjs', '/tmp/tcd-tes01-common-extras-backfill.mjs'),
]
for src, dst in pairs:
    data = Path(src).read_bytes().replace(b'\r\n', b'\n').replace(b'\r', b'\n')
    Path(dst).write_bytes(data)
    print(dst, len(data))
PY

echo '===== restart tcd-indexer in place (keep sidecar labels; no rm) ====='
docker cp /tmp/tcd-indexer.mjs tcd-indexer:/app/scripts/tcd-indexer.mjs
docker restart tcd-indexer
sleep 5
echo -n 'tcd_indexer_after='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' tcd-indexer
docker inspect tcd-indexer --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}'
echo -n 'gci_after_indexer='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'live_api_after_indexer='; docker inspect -f '{{.State.StartedAt}}' backendphase2
echo -n 'mongo_after_indexer='; docker inspect -f '{{.RestartCount}}' mongodb
docker logs tcd-indexer --tail 8 || true

echo '===== tes01 TCD common-extras backfill (TCD collection only, live mongo DNS) ====='
docker cp /tmp/tcd-tes01-common-extras-backfill.mjs backendphase2:/tmp/tcd-tes01-common-extras-backfill.mjs
docker exec -w /tmp backendphase2 node /tmp/tcd-tes01-common-extras-backfill.mjs

echo '===== extra_hosts ====='
grep -A2 extra_hosts /home/ubuntu/apps/hrayntra_testing/docker-compose.yml || true

ENVF=/home/ubuntu/apps/hrayntra_testing/backendphase2/.env
if ! grep -q '^TCD_ENABLED=' "$ENVF" 2>/dev/null; then
  echo 'TCD_ENABLED=1' >> "$ENVF"
else
  sed -i 's/^TCD_ENABLED=.*/TCD_ENABLED=1/' "$ENVF"
fi
grep '^TCD_ENABLED=' "$ENVF"
if grep -q '^TCD_ENABLED=1' /home/ubuntu/apps/hrayntra_aws/backendphase2/.env 2>/dev/null; then
  echo 'REFUSING: live .env has TCD_ENABLED=1'
  exit 1
fi

echo '===== rebuild testing backendphase2 only ====='
cd /home/ubuntu/apps/hrayntra_testing
docker compose build backendphase2
docker compose up -d --no-deps --force-recreate backendphase2
sleep 10
docker exec backendphase2-testing sh -c 'echo TESTING_TCD_ENABLED=${TCD_ENABLED:-unset}; echo TESTING_HQ_GCI=${HQ_GCI_ENABLED:-unset}'
docker exec backendphase2 sh -c 'if [ "${TCD_ENABLED:-}" = "1" ]; then echo LIVE_TCD_ENABLED=1; exit 1; else echo LIVE_TCD_ENABLED_unset_or_0; fi'
echo -n 'live_api_started_after='; docker inspect -f '{{.State.StartedAt}}' backendphase2
echo -n 'live_mongo_restarts_after='; docker inspect -f '{{.RestartCount}}' mongodb
echo -n 'gci_after='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'tcd_indexer_after='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' tcd-indexer
docker ps --filter name=backendphase2-testing --format '{{.Names}} {{.Status}}'
echo APPLY_OK
