/**
 * TJD write-through — keep headquarters.tenant_job_directory fresh when
 * TJD_ENABLED=1. Index/backfill covers catch-up; this covers create/edit/delete.
 */
import { env } from '../../../config/env.js';
import { getActiveTenantDbName } from '../../../config/prisma.js';
import { buildTjdDocForJobId } from './tjd.build.js';
import { tjdRepository } from './tjd.repository.js';

export const tjdSyncService = {
  async syncFromJobWrite(jobOrId, { remove = false } = {}) {
    if (!env.TJD_ENABLED) return;
    const tenantDbName = String(getActiveTenantDbName?.() || '').trim();
    const sourceId = String(
      typeof jobOrId === 'string' || typeof jobOrId === 'number'
        ? jobOrId
        : jobOrId?.id || jobOrId?._id || '',
    ).trim();
    if (!tenantDbName || !sourceId) {
      console.warn('[tjd] write-through skipped: tenant or sourceId missing', {
        tenantDbName,
        sourceId,
      });
      return;
    }
    try {
      if (remove) {
        await tjdRepository.deleteByDedupeKey(
          tenantDbName,
          `tenant:${tenantDbName}:${sourceId}`,
        );
        console.info(`[tjd] write-through remove sourceId=${sourceId} tenant=${tenantDbName}`);
        return;
      }
      const doc = await buildTjdDocForJobId(sourceId, tenantDbName);
      if (!doc) {
        await tjdRepository.deleteByDedupeKey(
          tenantDbName,
          `tenant:${tenantDbName}:${sourceId}`,
        );
        return;
      }
      if (doc.isDeleted || doc.visibility === 0) {
        await tjdRepository.upsertByDedupeKey(doc);
        return;
      }
      await tjdRepository.upsertByDedupeKey(doc);
      console.info(`[tjd] write-through ok sourceId=${sourceId} tenant=${tenantDbName}`);
    } catch (error) {
      console.warn('[tjd] write-through failed:', error?.message || error);
    }
  },
};
