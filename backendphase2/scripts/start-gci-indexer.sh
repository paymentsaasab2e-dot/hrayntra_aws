#!/bin/bash
set -euo pipefail

LOGDIR=/home/ubuntu/gci-indexer-logs
mkdir -p "$LOGDIR"
chmod 700 "$LOGDIR"

IMAGE=$(docker inspect -f '{{.Config.Image}}' backendphase2)
NETWORK=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' backendphase2)
echo "image=$IMAGE network=$NETWORK"

docker exec backendphase2 getent hosts mongodb
docker exec backendphase2 sh -c 'printenv HQ_GCI_ENABLED || echo HQ_GCI_ENABLED_unset'

docker exec backendphase2 sh -c 'printf "HEADQUARTERS_DATABASE_URL=%s\nJOB_PORTAL_DATABASE_URL=%s\nCANDIDATE_COMMON_DATABASE_URL=%s\nDATABASE_URL=%s\nHQ_GCI_ENABLED=0\nGCI_INDEXER_BATCH=500\nGCI_INDEXER_POLL_MS=2000\nGCI_INDEXER_LOG=/var/log/gci/gci-indexer.log\n" "$HEADQUARTERS_DATABASE_URL" "$JOB_PORTAL_DATABASE_URL" "$CANDIDATE_COMMON_DATABASE_URL" "$DATABASE_URL"' > /tmp/gci-indexer.env
chmod 600 /tmp/gci-indexer.env

docker rm -f gci-indexer 2>/dev/null || true
docker create --name gci-indexer \
  --network "$NETWORK" \
  --restart unless-stopped \
  --env-file /tmp/gci-indexer.env \
  -v "$LOGDIR":/var/log/gci \
  --entrypoint node \
  "$IMAGE" \
  /app/scripts/gci-indexer.mjs

docker cp /tmp/gci-indexer.mjs gci-indexer:/app/scripts/gci-indexer.mjs
docker start gci-indexer
sleep 3
echo '----- docker ps -----'
docker ps --filter name=gci-indexer --format 'table {{.Names}}\t{{.Status}}\t{{.RestartCount}}'
echo '----- start logs -----'
docker logs gci-indexer --tail 30
echo '----- log file -----'
tail -n 30 "$LOGDIR/gci-indexer.log" || true
echo '----- watermarks -----'
docker exec mongodb mongosh headquarters --quiet --eval 'printjson(db.global_candidate_index_watermarks.find().toArray())'
echo '----- flag -----'
docker exec backendphase2 sh -c 'printenv HQ_GCI_ENABLED || echo HQ_GCI_ENABLED_unset'
docker exec backendphase2-testing sh -c 'printenv HQ_GCI_ENABLED || echo testing_unset'
