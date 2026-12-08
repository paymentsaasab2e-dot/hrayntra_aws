#!/bin/bash
# TCD Phase 0 dump via sidecar mongo:6 on host network.
# Does NOT docker exec mongodump inside live mongodb (that restarted the
# live container at 16:19 UTC). Read-only to 127.0.0.1:27017.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/home/ubuntu/backups}"
TS="$(date -u +%Y%m%d-%H%M)"
DUMP_DIR="/tmp/hryantra-dump-${TS}"
ARCHIVE="${BACKUP_DIR}/hryantra-app-${TS}.tar.gz"
COUNTS="${ARCHIVE}.counts.txt"
LOG="${ARCHIVE}.dump.log"

mkdir -p "${BACKUP_DIR}"
{
  echo "# TCD Phase 0 live baseline ${TS}Z sidecar-dump"
  docker exec mongodb mongosh --quiet admin --eval '
    print("GCI " + db.getSiblingDB("headquarters").global_candidate_index.countDocuments());
    print("GCI_WM " + db.getSiblingDB("headquarters").global_candidate_index_watermarks.countDocuments());
    print("COMMONS " + db.getSiblingDB("candidatecommon").candidate_commons.countDocuments());
    print("PORTAL " + db.getSiblingDB("jobportal_phase2").candidates.countDocuments());
    print("INF01 " + db.getSiblingDB("inf01").candidates.countDocuments());
  '
} | tee "${COUNTS}"

mapfile -t APP_DBS < <(docker exec mongodb mongosh --quiet admin --eval '
  const skip = new Set(["admin","config","local"]);
  print(db.adminCommand({ listDatabases: 1 }).databases.map(d => d.name).filter(n => !skip.has(n)).join("\n"));
')

if [[ ${#APP_DBS[@]} -lt 4 ]]; then
  echo "ERROR: expected >=4 app DBs, got ${#APP_DBS[@]}"
  exit 1
fi

rm -rf "${DUMP_DIR}"
mkdir -p "${DUMP_DIR}"
chmod 777 "${DUMP_DIR}"

echo "==> sidecar mongodump ${#APP_DBS[@]} DBs -> ${DUMP_DIR}" | tee "${LOG}"
for db in "${APP_DBS[@]}"; do
  echo "  --db=${db}" | tee -a "${LOG}"
  docker run --rm --network host \
    -v "${DUMP_DIR}:/dump" \
    mongo:6 \
    mongodump --host 127.0.0.1 --port 27017 --db="${db}" --out=/dump >>"${LOG}" 2>&1
done

tar -czf "${ARCHIVE}" -C /tmp "$(basename "${DUMP_DIR}")"
rm -rf "${DUMP_DIR}"

ls -lh "${ARCHIVE}" | tee -a "${LOG}"
sha256sum "${ARCHIVE}" | tee "${ARCHIVE}.sha256"
echo "ARCHIVE=${ARCHIVE}"
echo "DUMP_OK"
