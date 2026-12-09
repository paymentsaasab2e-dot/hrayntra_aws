#!/bin/bash
set -euo pipefail
echo "===== HEU16_LIVE_SURGICAL ====="
SRC=/home/ubuntu/apps/hrayntra_testing/backendphase2
LIVE=/home/ubuntu/apps/hrayntra_aws
APP="$LIVE/backendphase2"
CTN=backendphase2
BACKUP=$(ls -td /home/ubuntu/heu16-wave2-live-backup-* | head -1)
TS=$(date -u +%Y%m%dT%H%M%SZ)
echo backup_base=$BACKUP

# Restore host job.service from pre-inject backup (testing copy pulls missing modules)
cp -f "$BACKUP/job.service.js" "$APP/src/modules/job/job.service.js"
docker cp "$BACKUP/job.service.js" ${CTN}:/app/src/modules/job/job.service.js

# Safe full copies (no new sibling modules)
cp -f "$SRC/src/config/env.js" "$APP/src/config/env.js"
cp -f "$SRC/src/modules/billing/billing.service.js" "$APP/src/modules/billing/billing.service.js"
cp -f "$SRC/src/modules/contact/contact.service.js" "$APP/src/modules/contact/contact.service.js"
cp -f "$SRC/src/modules/report/report.service.js" "$APP/src/modules/report/report.service.js"
cp -f "$SRC/src/modules/candidate/candidate-details.service.js" "$APP/src/modules/candidate/candidate-details.service.js"
cp -f "$SRC/scripts/heu16-wave2-prove.mjs" "$APP/scripts/"
cp -f "$SRC/scripts/heu16-wave2-l1-rollback.sh" "$APP/scripts/"
chmod +x "$APP/scripts/heu16-wave2-l1-rollback.sh"

docker cp "$APP/src/config/env.js" ${CTN}:/app/src/config/env.js
docker cp "$APP/src/modules/billing/billing.service.js" ${CTN}:/app/src/modules/billing/billing.service.js
docker cp "$APP/src/modules/contact/contact.service.js" ${CTN}:/app/src/modules/contact/contact.service.js
docker cp "$APP/src/modules/report/report.service.js" ${CTN}:/app/src/modules/report/report.service.js
docker cp "$APP/src/modules/candidate/candidate-details.service.js" ${CTN}:/app/src/modules/candidate/candidate-details.service.js
docker cp "$APP/scripts/heu16-wave2-prove.mjs" ${CTN}:/app/scripts/heu16-wave2-prove.mjs

# Surgical lean patch on live job.service (host+container)
python3 /tmp/_patch-live-job-lean.py

docker cp "$APP/src/modules/job/job.service.js" ${CTN}:/app/src/modules/job/job.service.js

docker exec -w /app "$CTN" node -e "
import('./src/config/env.js').then(m=>console.log('env',{
  B:m.env.BILLING_SLIM_ENABLED,
  C:m.env.CONTACTS_SLIM_ENABLED,
  J:m.env.JOB_DRAWER_LEAN_ENABLED,
  K:m.env.CANDIDATE_DRAWER_LEAN_ENABLED,
  R:m.env.REPORTS_SLIM_ENABLED
}))
.then(()=>import('./src/modules/billing/billing.service.js'))
.then(()=>import('./src/modules/contact/contact.service.js'))
.then(()=>import('./src/modules/report/report.service.js'))
.then(()=>import('./src/modules/candidate/candidate-details.service.js'))
.then(()=>import('./src/modules/job/job.service.js'))
.then(()=>console.log('HEU16_IMPORT_OK'))
.catch(e=>{console.error(e);process.exit(1)})
"

docker commit "$CTN" hrayntra_aws-backendphase2:latest
docker tag hrayntra_aws-backendphase2:latest "hrayntra_aws-backendphase2:heu16-$TS"

ENVF="$APP/.env"
for key in BILLING_SLIM_ENABLED CONTACTS_SLIM_ENABLED JOB_DRAWER_LEAN_ENABLED CANDIDATE_DRAWER_LEAN_ENABLED REPORTS_SLIM_ENABLED; do
  if grep -q "^${key}=" "$ENVF"; then sed -i "s/^${key}=.*/${key}=1/" "$ENVF"; else printf '\n%s=1\n' "$key" >> "$ENVF"; fi
done

cd "$LIVE"
docker stop backendphase2 || true
docker rm backendphase2 || true
for id in $(docker ps -aq --filter name=backendphase2); do
  name=$(docker inspect -f '{{.Name}}' "$id" | sed 's#^/##')
  if [ "$name" != "backendphase2-testing" ] && [ "$name" != "backendphase2" ] && [[ "$name" == *backendphase2* ]]; then
    docker rm -f "$id" || true
  fi
done
docker compose up -d --no-build --no-deps backendphase2
sleep 14

docker exec backendphase2 sh -c 'echo runtime BILL=$BILLING_SLIM_ENABLED CONT=$CONTACTS_SLIM_ENABLED JOBL=$JOB_DRAWER_LEAN_ENABLED CANDL=$CANDIDATE_DRAWER_LEAN_ENABLED REP=$REPORTS_SLIM_ENABLED TCD=$TCD_ENABLED TJD=$TJD_ENABLED DRAWER=$JOB_DRAWER_CANDIDATES_FAST_ENABLED GCI=$HQ_GCI_ENABLED'
timeout 180s docker exec -w /app backendphase2 node /app/scripts/heu16-wave2-prove.mjs inf01
AFTER=$(docker exec mongodb mongosh --quiet --eval 'db=db.getSiblingDB("headquarters"); printjson({tcd:db.tenant_candidate_directory.countDocuments(), gci:db.global_candidate_index.countDocuments(), tjd:db.tenant_job_directory.countDocuments()})')
echo after=$AFTER
echo LIVE_PASS
