#!/bin/bash
# TCD Phase 4 testing — TCD_ENABLED=1 on testing only. Never recreate live API.
set -euo pipefail

echo '===== LIVE must stay frozen ====='
echo -n 'live_api_started='; docker inspect -f '{{.State.StartedAt}}' backendphase2
echo -n 'live_mongo_restarts='; docker inspect -f '{{.RestartCount}}' mongodb
echo -n 'gci_status='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'tcd_indexer='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' tcd-indexer
docker exec backendphase2 sh -c 'if [ "${TCD_ENABLED:-}" = "1" ]; then echo LIVE_TCD_ENABLED=1; else echo LIVE_TCD_ENABLED_unset_or_0; fi'
docker exec backendphase2 sh -c 'echo LIVE_HQ_GCI_ENABLED=${HQ_GCI_ENABLED:-unset}'

echo '===== testing git ====='
cd /home/ubuntu/apps/hrayntra_testing
git fetch origin speed-proven-phase2
git merge-base --is-ancestor 31c94634 origin/speed-proven-phase2
git pull --ff-only origin speed-proven-phase2
echo -n 'testing_head='; git log -1 --oneline
git merge-base --is-ancestor 31c94634 HEAD

echo '===== extra_hosts (testing APIs must pin live mongodb) ====='
grep -n extra_hosts docker-compose.yml || true
grep -A2 extra_hosts docker-compose.yml || true

ENVF=backendphase2/.env
if ! grep -q '^TCD_ENABLED=' "$ENVF" 2>/dev/null; then
  echo 'TCD_ENABLED=1' >> "$ENVF"
else
  sed -i 's/^TCD_ENABLED=.*/TCD_ENABLED=1/' "$ENVF"
fi
grep '^TCD_ENABLED=' "$ENVF"
# never write live env
if grep -q '^TCD_ENABLED=1' /home/ubuntu/apps/hrayntra_aws/backendphase2/.env 2>/dev/null; then
  echo 'REFUSING: live .env has TCD_ENABLED=1'
  exit 1
fi
echo 'live_env_TCD_not_1_ok'

echo '===== build testing backendphase2 + frontendphase2 only ====='
docker compose build backendphase2 frontendphase2
docker compose up -d --no-deps --force-recreate backendphase2 frontendphase2
sleep 8

echo '===== after ====='
docker exec backendphase2-testing sh -c 'echo TESTING_TCD_ENABLED=${TCD_ENABLED:-unset}; echo TESTING_HQ_GCI=${HQ_GCI_ENABLED:-unset}'
docker exec backendphase2 sh -c 'if [ "${TCD_ENABLED:-}" = "1" ]; then echo LIVE_TCD_ENABLED=1; else echo LIVE_TCD_ENABLED_unset_or_0; fi'
echo -n 'live_api_started_after='; docker inspect -f '{{.State.StartedAt}}' backendphase2
echo -n 'live_mongo_restarts_after='; docker inspect -f '{{.RestartCount}}' mongodb
echo -n 'gci_after='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer
echo -n 'tcd_indexer_after='; docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' tcd-indexer
docker ps --filter name=backendphase2-testing --format '{{.Names}} {{.Status}}'
docker ps --filter name=frontendphase2-testing --format '{{.Names}} {{.Status}}'
echo APPLY_OK
