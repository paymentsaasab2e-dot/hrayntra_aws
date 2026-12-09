#!/bin/bash
set -euo pipefail
echo "===== TESTING_SPEED_ALIGN ====="
TEST=/home/ubuntu/apps/hrayntra_testing
APP="$TEST/backendphase2"
CTN=backendphase2-testing
TS=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP=/home/ubuntu/testing-speed-align-backup-$TS
mkdir -p "$BACKUP" /tmp/test-align

cd "$TEST"
git fetch origin speed-proven-phase2 main
git checkout speed-proven-phase2
git pull --ff-only origin speed-proven-phase2
echo head=$(git rev-parse --short HEAD)

# Backup current testing image + env + hq-portal
docker cp ${CTN}:/app/src/modules/hq/hq-portal.service.js "$BACKUP/" || true
cp -a "$APP/.env" "$BACKUP/dotenv"
docker tag hrayntra_testing-backendphase2:latest "hrayntra_testing-backendphase2:pre-align-$TS" || true
echo backup=$BACKUP

# Inject Phase 5 hq-portal + docs from checkout
cp -f "$APP/src/modules/hq/hq-portal.service.js" /tmp/test-align/
python3 - <<'PY'
from pathlib import Path
text = Path('/tmp/test-align/hq-portal.service.js').read_text(encoding='utf-8')
start = text.find('async listAllCandidates')
end = text.find('async getPortalOverview', start)
block = text[start:end]
assert 'gciListService.listCandidates' in block, 'missing GCI-only list'
assert 'getJobPortalPrismaClient' not in block, 'legacy merge still present'
print('PHASE5_SOURCE_OK')
print(block[:250])
PY

docker cp /tmp/test-align/hq-portal.service.js ${CTN}:/app/src/modules/hq/hq-portal.service.js
docker cp "$APP/docs/global-candidate-index-ROLLBACK.md" ${CTN}:/app/docs/global-candidate-index-ROLLBACK.md 2>/dev/null || true
docker cp "$APP/docs/GCI_PROCESS.md" ${CTN}:/app/docs/GCI_PROCESS.md 2>/dev/null || true

docker exec -w /app "$CTN" node -e "import('./src/modules/hq/hq-portal.service.js').then(m=>console.log('OK', typeof m.hqPortalService.listAllCandidates)).catch(e=>{console.error(e);process.exit(1)})"
docker commit "$CTN" hrayntra_testing-backendphase2:latest
NEW=$(docker images --no-trunc --format '{{.ID}}' hrayntra_testing-backendphase2:latest | head -1)
echo new_image=$NEW

# Update .env: enable GCI (required after Phase 5), disable 60s org cache
ENVF="$APP/.env"
# Deduplicate then set
python3 - <<'PY'
from pathlib import Path
p = Path('/home/ubuntu/apps/hrayntra_testing/backendphase2/.env')
lines = p.read_text(encoding='utf-8', errors='replace').splitlines()
keys = {
  'HQ_GCI_ENABLED': '1',
  'TCD_ENABLED': '1',
  'TJD_ENABLED': '1',
  'DASHBOARD_CACHE_ENABLED': '1',
  'CLIENTS_SLIM_ENABLED': '1',
  'LEADS_SLIM_ENABLED': '1',
  'PLACEMENTS_SLIM_ENABLED': '1',
  'INTERVIEWS_SLIM_ENABLED': '1',
  'PIPELINE_SLIM_ENABLED': '1',
  'CANDIDATE_ORG_CACHE_ENABLED': '0',
}
# Remove CANDIDATE_ORG_CACHE_TTL_SEC and duplicate flag lines; set keys once
out = []
seen = set()
drop_prefixes = set(keys) | {'CANDIDATE_ORG_CACHE_TTL_SEC'}
for line in lines:
  if not line.strip() or line.lstrip().startswith('#'):
    out.append(line)
    continue
  if '=' not in line:
    out.append(line)
    continue
  k = line.split('=', 1)[0].strip()
  if k in drop_prefixes:
    continue
  out.append(line)
# append desired keys
out.append('')
out.append(f'# speed stack aligned {__import__("datetime").datetime.utcnow().isoformat()}Z')
for k, v in keys.items():
  out.append(f'{k}={v}')
# keep AUTH_LOCAL_CACHE_TTL_SEC if was present
p.write_text('\n'.join(out) + '\n', encoding='utf-8')
print('ENV_UPDATED')
PY

grep -E '^(HQ_GCI_ENABLED|TCD_ENABLED|TJD_ENABLED|DASHBOARD_CACHE_ENABLED|CLIENTS_SLIM_ENABLED|LEADS_SLIM_ENABLED|PLACEMENTS_SLIM_ENABLED|INTERVIEWS_SLIM_ENABLED|PIPELINE_SLIM_ENABLED|CANDIDATE_ORG_CACHE)=' "$ENVF" || true
grep CANDIDATE_ORG_CACHE "$ENVF" || echo 'ORG_CACHE_LINES_GONE_OR_ZERO'

cd "$TEST"
docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 12
docker exec "$CTN" sh -c 'echo runtime GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} TJD=${TJD_ENABLED:-u} DASH=${DASHBOARD_CACHE_ENABLED:-u} CLIENTS=${CLIENTS_SLIM_ENABLED:-u} LEADS=${LEADS_SLIM_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u} INT=${INTERVIEWS_SLIM_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u} ORG=${CANDIDATE_ORG_CACHE_ENABLED:-u}'
docker exec "$CTN" sh -c 'grep -n "listAllCandidates" -A5 /app/src/modules/hq/hq-portal.service.js | head -12'

# Verify HQ candidates via GCI on testing
set +e
docker exec -w /app "$CTN" node --input-type=module -e '
import { hqPortalService } from "./src/modules/hq/hq-portal.service.js";
const t0 = Date.now();
const r = await hqPortalService.listAllCandidates({ limit: 25 });
console.log(JSON.stringify({
  ms: Date.now()-t0,
  n: r?.candidates?.length,
  total: r?.stats?.totalCandidates,
  hasGci: Boolean(r?.storage?.gci),
}));
if (!r?.storage?.gci) process.exit(2);
if (!(r?.stats?.totalCandidates > 0)) process.exit(3);
' > /tmp/test-gci-verify.out 2>&1
RC=$?
set -e
cat /tmp/test-gci-verify.out

# Spot TCD path still on
docker exec -w /app "$CTN" node --input-type=module -e '
import { env } from "./src/config/env.js";
console.log(JSON.stringify({
  TCD: env.TCD_ENABLED, TJD: env.TJD_ENABLED, DASH: env.DASHBOARD_CACHE_ENABLED,
  GCI: env.HQ_GCI_ENABLED, CLIENTS: env.CLIENTS_SLIM_ENABLED, LEADS: env.LEADS_SLIM_ENABLED,
  PLACE: env.PLACEMENTS_SLIM_ENABLED, INT: env.INTERVIEWS_SLIM_ENABLED, PIP: env.PIPELINE_SLIM_ENABLED,
}));
'

AFTER=$(docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({gci:db.global_candidate_index.countDocuments(), tcd:db.tenant_candidate_directory.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})')
echo after=$AFTER

# Confirm live untouched
echo live_image=$(docker inspect -f '{{.Image}}' backendphase2)
docker exec backendphase2 sh -c 'echo LIVE_FLAGS GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} ORG=${CANDIDATE_ORG_CACHE_ENABLED:-u}'

if [ "$RC" -ne 0 ]; then
  echo FAIL_REVERT_TESTING
  docker tag "hrayntra_testing-backendphase2:pre-align-$TS" hrayntra_testing-backendphase2:latest || true
  cp -a "$BACKUP/dotenv" "$APP/.env"
  docker compose up -d --force-recreate --no-build --no-deps backendphase2
  exit 2
fi
echo TESTING_ALIGN_PASS image=$NEW backup=$BACKUP
