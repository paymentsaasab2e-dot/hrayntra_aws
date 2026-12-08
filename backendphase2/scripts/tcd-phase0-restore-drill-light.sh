#!/bin/bash
# TCD Phase 0 light restore: headquarters + candidatecommon + jobportal_phase2 + inf01
# onto mongo-gci-drill:27019 only. Never live 27017 / 27018.
set -euo pipefail
ARCHIVE="${1:-/home/ubuntu/backups/hryantra-app-20261129-1624.tar.gz}"
COUNTS_FILE="${ARCHIVE}.counts.txt"
CONTAINER=mongo-gci-drill
PORT=27019
OUT=/tmp/tcd-phase0-restore-drill-light.out

if [[ "${PORT}" == "27017" || "${PORT}" == "27018" ]]; then
  echo REFUSE_PORT; exit 1
fi

LIVE_GCI=$(docker exec mongodb mongosh --quiet headquarters --eval 'print(db.global_candidate_index.countDocuments())')
LIVE_FLAG=$(docker exec backendphase2 printenv HQ_GCI_ENABLED)
LIVE_WORKER=$(docker inspect gci-indexer --format '{{.State.Status}}')
echo "LIVE_GCI=${LIVE_GCI} HQ_GCI_ENABLED=${LIVE_FLAG} gci-indexer=${LIVE_WORKER}"
if [[ "${LIVE_FLAG}" != "1" || "${LIVE_WORKER}" != "running" ]]; then
  echo 'REFUSE: GCI soak not clean'; exit 1
fi

echo '==> recreate drill with 2g cap, WT cache 0.5g'
docker rm -f "${CONTAINER}" 2>/dev/null || true
docker run -d --name "${CONTAINER}" -p "${PORT}:27017" \
  --memory=2g --memory-swap=2g \
  mongo:6 --wiredTigerCacheSizeGB 0.5
ready=0
for _ in $(seq 1 60); do
  if docker exec "${CONTAINER}" mongosh --quiet --eval 'db.runCommand({ ping: 1 })' >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 2
done
[[ "${ready}" -eq 1 ]] || { echo 'drill not ready'; exit 1; }

WORKDIR=/tmp/tcd-drill-light
rm -rf "${WORKDIR}"
mkdir -p "${WORKDIR}"
echo '==> extract 4 DBs from archive'
tar -xzf "${ARCHIVE}" -C "${WORKDIR}"
DUMP_ROOT="$(find "${WORKDIR}" -mindepth 1 -maxdepth 1 -type d | head -1)"
for db in headquarters candidatecommon jobportal_phase2 inf01; do
  [[ -d "${DUMP_ROOT}/${db}" ]] || { echo "missing ${db}"; exit 1; }
done

docker exec "${CONTAINER}" mkdir -p /restore
for db in headquarters candidatecommon jobportal_phase2 inf01; do
  echo "  cp ${db}"
  docker cp "${DUMP_ROOT}/${db}" "${CONTAINER}:/restore/"
done

echo '==> mongorestore --drop --numParallelCollections=1 into drill'
docker exec "${CONTAINER}" mongorestore --drop --numParallelCollections=1 /restore

DRILL_GCI=$(docker exec "${CONTAINER}" mongosh headquarters --quiet --eval 'print(db.global_candidate_index.countDocuments())')
DRILL_COMMONS=$(docker exec "${CONTAINER}" mongosh candidatecommon --quiet --eval 'print(db.candidate_commons.countDocuments())')
DRILL_PORTAL=$(docker exec "${CONTAINER}" mongosh jobportal_phase2 --quiet --eval 'print(db.candidates.countDocuments())')
DRILL_INF01=$(docker exec "${CONTAINER}" mongosh inf01 --quiet --eval 'print(db.candidates.countDocuments())')

EXP_GCI=$(awk '/^GCI /{print $2}' "${COUNTS_FILE}")
EXP_COMMONS=$(awk '/^COMMONS /{print $2}' "${COUNTS_FILE}")
EXP_PORTAL=$(awk '/^PORTAL /{print $2}' "${COUNTS_FILE}")
EXP_INF01=$(awk '/^INF01 /{print $2}' "${COUNTS_FILE}")

echo "BASELINE GCI=${EXP_GCI} COMMONS=${EXP_COMMONS} PORTAL=${EXP_PORTAL} INF01=${EXP_INF01}"
echo "DRILL    GCI=${DRILL_GCI} COMMONS=${DRILL_COMMONS} PORTAL=${DRILL_PORTAL} INF01=${DRILL_INF01}"

AFTER_GCI=$(docker exec mongodb mongosh --quiet headquarters --eval 'print(db.global_candidate_index.countDocuments())')
AFTER_FLAG=$(docker exec backendphase2 printenv HQ_GCI_ENABLED)
AFTER_WORKER=$(docker inspect gci-indexer --format '{{.State.Status}}')
AFTER_API=$(docker inspect backendphase2 --format '{{.State.StartedAt}}')
echo "AFTER LIVE_GCI=${AFTER_GCI} HQ_GCI_ENABLED=${AFTER_FLAG} gci-indexer=${AFTER_WORKER} api_started=${AFTER_API}"

FAIL=0
if [[ "${DRILL_GCI}" != "${EXP_GCI}" || "${DRILL_COMMONS}" != "${EXP_COMMONS}" || "${DRILL_PORTAL}" != "${EXP_PORTAL}" || "${DRILL_INF01}" != "${EXP_INF01}" ]]; then
  echo 'FAIL drill counts'
  FAIL=1
fi
if [[ "${AFTER_FLAG}" != "1" || "${AFTER_WORKER}" != "running" ]]; then
  echo 'FAIL soak'
  FAIL=1
fi
python3 - <<PY
gci=int("${AFTER_GCI}" or 0)
if gci < 3900:
    raise SystemExit('FAIL live GCI too low')
print('LIVE_GCI_OK', gci)
PY

rm -rf "${WORKDIR}"
if [[ "${FAIL}" -ne 0 ]]; then
  echo 'VERDICT: FAIL'
  exit 1
fi
echo 'VERDICT: PASS'
