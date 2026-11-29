/**
 * TCD sync — indexer is the catch-up path; write-through keeps create/edit/delete
 * visible on /candidate without waiting for the next poll.
 */
import { env } from '../../../config/env.js';
import { getActiveTenantDbName } from '../../../config/prisma.js';
import { TCD_ORIGIN } from './tcd.types.js';
import { toTcdUpsert } from './tcd.mapper.js';
import { tcdRepository } from './tcd.repository.js';

export const tcdSyncService = {
  async syncCandidate(sourceDoc, origin, extra = {}) {
    const tcdDoc = toTcdUpsert(sourceDoc, origin, extra);
    return tcdRepository.upsertByDedupeKey(tcdDoc);
  },

  async removeCandidate(tenantDbName, dedupeKey) {
    return tcdRepository.deleteByDedupeKey(tenantDbName, dedupeKey);
  },

  async syncFromCandidateWrite(candidate, { remove = false } = {}) {
    if (!env.TCD_ENABLED) {
      console.warn('[tcd] write-through skipped: TCD_ENABLED off');
      return;
    }
    const tenantDbName = String(getActiveTenantDbName?.() || '').trim();
    const sourceId = String(candidate?.id || candidate?._id || '').trim();
    if (!tenantDbName || !sourceId) {
      console.warn('[tcd] write-through skipped: tenant or sourceId missing', {
        tenantDbName,
        sourceId,
      });
      return;
    }
    try {
      if (remove || candidate?.isDeleted) {
        await tcdRepository.deleteByDedupeKey(
          tenantDbName,
          `${TCD_ORIGIN.TENANT}:${tenantDbName}:${sourceId}`,
        );
        return;
      }
      await tcdRepository.upsertByDedupeKey(
        toTcdUpsert(candidate, TCD_ORIGIN.TENANT, { tenantDbName, sourceId }),
      );
      console.info(`[tcd] write-through ok sourceId=${sourceId} tenant=${tenantDbName}`);
    } catch (error) {
      console.warn('[tcd] write-through failed:', error?.message || error);
    }
  },
};
