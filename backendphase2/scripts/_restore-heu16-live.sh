#!/bin/bash
set -euo pipefail
BACKUP=$(ls -td /home/ubuntu/heu16-wave2-live-backup-* | head -1)
echo BACKUP=$BACKUP
ls -la "$BACKUP"
CTN=backendphase2
# map backup flat files back
docker cp "$BACKUP/env.js" ${CTN}:/app/src/config/env.js
docker cp "$BACKUP/billing.service.js" ${CTN}:/app/src/modules/billing/billing.service.js
docker cp "$BACKUP/contact.service.js" ${CTN}:/app/src/modules/contact/contact.service.js
docker cp "$BACKUP/job.service.js" ${CTN}:/app/src/modules/job/job.service.js
docker cp "$BACKUP/candidate-details.service.js" ${CTN}:/app/src/modules/candidate/candidate-details.service.js
docker cp "$BACKUP/report.service.js" ${CTN}:/app/src/modules/report/report.service.js
docker exec -w /app "$CTN" node -e "import('./src/modules/job/job.service.js').then(()=>console.log('RESTORED_OK')).catch(e=>{console.error(e);process.exit(1)})"
echo LIVE_RESTORED
