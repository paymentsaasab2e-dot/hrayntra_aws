/**
 * GCI sync service — Phase 2/3 stub.
 *
 * Phase 2 (backfill script) and Phase 3 (gci-indexer worker) will call
 * `syncCandidate` / `removeCandidate` to keep `global_candidate_index`
 * current. Nothing runs them yet: no worker, no backfill, no writes from
 * API request paths.
 */
import { toGciUpsert } from './gci.mapper.js';
import { gciRepository } from './gci.repository.js';

export const gciSyncService = {
  /**
   * Upsert one source-of-record candidate row into the GCI.
   * @param {object} sourceDoc raw portal/common/tenant candidate row
   * @param {'portal'|'common'|'tenant'} origin
   * @param {object} extra e.g. { tenantDbName, kycVerified, isInterviewer }
   */
  async syncCandidate(sourceDoc, origin, extra = {}) {
    const gciDoc = toGciUpsert(sourceDoc, origin, extra);
    return gciRepository.upsertByDedupeKey(gciDoc);
  },

  /** Remove a candidate from the GCI by its dedupeKey. */
  async removeCandidate(dedupeKey) {
    return gciRepository.deleteByDedupeKey(dedupeKey);
  },
};
