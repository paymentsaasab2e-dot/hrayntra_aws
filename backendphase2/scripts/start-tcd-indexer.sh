#!/bin/bash
# TCD Phase 3 — start tcd-indexer sidecar on LIVE backendphase2 network.
# Does NOT recreate gci-indexer, backendphase2, or mongodb.
set -euo pipefail

LOGDIR=/home/ubuntu/tcd-indexer-logs
mkdir -p "$LOGDIR"
chmod 700 "$LOGDIR"

echo '===== preflight (must stay: RestartCount 17, GCI up, TCD_ENABLED unset) ====='
docker inspect -f '{{.RestartCount}}' mongodb | awk '{print "mongodb_restarts="$1}'
docker inspect -f '{{.State.Status}} {{.State.StartedAt}}' gci-indexer | awk '{print "gci_indexer="$0}'
docker inspect -f '{{.State.StartedAt}}' backendphase2 | awk '{print "api_started="$1}'
docker exec backendphase2 sh -c 'printenv TCD_ENABLED || echo TCD_ENABLED_unset'
docker exec backendphase2 sh -c 'printenv HQ_GCI_ENABLED || echo HQ_GCI_ENABLED_unset'
docker exec backendphase2 getent hosts mongodb

IMAGE=$(docker inspect -f '{{.Config.Image}}' backendphase2)
NETWORK=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' backendphase2)
echo "image=$IMAGE network=$NETWORK"

docker exec backendphase2 sh -c 'printf "HEADQUARTERS_DATABASE_URL=%s\nCANDIDATE_COMMON_DATABASE_URL=%s\nJOB_PORTAL_DATABASE_URL=%s\nDATABASE_URL=%s\nTCD_ENABLED=0\nTCD_INDEXER_BATCH=800\nTCD_INDEXER_POLL_MS=1000\nTCD_INDEXER_LOG=/var/log/tcd/tcd-indexer.log\n" "$HEADQUARTERS_DATABASE_URL" "$CANDIDATE_COMMON_DATABASE_URL" "$JOB_PORTAL_DATABASE_URL" "$DATABASE_URL"' > /tmp/tcd-indexer.env
chmod 600 /tmp/tcd-indexer.env

# Recreate ONLY tcd-indexer. Never docker rm gci-indexer.
docker rm -f tcd-indexer 2>/dev/null || true
docker create --name tcd-indexer \
  --network "$NETWORK" \
  --restart unless-stopped \
  --env-file /tmp/tcd-indexer.env \
  -v "$LOGDIR":/var/log/tcd \
  --entrypoint node \
  "$IMAGE" \
  /app/scripts/tcd-indexer.mjs

docker cp /tmp/tcd-indexer.mjs tcd-indexer:/app/scripts/tcd-indexer.mjs
docker start tcd-indexer
sleep 4
echo '----- docker ps tcd-indexer -----'
docker ps --filter name=tcd-indexer --format 'table {{.Names}}\t{{.Status}}'
echo -n 'tcd_indexer_started='; docker inspect -f '{{.State.StartedAt}}' tcd-indexer
echo '----- docker ps gci-indexer (must still be Up, same startedAt) -----'
docker ps --filter name=gci-indexer --format 'table {{.Names}}\t{{.Status}}'
echo '----- tcd-indexer start logs -----'
docker logs tcd-indexer --tail 40
echo '----- log file -----'
tail -n 40 "$LOGDIR/tcd-indexer.log" || true
echo '----- dns inside tcd-indexer -----'
docker exec tcd-indexer getent hosts mongodb || true
echo '----- mongodb RestartCount after start -----'
docker inspect -f '{{.RestartCount}}' mongodb | awk '{print "mongodb_restarts="$1}'
echo START_OK
