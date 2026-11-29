import { getActiveTenantDbName } from '../../../config/prisma.js';
import { formatPaginationResponse, getPaginationParams } from '../../../utils/pagination.js';
import { decodeTcdCursor, encodeTcdCursor } from './tcd.types.js';
import { tcdDocToCandidateRow } from './tcd.mapper.js';
import { tcdRepository } from './tcd.repository.js';
import { requesterVisibilityKeys } from './tcd.visibility.js';
import { tcdSearchMongoFilter } from './tcd.search.js';

/**
 * List candidates from TCD only. Active when TCD_ENABLED=1 —
 * while the flag is 0 nothing calls this and legacy getAll serves /candidate.
 * Fail closed if tenant context is missing.
 */
export const tcdListService = {
  async listCandidates(req) {
    const t0 = Date.now();
    const tenantDbName = String(getActiveTenantDbName?.() || '').trim();
    if (!tenantDbName) {
      const err = new Error('TCD requires tenant context');
      err.statusCode = 403;
      throw err;
    }

    const { page, limit } = getPaginationParams(req);
    const extra = {};
    const mine =
      req.query?.mine === 'true' || req.query?.mine === '1' || req.query?.mine === true;
    const assignedToId = String(req.query?.assignedToId || '').trim();
    const stage = String(req.query?.stage || req.query?.listFilters?.stage || '').trim();
    const jobId = String(req.query?.jobId || '').trim();
    const search = String(req.query?.search || '').trim().toLowerCase();
    const visKeys = await requesterVisibilityKeys(req, { mine });
    if (!visKeys.length) {
      extra._id = { $in: [] };
    } else {
      extra.visibilityKeys = { $in: visKeys };
    }
    const includeCommonPool =
      req.query?.includeCommonPool === 'true' ||
      req.query?.includeCommonPool === '1' ||
      req.query?.includeCommonPool === true;
    if (!includeCommonPool) extra.origin = 'tenant';
    if (assignedToId) extra.assignedToId = assignedToId;
    if (stage) extra.stage = stage;
    if (jobId) extra.jobIds = jobId;
    const searchFilter = search ? tcdSearchMongoFilter(search) : null;
    if (searchFilter) {
      extra.$and = [...(extra.$and || []), searchFilter];
    }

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
    const totalMs = Date.now() - t0;
    console.info(
      `[candidates.list] tcd=1 mine=${mine ? 1 : 0} common=${includeCommonPool ? 1 : 0} page=${page} limit=${limit} fetched=${data.length} total=${total} tenant=${tenantDbName} totalMs=${totalMs}`,
    );
    return payload;
  },
};
