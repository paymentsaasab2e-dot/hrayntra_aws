import { canViewAllJobs } from '../../../utils/permissionScope.js';
import { getRequestOrgScope, isOrgCompanyScoped, isOrgHeadPurpose } from '../../../services/orgListScope.service.js';

function str(value) {
  return String(value || '').trim();
}

/**
 * Keys the requester may match against stamped visibilityKeys.
 * View-all / org-head → empty array means "no key filter" (caller uses all).
 */
export async function requesterTjdVisibilityKeys(req) {
  if (canViewAllJobs(req)) return [];
  const org = await getRequestOrgScope(req);
  if (isOrgHeadPurpose(org)) return [];

  const uid = str(req?.user?.id);
  if (!uid) return [];

  const keys = new Set([uid, `mine:${uid}`]);
  if (isOrgCompanyScoped(org) && org?.orgUnitId) {
    keys.add(`org:${str(org.orgUnitId)}`);
  }
  return [...keys];
}
