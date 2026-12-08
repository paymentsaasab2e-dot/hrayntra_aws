/**
 * Global Candidate Index (GCI) — document shape + cursor helpers.
 *
 * Collection: `headquarters.global_candidate_index` (HQ DB only).
 * Phase 1: collection is EMPTY; this module defines the contract so the
 * Phase 2 backfill, Phase 3 worker, and the flag-gated list path all agree.
 *
 * Document shape:
 * {
 *   _id: ObjectId,
 *   dedupeKey: 'portal:<candidateId>' | 'common:<candidateId>' | 'tenant:<db>:<id>',
 *   personId: string | absent,
 *     // personId is optional. The unique index MUST be sparse: true so rows
 *     // without personId don't collide on backfill.
 *   emailNormalized: string | absent,   // lowercased, trimmed
 *   firstName: string,
 *   lastName: string,
 *   name: string,
 *   email: string,
 *   phone: string,
 *   title: string,
 *   location: string,
 *   status: string,
 *   source: string,
 *   stage: string,
 *   origin: 'portal' | 'common' | 'tenant',
 *   sourceId: string,                   // candidate id in the origin database
 *   tenantDbName: string,               // '' for portal/common rows
 *   kycVerified: boolean,
 *   isInterviewer: boolean,
 *   visibility: 1,                      // 1 = listed; reserved for later hiding
 *   sortAt: Date,                       // updatedAt || createdAt || syncedAt
 *   updatedAt: Date | null,
 *   createdAt: Date | null,
 *   syncedAt: Date | null,
 *   gciUpdatedAt: Date,                 // when the GCI row itself was written
 * }
 */

export const GCI_COLLECTION = 'global_candidate_index';

export const GCI_ORIGIN = Object.freeze({
  PORTAL: 'portal',
  COMMON: 'common',
  TENANT: 'tenant',
});

const CURSOR_VERSION = 1;

/**
 * Encode the keyset cursor — matches the gci_list_* sort { sortAt: -1, _id: -1 }.
 * @param {{ sortAt: Date|string, _id: import('mongodb').ObjectId|string }} doc
 */
export function encodeGciCursor(doc) {
  if (!doc || !doc._id) return null;
  const sortAt = doc.sortAt instanceof Date ? doc.sortAt.getTime() : new Date(doc.sortAt).getTime();
  if (!Number.isFinite(sortAt)) return null;
  const payload = JSON.stringify({ v: CURSOR_VERSION, s: sortAt, i: String(doc._id) });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

/**
 * Decode a keyset cursor. Returns null when missing or malformed — callers
 * must treat an undecodable cursor as "start from the top", never an error.
 * @returns {{ sortAt: Date, id: string } | null}
 */
export function decodeGciCursor(cursor) {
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
