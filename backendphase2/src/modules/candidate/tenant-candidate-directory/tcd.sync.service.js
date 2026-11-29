/**
 * TCD sync service — Phase 2/3 stub.
 *
 * Phase 2 (backfill) and Phase 3 (tcd-indexer) will call these.
 * Phase 1 does not run them: no worker, no backfill, no API writes.
 */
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
};
