import { GCI_ORIGIN } from './gci.types.js';

function str(value) {
  return String(value || '').trim();
}

function normalizeEmail(email) {
  const value = str(email).toLowerCase();
  return value || null;
}

function fullName(first, last) {
  return [first, last].filter((v) => str(v)).join(' ').trim();
}

function asDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Build the GCI upsert document from a source-of-record row.
 *
 * `origin` is one of GCI_ORIGIN — 'portal' | 'common' | 'tenant'.
 * `doc` is the raw row from jobportal_phase2.candidates,
 * candidatecommon.candidate_commons, or a tenant candidates collection.
 *
 * Only fields the HQ list needs are copied; nothing is written back to the
 * source system of record.
 */
export function toGciUpsert(doc, origin, extra = {}) {
  const tenantDbName = str(extra.tenantDbName || doc.tenantDbName);
  const sourceId = str(extra.sourceId || doc.candidateId || doc.id || doc._id);
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  const syncedAt = asDate(doc.syncedAt);
  const sortAt = updatedAt || createdAt || syncedAt || new Date(0);
  const email = str(doc.email || extra.profileEmail);
  const firstName = str(doc.firstName);
  const lastName = str(doc.lastName);

  const out = {
    dedupeKey: `${origin}:${tenantDbName}:${sourceId}`,
    emailNormalized: normalizeEmail(email),
    firstName,
    lastName,
    name: fullName(firstName, lastName) || email || '—',
    email,
    phone: str(doc.phone || doc.phoneNumber),
    title: str(doc.currentTitle || doc.designation),
    location: str(doc.location || doc.city),
    status: str(doc.status || doc.recruiterStatus || doc.stage) || 'NEW',
    source: str(doc.source) || origin,
    stage: str(doc.stage),
    origin,
    sourceId,
    tenantDbName,
    kycVerified: Boolean(extra.kycVerified ?? doc.kycVerified),
    isInterviewer: Boolean(extra.isInterviewer ?? doc.isInterviewer),
    visibility: 1,
    sortAt,
    updatedAt,
    createdAt,
    syncedAt,
    gciUpdatedAt: new Date(),
  };

  const personId = str(doc.personId);
  if (personId) out.personId = personId;
  if (!out.emailNormalized) delete out.emailNormalized;
  return out;
}

/**
 * Map a GCI document back to the HQ portal candidate row shape the
 * frontend already renders (`HqPortalCandidateRow`). Origins translate
 * back to the legacy literals so `originFilter` keeps working.
 */
export function gciDocToCandidateRow(doc) {
  const origin =
    doc.origin === GCI_ORIGIN.COMMON
      ? 'phase1_common'
      : doc.origin === GCI_ORIGIN.TENANT
        ? 'phase2_crm'
        : 'phase1_portal';
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  return {
    id: str(doc.sourceId) || String(doc._id),
    name: str(doc.name) || '—',
    email: str(doc.email),
    phone: str(doc.phone),
    personId: str(doc.personId),
    title: str(doc.title),
    location: str(doc.location),
    status: str(doc.status) || '—',
    source: str(doc.source) || origin,
    stage: str(doc.stage),
    tenantDbName: str(doc.tenantDbName),
    updatedAt: updatedAt ? updatedAt.toISOString() : null,
    createdAt: createdAt ? createdAt.toISOString() : null,
    origin,
    kycVerified: Boolean(doc.kycVerified),
    isInterviewer: Boolean(doc.isInterviewer),
    dedupeKey: str(doc.dedupeKey) || undefined,
  };
}
