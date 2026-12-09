#!/bin/bash
set -euo pipefail
CTN=backendphase2-testing
APP=/home/ubuntu/apps/hrayntra_testing/backendphase2
ENVF="$APP/.env"

docker exec "$CTN" sh -c 'echo runtime GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} TJD=${TJD_ENABLED:-u} DASH=${DASHBOARD_CACHE_ENABLED:-u} ORG=${CANDIDATE_ORG_CACHE_ENABLED:-u} PLACE=${PLACEMENTS_SLIM_ENABLED:-u} INT=${INTERVIEWS_SLIM_ENABLED:-u} PIP=${PIPELINE_SLIM_ENABLED:-u}'
docker exec "$CTN" sh -c 'grep -n listAllCandidates -A4 /app/src/modules/hq/hq-portal.service.js | head -8'

python3 - <<'PY'
from pathlib import Path
p = Path('/home/ubuntu/apps/hrayntra_testing/backendphase2/.env')
lines = p.read_text(encoding='utf-8', errors='replace').splitlines()
drop = {
  'CANDIDATE_ORG_CACHE_ENV','CANDIDATE_ORG_CACHE_L1_MAX','CANDIDATE_ORG_CACHE_TTL_SEC',
  'CANDIDATE_ORG_CACHE_STALE_SEC','CANDIDATE_ORG_CACHE_WARM','CANDIDATE_ORG_CACHE_WARM_TOP',
  'CANDIDATE_ORG_CACHE_ENABLED','CANDIDATE_PERF_ENABLED'
}
out = []
for line in lines:
  if '=' in line and not line.lstrip().startswith('#'):
    k = line.split('=', 1)[0].strip()
    if k in drop:
      continue
  out.append(line)
out.append('CANDIDATE_ORG_CACHE_ENABLED=0')
p.write_text('\n'.join(out) + '\n', encoding='utf-8')
print('ORG_CACHE_ENV_CLEANED')
PY

grep -E 'CANDIDATE_ORG_CACHE|HQ_GCI_ENABLED|TCD_ENABLED|DASHBOARD_CACHE' "$ENVF" || true

cd /home/ubuntu/apps/hrayntra_testing
docker compose up -d --force-recreate --no-build --no-deps backendphase2
sleep 10
docker exec "$CTN" sh -c 'echo after GCI=${HQ_GCI_ENABLED:-u} TCD=${TCD_ENABLED:-u} ORG=${CANDIDATE_ORG_CACHE_ENABLED:-u}'

timeout 45s docker exec -w /app "$CTN" node --input-type=module -e '
import { hqPortalService } from "./src/modules/hq/hq-portal.service.js";
const r = await hqPortalService.listAllCandidates({ limit: 10 });
console.log(JSON.stringify({ total: r?.stats?.totalCandidates, hasGci: Boolean(r?.storage?.gci), n: r?.candidates?.length }));
process.exit(r?.storage?.gci && r?.stats?.totalCandidates > 0 ? 0 : 2);
'

echo live_image=$(docker inspect -f "{{.Image}}" backendphase2)
docker exec backendphase2 sh -c 'echo LIVE GCI=${HQ_GCI_ENABLED:-u} ORG=${CANDIDATE_ORG_CACHE_ENABLED:-u}'
echo after_counts=$(docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({gci:db.global_candidate_index.countDocuments(), tcd:db.tenant_candidate_directory.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})')
echo TESTING_VERIFY_PASS
