import { getActiveTenantDbName } from '../../../config/prisma.js';
import { formatPaginationResponse, getPaginationParams } from '../../../utils/pagination.js';
import { buildAuditMeta } from '../../../utils/listAuditMeta.js';
import { formatUserDisplayName } from '../../../services/orgListScope.service.js';
import { decodeTjdCursor, encodeTjdCursor } from './tjd.types.js';
import { tjdDocToJobRow } from './tjd.mapper.js';
import { tjdRepository } from './tjd.repository.js';
import { requesterTjdVisibilityKeys } from './tjd.visibility.js';

function str(value) {
  return String(value || '').trim();
}

/**
 * List jobs from TJD. Active when TJD_ENABLED=1.
 * Placement-picker and complex ranked search fall through to Prisma (controller).
 */
export const tjdListService = {
  async listJobs(req) {
    const t0 = Date.now();
    const tenantDbName = String(getActiveTenantDbName?.() || '').trim();
    if (!tenantDbName) {
      const err = new Error('TJD requires tenant context');
      err.statusCode = 403;
      throw err;
    }

    const { page, limit, skip } = getPaginationParams(req);
    const status = str(req.query?.status);
    const clientId = str(req.query?.clientId);
    const assignedToId = str(req.query?.assignedToId);
    const search = str(req.query?.search).toLowerCase();
    const mine = req.query?.mine === 'true' || req.query?.mine === '1' || req.query?.mine === true;
    const idsRaw = str(req.query?.ids);

    const filter = { isDeleted: { $ne: true } };

    if (status) {
      const statusRaw = status.toUpperCase();
      if (statusRaw && statusRaw !== 'ALL' && statusRaw !== '*') {
        const statusList = statusRaw
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        if (statusList.length > 1) filter.status = { $in: statusList };
        else if (statusList.length === 1) filter.status = statusList[0];
      }
    } else if (!idsRaw) {
      filter.status = { $in: ['OPEN', 'ON_HOLD', 'DRAFT'] };
    }

    if (clientId && clientId !== 'null') filter.clientId = clientId;
    if (assignedToId && assignedToId !== 'null') filter.assignedToId = assignedToId;

    if (mine && req.user?.id) {
      filter.createdById = str(req.user.id);
    } else {
      const visKeys = await requesterTjdVisibilityKeys(req);
      if (visKeys.length) {
        filter.visibilityKeys = { $in: visKeys };
      }
    }

    if (idsRaw) {
      const idList = idsRaw
        .split(',')
        .map((value) => value.trim())
        .filter((value) => /^[a-fA-F0-9]{24}$/.test(value));
      if (idList.length) filter.sourceId = { $in: idList };
    }

    if (search) {
      filter.searchKeys = search;
    }

    const cursor = decodeTjdCursor(req.query?.cursor);
    // Numbered Jobs pages send ?page=&limit= without a cursor. Previously skip was
    // ignored, so every page returned the first window (footer moved, rows stayed).
    const useOffset = !cursor && skip > 0;
    const tQuery = Date.now();
    const [docs, total] = await Promise.all([
      tjdRepository.list({
        tenantDbName,
        filter,
        cursor,
        skip: useOffset ? skip : 0,
        limit: limit + 1,
      }),
      cursor ? Promise.resolve(null) : tjdRepository.count({ tenantDbName, filter }),
    ]);
    const queryMs = Date.now() - tQuery;

    const hasMore = docs.length > limit;
    const pageDocs = docs.slice(0, limit);
    const jobs = pageDocs.map(tjdDocToJobRow);
    for (const job of jobs) {
      if (job.assignedTo) {
        job.assignedTo.name = formatUserDisplayName(job.assignedTo) || job.assignedTo.name;
      }
    }

    const counted = cursor ? page * limit + jobs.length + (hasMore ? 1 : 0) : total;
    // Fast path: build auditMeta from denormalized createdBy already on the TJD row.
    // Do NOT call prepareListWithAuditMeta — Activity lookup dominated inf01 p95 (~300ms).
    const withAudit = jobs.map((job) => ({
      ...job,
      auditMeta: buildAuditMeta(job),
    }));
    const payload = formatPaginationResponse(withAudit, page, limit, counted);
    const last = pageDocs[pageDocs.length - 1];
    payload.pagination.nextCursor = hasMore && last ? encodeTjdCursor(last) : null;
    payload.storage = {
      tjd: {
        engine: 'MongoDB',
        database: 'headquarters',
        collection: 'tenant_job_directory',
      },
    };
    const totalMs = Date.now() - t0;
    console.info(
      `[jobs.list] tjd=1 mine=${mine ? 1 : 0} page=${page} limit=${limit} fetched=${jobs.length} total=${counted} tenant=${tenantDbName} queryMs=${queryMs} totalMs=${totalMs}`,
    );
    return payload;
  },
};
