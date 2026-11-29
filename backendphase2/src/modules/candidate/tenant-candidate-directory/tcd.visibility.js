/**
 * Requester-side TCD list filter. Stamp lives in tcd.visibilityKeys.js.
 * Mine matches requester user id + mine:<id> + job:<visibleJobId> — never the
 * bare string "mine" (that would leak every assigned row to every recruiter).
 */
import { prisma } from '../../../config/prisma.js';
import { canViewAllCandidates } from '../../../utils/permissionScope.js';
import {
  TCD_VIS_COMMON,
  TCD_VIS_CRM,
  jobKeyFor,
  mineKeyFor,
  orgKeyFor,
} from './tcd.visibilityKeys.js';

export {
  TCD_VIS_ALL,
  TCD_VIS_JOB_PREFIX,
  TCD_VIS_MINE_PREFIX,
  TCD_VIS_ORG_PREFIX,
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

function str(value) {
  return String(value || '').trim();
}

async function loadVisibleJobIds(req, { mine }) {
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
    return jobs.map((row) => str(row.id)).filter(Boolean);
  } catch (error) {
    console.warn('[tcd] visible job ids failed:', error?.message || error);
    return [];
  }
}

export async function requesterVisibilityKeys(req, { mine } = {}) {
  const userId = str(req?.user?.id);
  const viewAll = canViewAllCandidates(req);
  if (mine) {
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
