/**
 * Tenant Candidate Directory (TCD) — document shape, indexes, cursor helpers.
 *
 * Collection: `headquarters.tenant_candidate_directory` (HQ DB, tenant-scoped docs).
 * Phase 1: collection is EMPTY; this module defines the contract so the
 * Phase 2 backfill, Phase 3 worker, and the flag-gated list path all agree.
 *
 * Every list query MUST include tenantDbName from tenant context. Missing
 * tenant is fail-closed (never an unscoped scan).
 *
 * Document shape:
 * {
 *   _id: ObjectId,
 *   dedupeKey: 'tenant:<db>:<id>' | 'portal:<id>' | 'common:<id>',
 *   tenantDbName: string,            // required — unique with dedupeKey
 *   sourceId: string,
 *   origin: 'tenant' | 'portal' | 'common',
 *   personId: string | absent,
 *   emailNormalized: string | absent,
 *   searchKeys: string[],            // lowercase name/email/phone tokens
 *   firstName, lastName, name, email, phone,
 *   title, location, status, source, stage,
 *   assignedToId, createdById,
 *   jobIds: string[],
 *   assignedJobTitles: string[],
 *   photoUrl: string,
 *   experience: number | null,
 *   isDeleted: boolean,
 *   visibility: 1,                   // 1 = listed
 *   sortAt: Date,
 *   updatedAt, createdAt,
 *   tcdUpdatedAt: Date,
 * }
 */

export const TCD_COLLECTION = 'tenant_candidate_directory';
export const TCD_WATERMARK_COLLECTION = 'tenant_candidate_directory_watermarks';

export const TCD_ORIGIN = Object.freeze({
  TENANT: 'tenant',
  PORTAL: 'portal',
  COMMON: 'common',
});

/** Phase 1 indexes — TCD collection only. Never apply these to `candidates` or GCI. */
export const TCD_INDEX_SPECS = Object.freeze([
  {
    key: { tenantDbName: 1, dedupeKey: 1 },
    name: 'tcd_tenant_dedupe_unique',
    unique: true,
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, sortAt: -1, _id: -1 },
    name: 'tcd_list_default',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, assignedToId: 1, sortAt: -1, _id: -1 },
    name: 'tcd_list_mine_assigned',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, visibilityKeys: 1, sortAt: -1, _id: -1 },
    name: 'tcd_list_visibility_keys',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, stage: 1, sortAt: -1, _id: -1 },
    name: 'tcd_list_stage',
    background: true,
  },
  {
    key: { tenantDbName: 1, visibility: 1, jobIds: 1, sortAt: -1, _id: -1 },
    name: 'tcd_list_job',
    background: true,
  },
  {
    key: { tenantDbName: 1, searchKeys: 1 },
    name: 'tcd_search_keys',
    background: true,
  },
]);

const CURSOR_VERSION = 1;

export function encodeTcdCursor(doc) {
  if (!doc || !doc._id) return null;
  const sortAt = doc.sortAt instanceof Date ? doc.sortAt.getTime() : new Date(doc.sortAt).getTime();
  if (!Number.isFinite(sortAt)) return null;
  const payload = JSON.stringify({ v: CURSOR_VERSION, s: sortAt, i: String(doc._id) });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeTcdCursor(cursor) {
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
