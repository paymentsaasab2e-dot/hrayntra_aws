import { TCD_ORIGIN } from './tcd.types.js';
import { buildTcdVisibilityKeys, collectJobIds } from './tcd.visibilityKeys.js';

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

function searchKeysOf({ name, email, phone, emailNormalized }) {
  const keys = new Set();
  const add = (value) => {
    const v = str(value).toLowerCase();
    if (v) keys.add(v);
  };
  add(name);
  str(name)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .forEach(add);
  add(email);
  add(emailNormalized);
  add(str(phone).replace(/\s+/g, ''));
  return [...keys];
}

/** Legacy listFilters.stage=NEW matches stored "New". Persist the filter spelling. */
export function normalizeTcdStage(stage, status) {
  const raw = str(stage);
  if (!raw) return str(status) || '';
  if (raw.toLowerCase() === 'new') return 'NEW';
  return raw;
}

/**
 * Build the TCD upsert document from a source-of-record row.
 * Nothing is written back to the source system of record.
 */
export function toTcdUpsert(doc, origin, extra = {}) {
  const tenantDbName = str(extra.tenantDbName || doc.tenantDbName);
  if (!tenantDbName) {
    throw new Error('TCD upsert requires tenantDbName');
  }
  const sourceId = str(extra.sourceId || doc.candidateId || doc.id || doc._id);
  if (!sourceId) {
    throw new Error('TCD upsert requires sourceId');
  }
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  const sortAt = updatedAt || createdAt || new Date(0);
  const email = str(doc.email || extra.profileEmail);
  const firstName = str(doc.firstName);
  const lastName = str(doc.lastName);
  const name = fullName(firstName, lastName) || email || '—';
  const emailNormalized = normalizeEmail(email);
  const phone = str(doc.phone || doc.phoneNumber);
  const isDeleted = Boolean(doc.isDeleted);

  const out = {
    dedupeKey: `${origin}:${tenantDbName}:${sourceId}`,
    tenantDbName,
    sourceId,
    origin: origin || TCD_ORIGIN.TENANT,
    emailNormalized,
    searchKeys: searchKeysOf({ name, email, phone, emailNormalized }),
    firstName,
    lastName,
    name,
    email,
    phone,
    title: str(doc.currentTitle || doc.designation || doc.title),
    location: str(doc.location || doc.city),
    status: str(doc.status || doc.recruiterStatus) || 'NEW',
    source: str(doc.source) || origin,
    stage: normalizeTcdStage(doc.stage || extra.stage, doc.status || doc.recruiterStatus),
    assignedToId: str(doc.assignedToId) || null,
    createdById: str(doc.createdById) || null,
    jobIds: collectJobIds(doc, extra),
    assignedJobTitles: Array.isArray(extra.assignedJobTitles)
      ? extra.assignedJobTitles.map((t) => str(t)).filter(Boolean)
      : [],
    photoUrl: str(doc.photoUrl || doc.profilePhotoUrl || extra.photoUrl),
    experience:
      extra.experience ??
      doc.experience ??
      doc.experienceYears ??
      null,
    isDeleted,
    visibility: isDeleted ? 0 : 1,
    visibilityKeys: buildTcdVisibilityKeys(doc, { ...extra, origin }),
    sortAt,
    updatedAt,
    createdAt,
    tcdUpdatedAt: new Date(),
  };

  const personId = str(doc.personId);
  if (personId) out.personId = personId;
  if (!out.emailNormalized) delete out.emailNormalized;
  return out;
}

/** Map a TCD document to the CRM list-card shape (no Prisma hydrate). */
export function tcdDocToCandidateRow(doc) {
  return {
    id: str(doc.sourceId) || String(doc._id),
    firstName: str(doc.firstName),
    lastName: str(doc.lastName),
    name: str(doc.name) || '—',
    email: str(doc.email),
    phone: str(doc.phone),
    title: str(doc.title),
    location: str(doc.location),
    status: str(doc.status) || 'NEW',
    source: str(doc.source),
    stage: str(doc.stage),
    assignedToId: str(doc.assignedToId) || null,
    createdById: str(doc.createdById) || null,
    assignedJobs: Array.isArray(doc.jobIds) ? doc.jobIds : [],
    assignedJobTitles: Array.isArray(doc.assignedJobTitles) ? doc.assignedJobTitles : [],
    photoUrl: str(doc.photoUrl) || null,
    experience: doc.experience ?? null,
    updatedAt: asDate(doc.updatedAt)?.toISOString() || null,
    createdAt: asDate(doc.createdAt)?.toISOString() || null,
    origin: str(doc.origin) || TCD_ORIGIN.TENANT,
    tenantDbName: str(doc.tenantDbName),
  };
}
