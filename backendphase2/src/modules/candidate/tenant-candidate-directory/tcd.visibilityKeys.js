/** Pure visibilityKeys stamp — no Prisma. Safe for tests and mapper. */

export const TCD_VIS_ALL = 'all';
export const TCD_VIS_CRM = 'crm';
export const TCD_VIS_COMMON = 'common';
export const TCD_VIS_MINE_PREFIX = 'mine:';
export const TCD_VIS_ORG_PREFIX = 'org:';
export const TCD_VIS_JOB_PREFIX = 'job:';

function str(value) {
  return String(value || '').trim();
}

export function mineKeyFor(userId) {
  const id = str(userId);
  return id ? `${TCD_VIS_MINE_PREFIX}${id}` : null;
}

export function orgKeyFor(orgUnitId) {
  const id = str(orgUnitId);
  return id ? `${TCD_VIS_ORG_PREFIX}${id}` : null;
}

export function jobKeyFor(jobId) {
  const id = str(jobId);
  return id ? `${TCD_VIS_JOB_PREFIX}${id}` : null;
}

export function collectJobIds(doc, extra = {}) {
  const ids = [];
  const push = (value) => {
    const id = str(value);
    if (id) ids.push(id);
  };
  const assigned = Array.isArray(doc?.assignedJobs) ? doc.assignedJobs : [];
  assigned.forEach(push);
  const extraJobs = Array.isArray(extra.jobIds) ? extra.jobIds : [];
  extraJobs.forEach(push);
  const applications = Array.isArray(doc?.applications) ? doc.applications : [];
  applications.forEach((row) => push(row?.jobId || row?.job?.id));
  const pipeline = Array.isArray(doc?.pipelineEntries) ? doc.pipelineEntries : [];
  pipeline.forEach((row) => push(row?.jobId || row?.job?.id));
  return [...new Set(ids)];
}

/**
 * Mine list mongo fragment. Prefer 2-key visibilityKeys + jobIds $in over
 * hundreds of job:<id> visibility keys (keeps list indexes usable).
 */
export function buildMineTcdMongoFilter(userId, jobIds = []) {
  const uid = str(userId);
  if (!uid) return { _id: { $in: [] } };
  const userKeys = [uid, mineKeyFor(uid)].filter(Boolean);
  const jobs = [...new Set((Array.isArray(jobIds) ? jobIds : []).map(str).filter(Boolean))];
  const parts = [];
  if (userKeys.length) parts.push({ visibilityKeys: { $in: userKeys } });
  if (jobs.length) parts.push({ jobIds: { $in: jobs } });
  if (!parts.length) return { _id: { $in: [] } };
  if (parts.length === 1) return parts[0];
  return { $or: parts };
}

export function buildTcdVisibilityKeys(doc, extra = {}) {
  const keys = new Set([TCD_VIS_ALL]);
  const assignedToId = str(doc?.assignedToId || extra.assignedToId);
  const createdById = str(doc?.createdById || extra.createdById);
  const orgUnitId = str(doc?.orgUnitId || extra.orgUnitId);
  const participants = Array.isArray(doc?.participantIds) ? doc.participantIds : [];
  if (assignedToId) {
    keys.add(assignedToId);
    keys.add(mineKeyFor(assignedToId));
  }
  if (createdById) keys.add(createdById);
  participants.forEach((id) => {
    const uid = str(id);
    if (uid) keys.add(uid);
  });
  const orgKey = orgKeyFor(orgUnitId);
  if (orgKey) keys.add(orgKey);
  const jobIds = collectJobIds(doc, extra);
  jobIds.forEach((id) => keys.add(jobKeyFor(id)));
  const origin = str(extra.origin || extra.tcdOrigin || doc?.origin).toLowerCase();
  if (origin === 'common') keys.add(TCD_VIS_COMMON);
  else keys.add(TCD_VIS_CRM);
  return [...keys].filter(Boolean);
}
