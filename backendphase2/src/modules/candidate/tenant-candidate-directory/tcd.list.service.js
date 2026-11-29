import { getActiveTenantDbName } from '../../../config/prisma.js';
import { formatPaginationResponse, getPaginationParams } from '../../../utils/pagination.js';
import { decodeTcdCursor, encodeTcdCursor } from './tcd.types.js';
import { tcdDocToCandidateRow } from './tcd.mapper.js';
import { tcdRepository } from './tcd.repository.js';

/**
 * List candidates from TCD only. Active when TCD_ENABLED=1 —
 * while the flag is 0 nothing calls this and legacy getAll serves /candidate.
 * Fail closed if tenant context is missing.
 */
export const tcdListService = {
  async listCandidates(req) {
    const tenantDbName = String(getActiveTenantDbName?.() || '').trim();
    if (!tenantDbName) {
      const err = new Error('TCD requires tenant context');
      err.statusCode = 403;
      throw err;
    }

    const { page, limit } = getPaginationParams(req);
    const extra = {};
    const assignedToId = String(req.query?.assignedToId || '').trim();
    const stage = String(req.query?.stage || req.query?.listFilters?.stage || '').trim();
    const jobId = String(req.query?.jobId || '').trim();
    const search = String(req.query?.search || '').trim().toLowerCase();
    if (assignedToId) extra.assignedToId = assignedToId;
    if (stage) extra.stage = stage;
    if (jobId) extra.jobIds = jobId;
    if (search) extra.searchKeys = search;

    const cursor = decodeTcdCursor(req.query?.cursor);
    const docs = await tcdRepository.list({
      tenantDbName,
      filter: extra,
      cursor,
      limit: limit + 1,
    });
    const hasMore = docs.length > limit;
    const pageDocs = docs.slice(0, limit);
    const total = cursor
      ? page * limit + pageDocs.length + (hasMore ? 1 : 0)
      : await tcdRepository.count({ tenantDbName, filter: extra });

    const data = pageDocs.map(tcdDocToCandidateRow);
    const payload = formatPaginationResponse(data, page, limit, total);
    const last = pageDocs[pageDocs.length - 1];
    payload.pagination.nextCursor = hasMore && last ? encodeTcdCursor(last) : null;
    payload.storage = {
      tcd: {
        engine: 'MongoDB',
        database: 'headquarters',
        collection: 'tenant_candidate_directory',
      },
    };
    return payload;
  },
};
