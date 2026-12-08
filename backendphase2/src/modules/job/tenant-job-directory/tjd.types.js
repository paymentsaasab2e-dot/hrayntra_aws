/**
 * Tenant Job Directory (TJD) — thin list index for GET /jobs.
 *
 * Collection: headquarters.tenant_job_directory (HQ DB, tenant-scoped docs).
 * Flag: TJD_ENABLED=1 serves list from this collection; default off keeps slim Prisma getAll.
 *
 * Document shape (list-ready; no form/distribution blobs):
 * {
 *   dedupeKey: 'tenant:<db>:<jobId>',
 *   tenantDbName, sourceId,
 *   visibility: 1,
 *   isDeleted: boolean,
 *   sortAt, updatedAt, createdAt, tjdUpdatedAt,
 *   title, status, statusLabel, location, city, country, state,
 *   type, openings, hot, aiMatch, noCandidates, slaRisk, priority, workMode,
 *   nationality, department, jobCategory, jobLocationType,
 *   experienceRequired, education, hiringManager, hiringManagerId,
 *   forecastRevenue, salary, supportingRecruiters, participantIds, orgUnitId,
 *   clientId, client: { id, companyName, logo, emails, teamMemberEmail },
 *   assignedToId, assignedTo: { id, name, firstName, lastName, email, avatar },
 *   managerId, manager: { id, name, email },
 *   createdById, createdBy: { id, name, email },
 *   visibilityKeys: string[],
 *   pipelineStages: [{ id, name, order, color, systemRole, _count: { entries }, entriesCount }],
 *   _count: { matches, interviews, placements, applications },
 *   appliedCount: number,
 *   searchKeys: string[],
 * }
 */

export const TJD_COLLECTION = 'tenant_job_directory';

export const TJD_INDEX_SPECS = Object.freeze([
  {
    key: { tenantDbName: 1, dedupeKey: 1 },
    name: 'tjd_tenant_dedupe_unique',
    unique: true,
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, sortAt: -1, _id: -1 },
    name: 'tjd_list_default',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, status: 1, sortAt: -1, _id: -1 },
    name: 'tjd_list_status',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, createdById: 1, sortAt: -1, _id: -1 },
    name: 'tjd_list_mine_created',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, visibilityKeys: 1, sortAt: -1, _id: -1 },
    name: 'tjd_list_visibility_keys',
    background: true,
  },
  {
    key: { tenantDbName: 1, searchKeys: 1 },
    name: 'tjd_search_keys',
    background: true,
  },
]);

const CURSOR_VERSION = 1;

export function encodeTjdCursor(doc) {
  if (!doc || !doc._id) return null;
  const sortAt = doc.sortAt instanceof Date ? doc.sortAt.getTime() : new Date(doc.sortAt).getTime();
  if (!Number.isFinite(sortAt)) return null;
  const payload = JSON.stringify({ v: CURSOR_VERSION, s: sortAt, i: String(doc._id) });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeTjdCursor(cursor) {
  const raw = String(cursor || '').trim();
  if (!raw) return null;
  try {
    const payload = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (payload?.v !== CURSOR_VERSION) return null;
    const sortAt = Number(payload.s);
    const id = String(payload.i || '');
    if (!Number.isFinite(sortAt) || !id) return null;
    return { sortAt: new Date(sortAt), id };
  } catch {
    return null;
  }
}
