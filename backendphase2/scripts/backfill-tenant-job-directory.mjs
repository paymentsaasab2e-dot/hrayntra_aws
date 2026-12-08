/**
 * Backfill headquarters.tenant_job_directory for one or more tenants.
 *
 * Usage (inside backendphase2 container):
 *   node scripts/backfill-tenant-job-directory.mjs --tenants=tes01,inf01 --batch-size=50
 *
 * Never flips TJD_ENABLED. Safe to re-run (upsert by dedupeKey).
 */
import { TJD_INDEX_SPECS } from '../src/modules/job/tenant-job-directory/tjd.types.js';
import { tjdRepository } from '../src/modules/job/tenant-job-directory/tjd.repository.js';
import { buildTjdDocForJobId } from '../src/modules/job/tenant-job-directory/tjd.build.js';
import { runWithTenantContext, prisma } from '../src/config/prisma.js';

function argValue(name, fallback = '') {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const tenants = String(argValue('tenants', 'tes01'))
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);
const batchSize = Math.max(1, Math.min(200, Number(argValue('batch-size', '50')) || 50));

console.log('[tjd-backfill] tenants=', tenants.join(','), 'batchSize=', batchSize);
await tjdRepository.ensureIndexes(TJD_INDEX_SPECS);
console.log('[tjd-backfill] indexes ensured');

for (const tenant of tenants) {
  await runWithTenantContext(tenant, async () => {
    const total = await prisma.job.count({});
    console.log(`[tjd-backfill] ${tenant} jobs=${total}`);
    let skip = 0;
    let upserted = 0;
    let failed = 0;
    while (skip < total) {
      const rows = await prisma.job.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
        skip,
        take: batchSize,
      });
      if (!rows.length) break;
      for (const row of rows) {
        try {
          const doc = await buildTjdDocForJobId(row.id, tenant);
          if (!doc) continue;
          await tjdRepository.upsertByDedupeKey(doc);
          upserted += 1;
        } catch (err) {
          failed += 1;
          console.warn(`[tjd-backfill] ${tenant} job ${row.id} failed:`, err?.message || err);
        }
      }
      skip += rows.length;
      console.log(`[tjd-backfill] ${tenant} progress ${Math.min(skip, total)}/${total} upserted=${upserted} failed=${failed}`);
    }
    console.log(`[tjd-backfill] ${tenant} DONE upserted=${upserted} failed=${failed}`);
  });
}

console.log('[tjd-backfill] ALL_DONE');
process.exit(0);
