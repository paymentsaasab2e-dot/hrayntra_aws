/**
 * Requester-side TCD list filter. Stamp lives in tcd.visibilityKeys.js.
 * Mine matches requester user id + mine:<id> OR jobIds in visible jobs —
 * never a giant visibilityKeys $in of job:<id> (planner abandons the
 * multikey index), and never the bare string "mine".
 */
import { getActiveTenantDbName, prisma } from '../../../config/prisma.js';
import { canViewAllCandidates } from '../../../utils/permissionScope.js';
import {
  TCD_VIS_COMMON,
  TCD_VIS_CRM,
  buildMineTcdMongoFilter,
  jobKeyFor,
  mineKeyFor,
  orgKeyFor,
} from './tcd.visibilityKeys.js';

export {
  TCD_VIS_ALL,
  TCD_VIS_JOB_PREFIX,
  TCD_VIS_MINE_PREFIX,
  TCD_VIS_ORG_PREFIX,
  buildMineTcdMongoFilter,
  buildTcdVisibilityKeys,
  collectJobIds,
  jobKeyFor,
  mineKeyFor,
  orgKeyFor,
} from './tcd.visibilityKeys.js';

const JOB_ID_CAP = Math.min(
  2000,
  Math.max(100, Number(process.env.CANDIDATE_PORTAL_JOB_ID_CAP || 800) || 800),
);

const JOB_ID_CACHE_TTL_MS = Math.min(
  120_000,
  Math.max(5_000, Number(process.env.TCD_MINE_JOB_CACHE_MS || 30_000) || 30_000),
);

/** @type {Map<string, { expiresAt: number, jobIds: string[] }>} */
const visibleJobIdCache = new Map();

function str(value) {
  return String(value || '').trim();
}

function jobCacheKey(req, { mine }) {
  const tenant = str(getActiveTenantDbName?.() || '');
  const userId = str(req?.user?.id);
  const viewAll = canViewAllCandidates(req) ? '1' : '0';
  return `${tenant}|${userId}|mine=${mine ? 1 : 0}|va=${viewAll}`;
}

async function loadVisibleJobIds(req, { mine }) {
  const cacheKey = jobCacheKey(req, { mine });
  const hit = visibleJobIdCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.jobIds;
  }

  const userId = str(req?.user?.id);
  const viewAll = canViewAllCandidates(req);
  const where = { isDeleted: { not: true } };
  if (mine && userId && !viewAll) {
    where.OR = [
      { assignedToId: userId },
      { createdById: userId },
      { managerId: userId },
      { supportingRecruiters: { has: userId } },
    ];
  }
  try {
    const jobs = await prisma.job.findMany({
      where,
      select: { id: true },
      orderBy: { updatedAt: 'desc' },
      take: JOB_ID_CAP,
    });
    const jobIds = jobs.map((row) => str(row.id)).filter(Boolean);
    visibleJobIdCache.set(cacheKey, {
      expiresAt: Date.now() + JOB_ID_CACHE_TTL_MS,
      jobIds,
    });
    if (visibleJobIdCache.size > 500) {
      const now = Date.now();
      for (const [key, row] of visibleJobIdCache) {
        if (row.expiresAt <= now) visibleJobIdCache.delete(key);
      }
    }
    return jobIds;
  } catch (error) {
    console.warn('[tcd] visible job ids failed:', error?.message || error);
    return [];
  }
}

export async function requesterMineScope(req) {
  const userId = str(req?.user?.id);
  if (!userId) {
    return { userId: '', jobIds: [], filter: { _id: { $in: [] } }, jobLoadMs: 0 };
  }
  const t0 = Date.now();
  const jobIds = await loadVisibleJobIds(req, { mine: true });
  const jobLoadMs = Date.now() - t0;
  return {
    userId,
    jobIds,
    filter: buildMineTcdMongoFilter(userId, jobIds),
    jobLoadMs,
  };
}

export async function requesterVisibilityKeys(req, { mine } = {}) {
  const userId = str(req?.user?.id);
  const viewAll = canViewAllCandidates(req);
  if (mine) {
    // Kept for callers/tests that still expect the flat key list. List path
    // uses requesterMineScope / buildMineTcdMongoFilter instead of stuffing
    // job:<id> into visibilityKeys $in.
    if (!userId) return [];
    const jobIds = await loadVisibleJobIds(req, { mine: true });
    return [...new Set([userId, mineKeyFor(userId), ...jobIds.map(jobKeyFor)].filter(Boolean))];
  }
  if (viewAll) {
    return [TCD_VIS_CRM, TCD_VIS_COMMON];
  }
  if (!userId) return [];
  const jobIds = await loadVisibleJobIds(req, { mine: false });
  const orgKey = orgKeyFor(req?.headers?.['x-org-unit-id'] || req?.orgUnitId);
  return [...new Set([userId, orgKey, ...jobIds.map(jobKeyFor)].filter(Boolean))];
}
