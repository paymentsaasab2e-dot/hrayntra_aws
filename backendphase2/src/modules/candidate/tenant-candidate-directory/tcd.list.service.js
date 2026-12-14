import { getActiveTenantDbName } from '../../../config/prisma.js';
import { formatPaginationResponse, getPaginationParams } from '../../../utils/pagination.js';
import { decodeTcdCursor, encodeTcdCursor } from './tcd.types.js';
import { tcdDocToCandidateRow } from './tcd.mapper.js';
import { tcdRepository } from './tcd.repository.js';
import { requesterMineScope, requesterVisibilityKeys } from './tcd.visibility.js';
import { tcdSearchMongoFilter } from './tcd.search.js';

function str(value) {
  return String(value || '').trim();
}

function escapeRegex(value) {
  return str(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tcdPersonKey(doc) {
  return str(doc?.personId || doc?.sourceId);
}

/** Prefer origin=tenant when the same person appears as a common-pool extra. */
function dedupeTcdDocsPreferTenant(docs) {
  const order = [];
  const seen = new Map();
  for (const doc of docs) {
    const key = tcdPersonKey(doc);
    if (!key) {
      order.push(doc);
      continue;
    }
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, doc);
      order.push(doc);
      continue;
    }
    if (str(prev.origin) !== 'tenant' && str(doc.origin) === 'tenant') {
      const idx = order.indexOf(prev);
      if (idx >= 0) order[idx] = doc;
      seen.set(key, doc);
    }
  }
  return order;
}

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

    const { page, limit, skip } = getPaginationParams(req);
    const extra = {};
    const requestedIds = [
      ...new Set(
        String(req.query?.ids || '')
          .split(',')
          .map((value) => value.trim())
          .filter((value) => /^[a-fA-F0-9]{24}$/.test(value)),
      ),
    ].slice(0, 500);
    const mine =
      req.query?.mine === 'true' || req.query?.mine === '1' || req.query?.mine === true;
    const assignedToId = String(req.query?.assignedToId || '').trim();
    const stage = String(req.query?.stage || req.query?.listFilters?.stage || '').trim();
    const jobId = String(req.query?.jobId || '').trim();
    const search = String(req.query?.search || '').trim().toLowerCase();
    let jobLoadMs = 0;
    let jobIdCount = 0;
    if (requestedIds.length) {
      // Smart Search exact-ID lookup: skip mine/visibility scoping so every matched row returns.
      extra.sourceId = { $in: requestedIds };
    } else if (mine) {
      const scope = await requesterMineScope(req);
      jobLoadMs = scope.jobLoadMs;
      jobIdCount = scope.jobIds.length;
      Object.assign(extra, scope.filter);
      // Mine stays tenant-only (no common-pool extras).
      extra.origin = 'tenant';
    } else {
      const visKeys = await requesterVisibilityKeys(req, { mine: false });
      if (!visKeys.length) {
        extra._id = { $in: [] };
      } else {
        extra.visibilityKeys = { $in: visKeys };
      }
    }

    // All matches live getAll common=1 (tenant crm + Phase 1 extras). Mine stays tenant-only.
    const includeCommonPool = !mine;
    if (assignedToId) extra.assignedToId = assignedToId;
    if (stage) extra.stage = { $regex: `^${escapeRegex(stage)}$`, $options: 'i' };
    if (jobId) extra.jobIds = jobId;
    const searchFilter = search ? tcdSearchMongoFilter(search) : null;
    if (searchFilter) {
      extra.$and = [...(extra.$and || []), searchFilter];
    }

    const cursor = decodeTcdCursor(req.query?.cursor);
    // Numbered pages send ?page=&limit= without a cursor. Previously skip was ignored, so
    // every page returned the first window (UI chrome moved, rows stayed identical).
    const useOffset = !cursor && skip > 0;
    const fetchLimit = includeCommonPool ? Math.min(200, (limit + 1) * 2) : limit + 1;

    const tQuery = Date.now();
    const listPromise = tcdRepository.list({
      tenantDbName,
      filter: extra,
      cursor,
      skip: useOffset ? skip : 0,
      limit: fetchLimit,
    });
    const countPromise = cursor
      ? Promise.resolve(null)
      : includeCommonPool
        ? tcdRepository.countDistinctPeople({ tenantDbName, filter: extra })
        : tcdRepository.count({ tenantDbName, filter: extra });

    const [docs, counted] = await Promise.all([listPromise, countPromise]);
    const queryMs = Date.now() - tQuery;

    const uniqueDocs = includeCommonPool ? dedupeTcdDocsPreferTenant(docs) : docs;
    const hasMore = uniqueDocs.length > limit;
    const pageDocs = uniqueDocs.slice(0, limit);
    const total = cursor
      ? page * limit + pageDocs.length + (hasMore ? 1 : 0)
      : counted;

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
      `[candidates.list] tcd=1 mine=${mine ? 1 : 0} common=${includeCommonPool ? 1 : 0} page=${page} limit=${limit} fetched=${data.length} total=${total} tenant=${tenantDbName} jobLoadMs=${jobLoadMs} jobs=${jobIdCount} queryMs=${queryMs} totalMs=${totalMs}`,
    );
    return payload;
  },
};
