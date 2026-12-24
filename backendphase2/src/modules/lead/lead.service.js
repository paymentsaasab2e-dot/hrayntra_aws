import { prisma, getActiveTenantDbName } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { LeadSource } from '@prisma/client';
import { formatPaginationResponse } from '../../utils/pagination.js';
import { dbLogger } from '../../utils/db-logger.js';
import { sendLeadFollowUpEmail } from '../../emails/email.service.js';
import activityService from '../../services/activityService.js';
import { sendLeadAssignmentEmail } from '../../services/emailService.js';
import { createAlertNotification } from '../setting/alert-dispatch.service.js';
import {
  notifyLeadConvertedToClient,
  notifyLeadMarkedLost,
  notifyLeadStatusChanged,
  personName,
} from '../setting/alert-notify.helpers.js';
import { canViewAllLeads } from '../../utils/permissionScope.js';
import { applyMemberLeadScope, buildLeadAccessWhere } from '../../services/leadMemberScope.service.js';
import {
  mergeOrgCompanyListScope,
  resolveWriteOrgUnitId,
  decorateAssigneeUser,
} from '../../services/orgListScope.service.js';
import { stampLeadAssigneeVisibility } from '../../services/memberVisibility.service.js';
import { normalizeContactChannels } from '../../utils/contact-channels.js';
import {
  filterMeaningfulImportColumns,
  slimImportRows,
} from '../../utils/importSpreadsheet.js';
import { assertLeadImportUsesSystemTemplate } from '../../utils/leadImportTemplate.js';
import {
  applyAgreementTermsUpdateFields,
  buildAgreementTermsCreateFields,
} from '../../utils/agreementTermsFields.js';
import {
  prepareListWithAuditMeta,
  attachAuditMetaToEntity,
  attachCreatedByUsersForLeads,
  buildAuditMeta,
} from '../../utils/listAuditMeta.js';
import { ENTITY_TYPES } from '../../services/activityService.js';
import { appendEntityActivityVisibilityToWhere } from '../../services/activityVisibility.service.js';
import { normalizeCompanyNameKey, preferredCompanyDisplayName } from '../../utils/companyNameKey.js';
import {
  mergeDirectorIntoOtherDetails,
  resolveDirectorNameFromLeadContext,
  resolveDirectorSalutationFromLeadContext,
} from '../../utils/directorOtherDetails.js';
import { assertCanAssignCrm, newlyAddedAssigneeIds, currentLeadAssigneeIds } from '../../services/crmAssignmentScope.service.js';
import { contactService } from '../contact/contact.service.js';
import { isDepartmentHeadUser } from '../../services/departmentRole.service.js';
import { escapePrismaRegex } from '../../utils/escapePrismaRegex.js';
import {
  queueAiEntryRecommendation,
  buildEntitySnapshot,
} from '../../services/aiEntryRecommendation.service.js';
import { findLiveClientByCompanyName } from '../client/client.service.js';
import { normalizeBusinessValue } from '../../utils/businessValue.js';
import {
  formatFollowUpInTimezone,
  mergeFollowUpScheduleIntoOtherDetails,
  normalizeFollowUpSchedule,
  readFollowUpScheduleFromOtherDetails,
  sendLeadMeetScheduleInvites,
  sendLeadFollowUpContactNotifications,
} from './leadFollowUpNotify.js';

function isValidObjectId(value) {
  return typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value.trim());
}

/** String fields searched by the Leads table search bar and smart-search prompt. */
const LEAD_DB_TEXT_SEARCH_FIELDS = [
  'companyName',
  'contactPerson',
  'directorName',
  'email',
  'phone',
  'interestedNeeds',
  'servicesNeeded',
  'industry',
  'sector',
  'teamName',
  'location',
  'city',
  'state',
  'country',
  'designation',
  'campaignName',
  'referralName',
];

const LEAD_SEARCH_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'with', 'from', 'in', 'on', 'at', 'to', 'for', 'of',
  'me', 'my', 'all', 'any', 'show', 'find', 'search', 'filter', 'get', 'list', 'lead', 'leads',
]);

/**
 * Build a Prisma where fragment for free-text lead search.
 * Each whitespace-separated term must match at least one field (AND across terms).
 */
function buildLeadDatabaseSearchFilter(search) {
  const trimmed = String(search || '').trim();
  if (!trimmed) return null;

  const terms = trimmed
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2 && !LEAD_SEARCH_STOP_WORDS.has(term.toLowerCase()));

  const effectiveTerms = terms.length > 0 ? terms : [trimmed];

  const termClauses = effectiveTerms.map((term) => ({
    OR: LEAD_DB_TEXT_SEARCH_FIELDS.map((field) => ({
      [field]: { contains: escapePrismaRegex(term), mode: 'insensitive' },
    })),
  }));

  return termClauses.length === 1 ? termClauses[0] : { AND: termClauses };
}

function normalizeOtherDetails(value) {
  if (!Array.isArray(value)) return null;

  const normalized = value
    .map((item) => ({
      label: String(item?.label || '').trim(),
      value: String(item?.value || '').trim(),
    }))
    .filter((item) => item.label && item.value);

  return normalized.length ? normalized : null;
}

function buildFollowUpSchedulePayload(data, nextFollowUpIso) {
  if (data?.followUpSchedule && typeof data.followUpSchedule === 'object') {
    return normalizeFollowUpSchedule(data.followUpSchedule, nextFollowUpIso);
  }
  // Fallback: parse type from statusRemark when frontend only sends remark text.
  const remark = String(data?.statusRemark || '');
  if (!nextFollowUpIso || !remark.includes('Follow-up scheduled:')) return null;
  const typeMatch = remark.match(/Follow-up scheduled:\s*([^.\n]+)/i);
  const type = String(typeMatch?.[1] || '').trim();
  if (!type) return null;
  const meetLinkMatch = remark.match(/Meet link:\s*([^\s.]+)/i);
  const reminderMatch = remark.match(/Reminder:\s*([^.\n]+)/i);
  const timezoneMatch = remark.match(/Timezone:\s*([^.\n]+)/i);
  const contactMatch = remark.match(/Contact:\s*([^.\n]+)/i);
  return normalizeFollowUpSchedule(
    {
      type,
      meetLink: meetLinkMatch?.[1],
      reminder: reminderMatch?.[1],
      timezone: timezoneMatch?.[1],
      contact: contactMatch?.[1],
      attendeeIds: Array.isArray(data.followUpAttendeeIds) ? data.followUpAttendeeIds : [],
      notes: data.followUpNotes || null,
    },
    nextFollowUpIso,
  );
}

async function assertCanDirectConvertLead(req, userId) {
  const isHead = userId ? await isDepartmentHeadUser(userId) : false;
  const isSuperAdmin =
    req?.userWithPermissions?.isSuperAdmin ||
    String(req?.user?.role || '').toUpperCase().includes('SUPER');
  if (!isHead && !isSuperAdmin) {
    const err = new Error(
      'Submit a conversion request for your department head to approve. Direct conversion is for department heads only.',
    );
    err.statusCode = 403;
    throw err;
  }
}

async function persistMeetScheduleAndNotify(leadId, leadSnapshot, schedule) {
  const scheduleType = String(schedule?.type || '').trim().toLowerCase();
  const isOnlineMeet = scheduleType === 'meet' || scheduleType === 'online meeting';
  if (!schedule || !isOnlineMeet) return leadSnapshot;
  try {
    const withInvite = await sendLeadMeetScheduleInvites({
      lead: leadSnapshot,
      schedule,
    });
    const mergedOther = mergeFollowUpScheduleIntoOtherDetails(
      leadSnapshot.otherDetails,
      withInvite,
    );
    const saved = await prisma.lead.update({
      where: { id: leadId },
      data: { otherDetails: mergedOther },
      include: {
        assignedTo: { select: { id: true, name: true, email: true, avatar: true } },
      },
    });
    await attachAssignees(saved);
    return saved;
  } catch (error) {
    console.error('[lead-follow-up] failed to send meet schedule emails:', error?.message || error);
    return leadSnapshot;
  }
}

/** Strip NBSP (Excel) and trim — used for import + URL checks. */
function stripNbsp(value) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\u00a0/g, ' ');
}

const IMPORT_WEB_TLD_RE = /\.(com|net|org|io|co|cm|uk|eu|fr|de|au|ca|in|biz|info|app|dev)(\/|$|\?|#|:)/i;
const IMPORT_WEB_TLD_END_RE = /\.(com|net|org|io|co|cm|uk|eu|fr|de|au|ca|in|biz|info|app|dev)$/i;

/** True if the string looks like a real web address (not a plain company name). */
function isLikelyWebAddress(raw) {
  const s = stripNbsp(raw).trim();
  if (!s) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^www\./i.test(s)) return true;
  if (IMPORT_WEB_TLD_RE.test(s) || IMPORT_WEB_TLD_END_RE.test(s)) return true;
  return false;
}

function normalizeImportColumnHeader(value = '') {
  return stripNbsp(value)
    .trim()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

const EBV_IMPORT_HEADERS = new Set(['expected business value', 'expected value', 'business value']);
const CAMPAIGN_IMPORT_HEADERS = new Set(['campaign', 'campaign name']);

const LEAD_IMPORT_DUPLICATE_COMPARE_FIELDS = [
  { key: 'companyName', label: 'Company Name' },
  { key: 'contactPerson', label: 'Contact Person' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'designation', label: 'Designation' },
  { key: 'source', label: 'Source' },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'industry', label: 'Industry' },
  { key: 'location', label: 'Location' },
  { key: 'city', label: 'City' },
  { key: 'country', label: 'Country' },
  { key: 'notes', label: 'Notes' },
];

function normalizeImportPriority(value) {
  const n = stripNbsp(value).trim().toLowerCase();
  if (!n) return 'Low';
  if (n === 'cold' || n === 'low') return 'Low';
  if (n === 'warm' || n === 'medium' || n === 'med' || n === 'moderate') return 'Medium';
  if (n === 'hot' || n === 'high') return 'High';
  return 'Low';
}

function normalizeImportStatus(value) {
  const normalized = stripNbsp(value).trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'new' || normalized.includes('proposed')) return 'New';
  if (normalized === 'contacted' || normalized === 'in touch') return 'Contacted';
  if (normalized === 'qualified') return 'Qualified';
  if (normalized === 'converted') return 'Converted';
  if (normalized === 'lost') return 'Lost';
  return undefined;
}

function normalizeImportType(value) {
  const normalized = stripNbsp(value).trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'company') return 'Company';
  if (normalized === 'individual') return 'Individual';
  if (normalized === 'referral') return 'Referral';
  return undefined;
}

const LEAD_SOURCE_VALUES = Array.from(
  new Set([
    ...Object.values(LeadSource || {}),
    'Website',
    'LinkedIn',
    'Email',
    'Referral',
    'Campaign',
    'Other',
  ]),
);

function normalizeLeadSourceValue(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (LEAD_SOURCE_VALUES.includes(raw)) return raw;
  const mapped = normalizeImportSource(raw);
  return mapped && LEAD_SOURCE_VALUES.includes(mapped) ? mapped : null;
}

function normalizeImportSource(value) {
  const normalized = stripNbsp(value).trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'website') return 'Website';
  if (normalized === 'linkedin') return 'LinkedIn';
  if (normalized === 'email') return 'Email';
  if (normalized === 'referral') return 'Referral';
  if (normalized === 'campaign') return 'Campaign';
  if (normalized === 'other') return 'Other';
  return 'Other';
}

/** Free-text import "Source" cells that are research notes, not a channel name. */
function isImportSourceResearchNote(value) {
  const text = stripNbsp(value).trim();
  if (!text) return false;
  if (text.length > 48) return true;
  return /not uniquely identified|need confirmation|before publishing|contact details|spelling|legal name|official .+ contact page|company website identified/i.test(
    text,
  );
}

function parseImportDateValue(value) {
  if (value === undefined || value === null) return undefined;
  const s = stripNbsp(String(value)).trim();
  if (!s) return undefined;
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function equalsNormalizedText(left, right) {
  return stripNbsp(left).trim().toLowerCase() === stripNbsp(right).trim().toLowerCase();
}

function normalizeCompanyMatchKey(name) {
  return normalizeCompanyNameKey(name);
}

function makeLeadConversionError(message, code, meta = {}) {
  const err = new Error(message);
  err.statusCode = 409;
  err.code = code;
  err.meta = meta;
  return err;
}

async function findDuplicateClientByCompanyName(companyName, { excludeClientId } = {}) {
  const raw = String(companyName || '').trim();
  if (!raw) return null;

  const baseWhere = {
    isDeleted: { not: true },
    ...(excludeClientId ? { id: { not: excludeClientId } } : {}),
  };

  const exact = await prisma.client.findFirst({
    where: {
      ...baseWhere,
      companyName: { equals: escapePrismaRegex(raw), mode: 'insensitive' },
    },
    select: { id: true, companyName: true },
  });
  if (exact) return exact;

  const compact = normalizeCompanyMatchKey(raw);
  if (!compact || compact.length < 3) return null;

  const firstWord = raw.split(/\s+/).find((part) => part.length >= 2);
  if (!firstWord) return null;

  const candidates = await prisma.client.findMany({
    where: {
      ...baseWhere,
      companyName: { contains: escapePrismaRegex(firstWord), mode: 'insensitive' },
    },
    select: { id: true, companyName: true },
    take: 50,
  });

  return candidates.find((client) => normalizeCompanyMatchKey(client.companyName) === compact) || null;
}

const mergedLeadTenants = new Set();

async function findLiveLeadByCompanyName(companyName) {
  const name = String(companyName || '').trim();
  if (!name) return null;

  const exact = await prisma.lead.findFirst({
    where: {
      isDeleted: { not: true },
      companyName: { equals: escapePrismaRegex(name), mode: 'insensitive' },
    },
  });
  if (exact) return exact;

  const compact = normalizeCompanyNameKey(name);
  if (!compact || compact.length < 3) return null;
  const firstToken = name.split(/\s+/).find((part) => part.replace(/[^a-zA-Z0-9]/g, '').length >= 2);
  const searchToken = firstToken ? firstToken.replace(/[^a-zA-Z0-9]+/g, '') : name.slice(0, 4);
  if (!searchToken) return null;

  const candidates = await prisma.lead.findMany({
    where: {
      isDeleted: { not: true },
      companyName: { contains: escapePrismaRegex(searchToken), mode: 'insensitive' },
    },
    take: 80,
  });
  return candidates.find((row) => normalizeCompanyNameKey(row.companyName) === compact) || null;
}

async function reassignLeadOwnedRecords(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  const moves = [
    () => prisma.leadNote.updateMany({ where: { leadId: fromId }, data: { leadId: toId } }),
    () => prisma.leadFile.updateMany({ where: { leadId: fromId }, data: { leadId: toId } }),
    () =>
      prisma.activity.updateMany({
        where: { entityType: 'LEAD', entityId: fromId },
        data: { entityId: toId },
      }),
  ];
  for (const move of moves) {
    try {
      await move();
    } catch (err) {
      console.warn('Lead duplicate merge reassign skipped:', err?.message || err);
    }
  }
}

function stripLeadCopySuffix(name) {
  return String(name || '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+copy(?:\s+\d+)?$/i, '')
    .trim();
}

function isLeadCopyCompanyName(name) {
  return /\scopy(?:\s+\d+)?$/i.test(String(name || '').replace(/\u00a0/g, ' ').trim());
}

function leadCopyOrdinal(name) {
  const match = String(name || '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .match(/\scopy(?:\s+(\d+))?$/i);
  if (!match) return 0;
  return match[1] ? Number(match[1]) || 1 : 1;
}

function leadDuplicateGroupKey(companyName) {
  return normalizeCompanyNameKey(stripLeadCopySuffix(companyName));
}

/**
 * Keep only company-name clusters with 2+ live leads (original + "copy" / "copy N"),
 * ordered as original first, then copy ordinals, then createdAt.
 */
function orderDuplicateLeadRows(rows = []) {
  const groups = new Map();
  for (const row of rows) {
    const key = leadDuplicateGroupKey(row.companyName);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const orderedIds = [];
  const sortedGroups = [...groups.entries()]
    .filter(([, members]) => members.length >= 2)
    .sort((left, right) => left[0].localeCompare(right[0]));

  for (const [, members] of sortedGroups) {
    members.sort((a, b) => {
      const aCopy = isLeadCopyCompanyName(a.companyName);
      const bCopy = isLeadCopyCompanyName(b.companyName);
      if (aCopy !== bCopy) return aCopy ? 1 : -1;
      const byOrdinal = leadCopyOrdinal(a.companyName) - leadCopyOrdinal(b.companyName);
      if (byOrdinal) return byOrdinal;
      return (
        new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
    });
    for (const member of members) orderedIds.push(member.id);
  }
  return orderedIds;
}

function pickLeadMergeScalar(primaryValue, duplicateValue, choice) {
  if (choice === 'duplicate') return duplicateValue;
  if (choice === 'primary') return primaryValue;
  if (primaryValue == null || primaryValue === '') return duplicateValue;
  return primaryValue;
}

function mergeLeadStringLists(primaryList, duplicateList) {
  const merged = [];
  const seen = new Set();
  for (const value of [...(primaryList || []), ...(duplicateList || [])]) {
    const text = String(value || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(text);
  }
  return merged;
}

async function mergeDuplicateLeadsByCompanyName() {
  const tenant = String(getActiveTenantDbName() || 'default').trim();
  const mergeKey = `${tenant}:lead-normalized-v1`;
  if (mergedLeadTenants.has(mergeKey)) return { merged: 0 };

  const rows = await prisma.lead.findMany({
    where: { isDeleted: { not: true } },
    select: {
      id: true,
      companyName: true,
      convertedToClientId: true,
      updatedAt: true,
      createdAt: true,
    },
  });

  const groups = new Map();
  for (const row of rows) {
    const key = normalizeCompanyNameKey(row.companyName);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  let merged = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => {
      const byConverted = Number(Boolean(b.convertedToClientId)) - Number(Boolean(a.convertedToClientId));
      if (byConverted) return byConverted;
      return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
    });
    const keeper = group[0];
    const displayName = preferredCompanyDisplayName(group.map((row) => row.companyName));
    if (displayName && displayName !== keeper.companyName) {
      await prisma.lead.update({
        where: { id: keeper.id },
        data: { companyName: displayName },
      });
    }
    for (const extra of group.slice(1)) {
      await reassignLeadOwnedRecords(extra.id, keeper.id);
      await prisma.lead.update({
        where: { id: extra.id },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      merged += 1;
    }
  }

  mergedLeadTenants.add(mergeKey);
  if (merged > 0) {
    console.log(`Merged ${merged} duplicate lead row(s) for tenant ${tenant}.`);
  }
  return { merged };
}

function buildLeadImportDuplicateChecks({ email, companyName, contactPerson, phone }) {
  const duplicateChecks = [];

  if (email) {
    duplicateChecks.push({ email: { equals: escapePrismaRegex(email), mode: 'insensitive' } });
  }

  if (phone) {
    duplicateChecks.push({ phone: { equals: escapePrismaRegex(phone), mode: 'insensitive' } });
  }

  if (companyName && contactPerson) {
    duplicateChecks.push({
      companyName: { equals: escapePrismaRegex(companyName), mode: 'insensitive' },
      contactPerson: { equals: escapePrismaRegex(contactPerson), mode: 'insensitive' },
    });
  } else if (companyName) {
    duplicateChecks.push({
      companyName: { equals: escapePrismaRegex(companyName), mode: 'insensitive' },
    });
  }

  return duplicateChecks;
}

function buildLeadImportComparisonSnapshot(source = {}) {
  const snapshot = {};
  for (const field of LEAD_IMPORT_DUPLICATE_COMPARE_FIELDS) {
    const raw = source?.[field.key];
    snapshot[field.key] = raw == null ? null : String(raw);
  }
  return snapshot;
}

function buildImportedDynamicOtherDetails(row = {}, mapping = {}) {
  const mappedColumns = new Set(
    Object.values(mapping || {})
      .map((column) => (typeof column === 'string' ? column.trim() : ''))
      .filter(Boolean)
  );

  return Object.entries(row || {})
    .map(([label, rawValue]) => ({
      label: stripNbsp(label).trim(),
      value: rawValue == null ? '' : stripNbsp(String(rawValue)).trim(),
    }))
    .filter((item) => item.label && item.value && !mappedColumns.has(item.label));
}

function mergeLeadImportOtherDetails(existingDetails, importedDetails) {
  const merged = new Map();

  for (const item of existingDetails || []) {
    const label = stripNbsp(item?.label || '').trim();
    const value = stripNbsp(item?.value || '').trim();
    if (!label || !value) continue;
    merged.set(label.toLowerCase(), { label, value });
  }

  for (const item of importedDetails || []) {
    const label = stripNbsp(item?.label || '').trim();
    const value = stripNbsp(item?.value || '').trim();
    if (!label || !value) continue;
    merged.set(label.toLowerCase(), { label, value });
  }

  return Array.from(merged.values());
}

function buildLeadImportUpdatePayload(payload) {
  const updatePayload = { performedById: payload?.performedById };
  for (const [key, value] of Object.entries(payload || {})) {
    if (key === 'performedByRole') continue;
    if (value == null) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    updatePayload[key] = value;
  }
  return updatePayload;
}

function prefixDuplicateCopyCompanyName(companyName, fallback = '') {
  const raw = stripNbsp(companyName || fallback).trim() || 'Lead';
  const root = raw.replace(/\s+copy(?:\s+\d+)?$/i, '').trim() || raw;
  return `${root} copy`;
}

async function uniqueLeadCopyName(companyName, fallback = '') {
  const base = prefixDuplicateCopyCompanyName(companyName, fallback);
  const root = base.replace(/\s+copy(?:\s+\d+)?$/i, '').trim() || base;
  for (let n = 1; n <= 100; n += 1) {
    const candidate = n === 1 ? `${root} copy` : `${root} copy ${n}`;
    const hit = await prisma.lead.findFirst({
      where: {
        isDeleted: { not: true },
        companyName: { equals: escapePrismaRegex(candidate), mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (!hit) return candidate;
  }
  return `${root} copy ${Date.now()}`;
}

function buildLeadImportPayload(row = {}, mapping = {}, { performedById } = {}) {
  const cleanMapped = (crmFieldKey) => {
    const column = mapping[crmFieldKey];
    if (!column || typeof column !== 'string') return null;
    const raw = row[column];
    if (raw === undefined || raw === null) return null;
    const s = stripNbsp(String(raw)).trim();
    return s === '' ? null : s;
  };

  const mappedHeaderNorm = (crmFieldKey) => {
    const column = mapping[crmFieldKey];
    if (!column || typeof column !== 'string') return null;
    return normalizeImportColumnHeader(column);
  };

  const valueIfHeaderIn = (crmFieldKey, allowedHeaders) => {
    const h = mappedHeaderNorm(crmFieldKey);
    if (!h || !allowedHeaders.has(h)) return null;
    return cleanMapped(crmFieldKey);
  };

  const directorName = cleanMapped('directorName');
  const contactPerson = cleanMapped('contactPerson') || directorName || null;
  const emailRaw = cleanMapped('email');
  const email = emailRaw ? emailRaw.toLowerCase() : null;
  const phone = cleanMapped('phone');
  // Prefer a real company name; never leave LEAD blank when contact/phone exist.
  const companyName =
    cleanMapped('companyName') ||
    contactPerson ||
    phone ||
    email ||
    null;

  const websiteRaw = cleanMapped('website');
  const website = websiteRaw && isLikelyWebAddress(websiteRaw) ? websiteRaw : null;

  const linkedInRaw = cleanMapped('linkedIn');
  const linkedIn =
    linkedInRaw && (isLikelyWebAddress(linkedInRaw) || linkedInRaw.toLowerCase().includes('linkedin.com'))
      ? linkedInRaw
      : null;

  const companyLinks = [website, linkedIn].filter(Boolean);
  const sectorVal = cleanMapped('industry');
  const servicesVal = cleanMapped('interestedNeeds');
  const expectedBusinessValue = valueIfHeaderIn('expectedBusinessValue', EBV_IMPORT_HEADERS);
  const campaignName = valueIfHeaderIn('campaignName', CAMPAIGN_IMPORT_HEADERS);
  const countryRaw = cleanMapped('country');
  const country = countryRaw || 'Cameroon';
  const importedDynamicOtherDetails = buildImportedDynamicOtherDetails(row, mapping);

  const sourceRaw = cleanMapped('source');
  const sourceIsResearchNote = isImportSourceResearchNote(sourceRaw);
  const mappedSource = sourceIsResearchNote
    ? 'Other'
    : normalizeImportSource(sourceRaw) ?? null;
  const sourceOther =
    !sourceIsResearchNote && mappedSource === 'Other'
      ? (() => {
          const trimmed = stripNbsp(sourceRaw).trim();
          if (!trimmed || trimmed.toLowerCase() === 'other') return null;
          return trimmed;
        })()
      : null;
  const notesFromSource = sourceIsResearchNote ? stripNbsp(sourceRaw).trim() : '';
  const existingNotes = cleanMapped('notes');
  const notes = [existingNotes, notesFromSource].filter(Boolean).join('\n\n') || null;

  return {
    companyName,
    contactPerson,
    directorName: directorName || null,
    directorSalutation: cleanMapped('directorSalutation'),
    email,
    phone,
    type: normalizeImportType(cleanMapped('type')) || 'Company',
    source: mappedSource,
    sourceOther,
    status: normalizeImportStatus(cleanMapped('status')) || 'New',
    priority: normalizeImportPriority(cleanMapped('priority') || ''),
    interestedNeeds: servicesVal,
    servicesNeeded: servicesVal,
    notes,
    expectedBusinessValue,
    industry: sectorVal,
    sector: sectorVal,
    companySize: cleanMapped('companySize'),
    teamName: cleanMapped('companySize'),
    website,
    linkedIn,
    companyLinks,
    location: cleanMapped('location'),
    designation: cleanMapped('designation'),
    city: cleanMapped('city'),
    country,
    state: cleanMapped('state'),
    latitude: (() => {
      const n = Number(cleanMapped('latitude'));
      return Number.isFinite(n) ? n : null;
    })(),
    longitude: (() => {
      const n = Number(cleanMapped('longitude'));
      return Number.isFinite(n) ? n : null;
    })(),
    campaignName,
    nextFollowUp: parseImportDateValue(cleanMapped('nextFollowUpDue')) || null,
    sourceWebsiteUrl: null,
    sourceLinkedInUrl: null,
    sourceEmail: null,
    referralName: null,
    otherDetails: importedDynamicOtherDetails,
    performedById,
  };
}

function summarizeLeadDuplicateMatch(existing, payload) {
  const matchedBy = [];
  if (payload?.email && existing?.email && equalsNormalizedText(payload.email, existing.email)) {
    matchedBy.push('Email');
  }
  if (
    payload?.companyName &&
    payload?.contactPerson &&
    existing?.companyName &&
    existing?.contactPerson &&
    equalsNormalizedText(payload.companyName, existing.companyName) &&
    equalsNormalizedText(payload.contactPerson, existing.contactPerson)
  ) {
    matchedBy.push('Company + Contact');
  }
  return matchedBy.length > 0 ? matchedBy : ['Duplicate lead'];
}

async function findExistingLeadImportDuplicate(payload) {
  const duplicateChecks = buildLeadImportDuplicateChecks(payload || {});
  if (!duplicateChecks.length) return null;

  const existing = await prisma.lead.findFirst({
    where: {
      isDeleted: { not: true },
      OR: duplicateChecks,
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      companyName: true,
      contactPerson: true,
      email: true,
      phone: true,
      designation: true,
      source: true,
      status: true,
      priority: true,
      industry: true,
      location: true,
      city: true,
      country: true,
      notes: true,
      otherDetails: true,
      createdAt: true,
      assignedToId: true,
      assignedToIds: true,
      assignedTo: {
        select: { id: true, name: true, email: true },
      },
    },
  });

  if (!existing) return null;

  return {
    existing,
    matchedBy: summarizeLeadDuplicateMatch(existing, payload),
  };
}

async function resolveAssignedToId(value) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) return null;

  if (isValidObjectId(normalized)) {
    const userById = await prisma.user.findUnique({
      where: { id: normalized },
      select: { id: true },
    });
    return userById?.id || null;
  }

  const lowered = normalized.toLowerCase();
  const userByIdentity = await prisma.user.findFirst({
    where: {
      OR: [
        { email: lowered },
        { name: normalized },
      ],
    },
    select: { id: true },
  });

  return userByIdentity?.id || null;
}

/**
 * Resolve a list of ids/emails/names to **deduped** ObjectIds, preserving
 * input order. Used by multi-assignee fields (`assignedToIds`).
 */
async function resolveAssignedToIds(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const id = await resolveAssignedToId(value);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Hydrate lead.assignedToUsers from `assignedToIds` (single query per page). */
async function attachAssignees(leads) {
  const isArray = Array.isArray(leads);
  const list = isArray ? leads : [leads];
  const allIds = new Set();
  for (const lead of list) {
    if (!lead) continue;
    const ids = Array.isArray(lead.assignedToIds) ? lead.assignedToIds : [];
    for (const id of ids) if (id) allIds.add(id);
    if (lead.assignedToId) allIds.add(lead.assignedToId);
  }
  if (allIds.size === 0) {
    for (const lead of list) if (lead) lead.assignedToUsers = lead.assignedToUsers || [];
    return isArray ? list : list[0];
  }
  const users = await prisma.user.findMany({
    where: { id: { in: Array.from(allIds) } },
    select: {
      id: true,
      name: true,
      firstName: true,
      lastName: true,
      email: true,
      avatar: true,
      orgUnitId: true,
    },
  });
  const decorated = await Promise.all(users.map((user) => decorateAssigneeUser(user)));
  const byId = new Map(decorated.map((u) => [u.id, u]));
  for (const lead of list) {
    if (!lead) continue;
    const ids = Array.isArray(lead.assignedToIds) && lead.assignedToIds.length
      ? lead.assignedToIds
      : (lead.assignedToId ? [lead.assignedToId] : []);
    lead.assignedToUsers = ids.map((id) => byId.get(id)).filter(Boolean);
    if (lead.assignedTo && byId.has(lead.assignedTo.id)) {
      lead.assignedTo = { ...lead.assignedTo, ...byId.get(lead.assignedTo.id) };
    }
  }
  return isArray ? list : list[0];
}

async function buildLeadListWhere(req, query = req?.query || {}) {
  const { status, source, assignedToId, search, type, priority, ids } = query;
  const baseFilters = {};
  if (status) baseFilters.status = status;
  if (source) {
    const normalizedSource = normalizeImportSource(source);
    if (normalizedSource) baseFilters.source = normalizedSource;
  }
  if (type) baseFilters.type = type;
  if (priority) baseFilters.priority = priority;
  if (assignedToId) {
    baseFilters.OR = [
      { assignedToId },
      { assignedToIds: { has: assignedToId } },
    ];
  }

  const andParts = [{ ...baseFilters }];

  if (ids) {
    const idList = Array.isArray(ids)
      ? ids.map((value) => String(value || '').trim()).filter((value) => isValidObjectId(value))
      : String(ids)
          .split(',')
          .map((value) => value.trim())
          .filter((value) => isValidObjectId(value));
    if (idList.length) {
      andParts.push({ id: { in: idList } });
    }
  }

  andParts.push({ isDeleted: { not: true } });
  const searchFilter = buildLeadDatabaseSearchFilter(search);
  if (searchFilter) {
    andParts.push(searchFilter);
  }
  if (!canViewAllLeads(req) && req.user?.id) {
    andParts.push(await applyMemberLeadScope({}, req));
  }

  const filteredParts = andParts.filter((part) => part && Object.keys(part).length > 0);
  let where =
    filteredParts.length === 0
      ? {}
      : filteredParts.length === 1
        ? filteredParts[0]
        : { AND: filteredParts };

  // Company switcher (x-org-unit-id): Super Admin viewing Comp B must not see Comp A leads.
  where = await mergeOrgCompanyListScope(where, req, {
    assignedToIdField: 'assignedToId',
    assignedToIdsField: 'assignedToIds',
    createdByField: 'createdBy',
  });
  return where;
}

function leadAssigneeIds(lead) {
  return [
    ...(Array.isArray(lead?.assignedToIds) ? lead.assignedToIds : []),
    ...(lead?.assignedToId ? [lead.assignedToId] : []),
  ]
    .map((id) => String(id || '').trim())
    .filter(Boolean);
}

/** Keep every current assignee and add the new people, so both can see the lead. */
async function addAssigneesToMatchingLeads(where, assigneeIds) {
  const leads = await prisma.lead.findMany({
    where,
    select: { id: true },
  });
  const ids = leads.map((lead) => String(lead.id || '').trim()).filter((id) => isValidObjectId(id));
  if (!ids.length || !assigneeIds.length) return;

  const assigneeOids = assigneeIds.map((id) => ({ $oid: id }));
  const chunkSize = 500;
  for (let index = 0; index < ids.length; index += chunkSize) {
    const chunk = ids.slice(index, index + chunkSize);
    try {
      const result = await prisma.$runCommandRaw({
        update: 'leads',
        updates: [
          {
            q: { _id: { $in: chunk.map((id) => ({ $oid: id })) } },
            u: [
              {
                $set: {
                  assignedToId: { $ifNull: ['$assignedToId', assigneeOids[0]] },
                  assignedToIds: {
                    $setUnion: [
                      { $cond: [{ $isArray: '$assignedToIds' }, '$assignedToIds', []] },
                      {
                        $cond: [
                          { $in: [{ $type: '$assignedToId' }, ['objectId', 'string']] },
                          ['$assignedToId'],
                          [],
                        ],
                      },
                      assigneeOids,
                    ],
                  },
                  updatedAt: { $date: new Date().toISOString() },
                },
              },
            ],
            multi: true,
          },
        ],
      });
      const writeErrors = Array.isArray(result?.writeErrors) ? result.writeErrors : [];
      if (result?.ok !== 1 || writeErrors.length || Number(result?.n || 0) === 0) {
        throw new Error(writeErrors[0]?.errmsg || 'Bulk assignee update did not match the selected leads');
      }
    } catch (error) {
      console.warn('[leads] bulk assignee update fell back to per-lead writes:', error?.message || error);
      const rows = await prisma.lead.findMany({
        where: { id: { in: chunk } },
        select: { id: true, assignedToId: true, assignedToIds: true },
      });
      await Promise.all(rows.map(async (lead) => {
        const current = [...new Set(leadAssigneeIds(lead))];
        const next = [...new Set([...current, ...assigneeIds])];
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            assignedToId: lead.assignedToId || next[0] || null,
            assignedToIds: next,
          },
        });
      }));
    }
  }
}

export const leadService = {
  async getAll(req) {
    // Do not soft-delete "duplicate" company rows on list. That merge made newly
    // created leads flash in the UI then vanish on the next refresh/poll.
    // mergeDuplicateLeadsByCompanyName is intentionally never called here.
    const slim = Boolean(env.LEADS_SLIM_ENABLED);
    const t0 = Date.now();
    const page = Math.max(Number.parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 500);
    const skip = (page - 1) * limit;
    const duplicatesOnly = ['1', 'true', 'yes'].includes(String(req.query.duplicates || '').trim().toLowerCase());
    const where = await buildLeadListWhere(req, req.query);

    const leadListInclude = {
      assignedTo: {
        select: { id: true, name: true, email: true, avatar: true },
      },
      client: {
        select: { id: true, companyName: true },
      },
    };

    let leads;
    let total;

    if (duplicatesOnly) {
      const slimRows = await prisma.lead.findMany({
        where,
        select: { id: true, companyName: true, createdAt: true, updatedAt: true },
        take: 8000,
      });
      const orderedIds = orderDuplicateLeadRows(slimRows);
      total = orderedIds.length;
      const pageIds = orderedIds.slice(skip, skip + limit);
      if (!pageIds.length) {
        leads = [];
      } else {
        const fetched = await prisma.lead.findMany({
          where: { id: { in: pageIds } },
          include: leadListInclude,
        });
        const byId = new Map(fetched.map((row) => [row.id, row]));
        leads = pageIds.map((id) => byId.get(id)).filter(Boolean);
      }
    } else {
      [leads, total] = await Promise.all([
        prisma.lead.findMany({
          where,
          skip,
          take: limit,
          include: leadListInclude,
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.lead.count({ where }),
      ]);
    }

    await attachAssignees(leads);
    // Slim: resolve createdBy user ids + buildAuditMeta locally — skip Activity last-updater
    // scan (dominated inf01 warm p95 ~300ms+ on limit 25; ~1s on default limit 100).
    let withAudit;
    if (slim) {
      const withCreators = await attachCreatedByUsersForLeads(leads);
      withAudit = withCreators.map((row) => ({
        ...row,
        auditMeta: buildAuditMeta(row),
      }));
    } else {
      withAudit = await prepareListWithAuditMeta(leads, ENTITY_TYPES.LEAD, {
        resolveLeadCreators: true,
      });
    }
    const payload = formatPaginationResponse(withAudit, page, limit, total);
    console.info(
      `[leads.list] slim=${slim ? 1 : 0} page=${page} limit=${limit} fetched=${withAudit.length} total=${total} totalMs=${Date.now() - t0}`,
    );
    return payload;
  },

  async getById(id, req = null) {
    const where = await buildLeadAccessWhere(id, req);

    const lead = await prisma.lead.findFirst({
      where,
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, avatar: true },
        },
        client: true,
        noteList: {
          include: {
            createdBy: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!lead) return null;
    await attachAssignees(lead);
    return attachAuditMetaToEntity(lead, ENTITY_TYPES.LEAD, { resolveLeadCreators: true });
  },

  async create(data, req = null) {
    const normalizeNullableString = (value) => {
      if (value === undefined || value === null) return null;
      const normalized = stripNbsp(value).trim();
      return normalized || null;
    };
    const normalizeRequiredLeadField = (value) => normalizeNullableString(value) || '';

    const rawCompanyLinkSources = Array.isArray(data.companyLinks)
      ? data.companyLinks.map((item) => stripNbsp(String(item)).trim()).filter(Boolean)
      : String(data.website || '')
          .split('\n')
          .map((item) => stripNbsp(item).trim())
          .filter(Boolean);

    const normalizedCompanyLinks = rawCompanyLinkSources.filter(isLikelyWebAddress);

    const normalizedContactPerson = normalizeNullableString(data.contactPerson) || normalizeNullableString(data.directorName);
    const normalizedDirectorSalutation = normalizeNullableString(data.directorSalutation);
    const normalizedIndustry = normalizeNullableString(data.industry) || normalizeNullableString(data.sector);
    const normalizedCompanySize = normalizeNullableString(data.companySize) || normalizeNullableString(data.teamName);
    const normalizedInterestedNeeds = normalizeNullableString(data.interestedNeeds) || normalizeNullableString(data.servicesNeeded);
    const normalizedNotes = normalizeNullableString(data.notes);
    const normalizedExpectedBusinessValue =
      normalizeBusinessValue(data.expectedBusinessValue) ||
      normalizeBusinessValue(data.notes) ||
      null;
    const resolvedAssignedToId = await resolveAssignedToId(data.assignedToId || data.assignedToName);
    const resolvedAssignedToIds = Array.isArray(data.assignedToIds)
      ? await resolveAssignedToIds(data.assignedToIds)
      : [];
    const normalizedOtherDetails = normalizeOtherDetails(data.otherDetails);
    const createFollowUpSchedule = buildFollowUpSchedulePayload(
      data,
      data.nextFollowUp || null,
    );
    const otherDetailsWithSchedule = createFollowUpSchedule
      ? mergeFollowUpScheduleIntoOtherDetails(normalizedOtherDetails || [], createFollowUpSchedule)
      : normalizedOtherDetails;

    // Map frontend fields to backend model
    const websiteInput = normalizeNullableString(data.website);
    const websiteClean = websiteInput && isLikelyWebAddress(websiteInput) ? websiteInput : null;
    const linkedInInput = normalizeNullableString(data.linkedIn);
    const linkedInClean =
      linkedInInput && (isLikelyWebAddress(linkedInInput) || linkedInInput.toLowerCase().includes('linkedin.com'))
        ? linkedInInput
        : null;

    const contactChannels = normalizeContactChannels(data);

    const companyName = normalizeRequiredLeadField(data.companyName);
    if (companyName && data.forceNew !== true) {
      const existing = await findLiveLeadByCompanyName(companyName);
      if (existing) {
        const hydrated = await prisma.lead.findUnique({
          where: { id: existing.id },
          include: {
            assignedTo: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        });
        if (hydrated) {
          await attachAssignees(hydrated);
          return hydrated;
        }
      }
    }

    const leadData = {
      companyName,
      contactPerson: normalizedContactPerson || null,
      directorName: normalizeNullableString(data.directorName) || null,
      directorSalutation: normalizedDirectorSalutation || null,
      email: normalizeRequiredLeadField(contactChannels.email),
      phone: contactChannels.phone,
      emails: contactChannels.emails,
      phones: contactChannels.phones,
      type: data.type || 'Company',
      source: normalizeLeadSourceValue(data.source),
      sourceOther:
        normalizeLeadSourceValue(data.source) === 'Other'
          ? normalizeNullableString(data.sourceOther)
          : null,
      status: data.status || 'New',
      priority: data.priority || 'Medium',
      interestedNeeds: normalizedInterestedNeeds || null,
      servicesNeeded: data.servicesNeeded || normalizedInterestedNeeds || null,
      notes: normalizedNotes || null,
      expectedBusinessValue: normalizedExpectedBusinessValue || null,
      // Extended company fields
      industry: normalizedIndustry || null,
      sector: data.sector || normalizedIndustry || null,
      companySize: normalizedCompanySize || null,
      teamName: data.teamName || normalizedCompanySize || null,
      website: websiteClean || (normalizedCompanyLinks.length ? normalizedCompanyLinks[0] : null),
      companyLinks: normalizedCompanyLinks,
      linkedIn: linkedInClean,
      location:
        normalizeNullableString(data.location) ||
        normalizeNullableString(data.searchLocation) ||
        [normalizeNullableString(data.city), normalizeNullableString(data.state), normalizeNullableString(data.country)]
          .filter(Boolean)
          .join(', ') ||
        null,
      // Extended contact fields
      designation: normalizeNullableString(data.designation),
      teamMemberDesignation: normalizeNullableString(data.teamMemberDesignation),
      teamMemberEmail: normalizeNullableString(data.teamMemberEmail),
      teamMemberPhone: normalizeNullableString(data.teamMemberPhone),
      country: normalizeNullableString(data.country),
      city: normalizeNullableString(data.city),
      // Smart-location autofill metadata (Nominatim) — all optional.
      state: normalizeNullableString(data.state),
      latitude: Number.isFinite(Number(data.latitude)) ? Number(data.latitude) : null,
      longitude: Number.isFinite(Number(data.longitude)) ? Number(data.longitude) : null,
      // Lead management fields
      campaignName: normalizeNullableString(data.campaignName),
      campaignLink: normalizeNullableString(data.campaignLink),
      referralName: normalizeNullableString(data.referralName),
      sourceWebsiteUrl: normalizeNullableString(data.sourceWebsiteUrl),
      sourceLinkedInUrl: normalizeNullableString(data.sourceLinkedInUrl),
      sourceEmail: normalizeNullableString(data.sourceEmail),
      otherDetails: otherDetailsWithSchedule,
      lastFollowUp: data.lastFollowUp ? new Date(data.lastFollowUp) : null,
      nextFollowUp: data.nextFollowUp ? new Date(data.nextFollowUp) : null,
      // Agreements & Terms — single primary document attached during onboarding.
      agreementsFileName: normalizeNullableString(data.agreementsFileName),
      agreementsFileUrl: normalizeNullableString(data.agreementsFileUrl),
      agreementsUploadedAt: data.agreementsUploadedAt
        ? new Date(data.agreementsUploadedAt)
        : (normalizeNullableString(data.agreementsFileUrl) ? new Date() : null),
      ...buildAgreementTermsCreateFields(data),
      // Relations
      assignedToId:
        resolvedAssignedToId ||
        resolvedAssignedToIds[0] ||
        (data.performedByRole === 'SUPER_ADMIN' && data.performedById ? data.performedById : null),
      assignedToIds: (() => {
        if (resolvedAssignedToIds.length > 0) {
          const out = [...resolvedAssignedToIds];
          if (resolvedAssignedToId && !out.includes(resolvedAssignedToId)) out.unshift(resolvedAssignedToId);
          return out;
        }
        if (resolvedAssignedToId) return [resolvedAssignedToId];
        if (data.performedByRole === 'SUPER_ADMIN' && data.performedById) return [String(data.performedById)];
        return [];
      })(),
      createdBy: data.performedById ? String(data.performedById) : null,
    };

    const writeOrgUnitId = req ? await resolveWriteOrgUnitId(req).catch(() => null) : null;
    if (writeOrgUnitId) leadData.orgUnitId = writeOrgUnitId;

    // Log the received data in JSON format
    dbLogger.logCreate('Lead', leadData);

    if (data.performedById && leadData.assignedToIds?.length) {
      for (const assigneeId of leadData.assignedToIds) {
        if (assigneeId) await assertCanAssignCrm(data.performedById, assigneeId, { req, modules: ['Leads'] });
      }
    }

    const lead = await prisma.lead.create({
      data: leadData,
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });

    await attachAssignees(lead);

    // Log the created lead
    dbLogger.logCreate('Lead', lead);

    // Create activity log
    if (data.performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: lead.id,
          performedById: data.performedById,
          action: 'Lead Created',
          description: `New lead "${lead.companyName}" was created`,
          metadata: {
            companyName: lead.companyName,
            contactPerson: lead.contactPerson,
            status: lead.status,
            source: lead.source,
          },
        });
      } catch (err) {
        console.error('Failed to create activity log:', err);
        // Don't throw - activity logging is non-critical
      }
    }

    queueAiEntryRecommendation({
      entityType: 'LEAD',
      entityId: lead.id,
      entityLabel: lead.companyName || 'Lead',
      snapshot: buildEntitySnapshot('LEAD', lead),
      recipientUserId: lead.assignedToId || data.performedById,
      actorUserId: data.performedById,
      trigger: 'create',
    });

    if (createFollowUpSchedule && data.nextFollowUp) {
      const meetType = String(createFollowUpSchedule.type || '').toLowerCase() === 'meet';
      if (meetType) {
        return persistMeetScheduleAndNotify(lead.id, lead, createFollowUpSchedule);
      }
      try {
        const whenLabel = formatFollowUpInTimezone(
          data.nextFollowUp,
          createFollowUpSchedule.timezone || 'UTC',
        );
        await sendLeadFollowUpContactNotifications({
          lead,
          schedule: createFollowUpSchedule,
          whenLabel,
          followUpNotes: createFollowUpSchedule.notes || data.statusRemark || null,
        });
      } catch (notifyErr) {
        console.error('Failed to send follow-up notification on create:', notifyErr);
      }
    }

    return lead;
  },

  async update(id, data, req = null) {
    // Get the current lead to track changes
    const currentLead = await prisma.lead.findFirst({
      where: buildLeadAccessWhere(id, req),
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!currentLead) {
      throw new Error('Lead not found');
    }

    // Map frontend fields to backend model
    const updateData = {};
    const normalizedCompanyLinks = Array.isArray(data.companyLinks)
      ? data.companyLinks
          .map((item) => stripNbsp(String(item)).trim())
          .filter(Boolean)
          .filter(isLikelyWebAddress)
      : undefined;
    const normalizedOtherDetails = data.otherDetails !== undefined ? normalizeOtherDetails(data.otherDetails) : undefined;
    const nextFollowUpIsoForSchedule =
      data.nextFollowUp !== undefined
        ? data.nextFollowUp || null
        : currentLead.nextFollowUp
          ? new Date(currentLead.nextFollowUp).toISOString()
          : null;
    const updateFollowUpSchedule = buildFollowUpSchedulePayload(data, nextFollowUpIsoForSchedule);
    let otherDetailsForUpdate = normalizedOtherDetails;
    if (updateFollowUpSchedule) {
      const baseOther =
        normalizedOtherDetails !== undefined
          ? normalizedOtherDetails
          : currentLead.otherDetails;
      otherDetailsForUpdate = mergeFollowUpScheduleIntoOtherDetails(
        Array.isArray(baseOther) ? baseOther : [],
        updateFollowUpSchedule,
      );
    }
    const resolvedAssignedToId =
      data.assignedToId !== undefined || data.assignedToName !== undefined
        ? await resolveAssignedToId(data.assignedToId || data.assignedToName)
        : undefined;
    const resolvedAssignedToIdsUpdate = Array.isArray(data.assignedToIds)
      ? await resolveAssignedToIds(data.assignedToIds)
      : undefined;
    
    if (data.companyName !== undefined) updateData.companyName = data.companyName || '';
    if (data.contactPerson !== undefined) updateData.contactPerson = data.contactPerson || '';
    if (data.directorName !== undefined) updateData.directorName = data.directorName || null;
    if (data.directorSalutation !== undefined) {
      const s = data.directorSalutation == null ? '' : String(data.directorSalutation).trim();
      updateData.directorSalutation = s || null;
    }
    if (data.contactPerson === undefined && data.directorName !== undefined) updateData.contactPerson = data.directorName || '';
    if (data.email !== undefined || data.emails !== undefined || data.phones !== undefined) {
      const contactChannels = normalizeContactChannels({
        email: data.email !== undefined ? data.email : currentLead.email,
        phone: data.phone !== undefined ? data.phone : currentLead.phone,
        emails: data.emails !== undefined ? data.emails : currentLead.emails,
        phones: data.phones !== undefined ? data.phones : currentLead.phones,
      });
      updateData.email = contactChannels.email || '';
      updateData.phone = contactChannels.phone;
      updateData.emails = contactChannels.emails;
      updateData.phones = contactChannels.phones;
    }
    if (data.type !== undefined) updateData.type = data.type;
    if (data.source !== undefined) {
      const s = data.source;
      updateData.source =
        s == null || s === '' ? null : normalizeLeadSourceValue(s);
      if (updateData.source !== 'Other') {
        updateData.sourceOther = null;
      }
    }
    if (data.sourceOther !== undefined) {
      updateData.sourceOther =
        (data.source !== undefined ? updateData.source : currentLead.source) === 'Other'
          ? (typeof data.sourceOther === 'string' ? data.sourceOther.trim() : '') || null
          : null;
    }
    if (data.status !== undefined) updateData.status = data.status;
    if (data.priority !== undefined) updateData.priority = data.priority;
    if (data.interestedNeeds !== undefined) updateData.interestedNeeds = data.interestedNeeds || null;
    if (data.servicesNeeded !== undefined) updateData.servicesNeeded = data.servicesNeeded || null;
    if (data.interestedNeeds === undefined && data.servicesNeeded !== undefined) updateData.interestedNeeds = data.servicesNeeded || null;
    if (data.notes !== undefined) updateData.notes = data.notes || null;
    if (data.expectedBusinessValue !== undefined) {
      updateData.expectedBusinessValue = normalizeBusinessValue(data.expectedBusinessValue);
    }
    // Extended company fields
    if (data.industry !== undefined) updateData.industry = data.industry || null;
    if (data.sector !== undefined) updateData.sector = data.sector || null;
    if (data.industry === undefined && data.sector !== undefined) updateData.industry = data.sector || null;
    if (data.companySize !== undefined) updateData.companySize = data.companySize || null;
    if (data.teamName !== undefined) updateData.teamName = data.teamName || null;
    if (data.companySize === undefined && data.teamName !== undefined) updateData.companySize = data.teamName || null;
    if (data.website !== undefined) updateData.website = data.website || null;
    if (normalizedCompanyLinks !== undefined) {
      updateData.companyLinks = normalizedCompanyLinks;
      if (data.website === undefined) {
        updateData.website = normalizedCompanyLinks.length ? normalizedCompanyLinks[0] : null;
      }
    }
    if (data.linkedIn !== undefined) updateData.linkedIn = data.linkedIn || null;
    if (data.location !== undefined || data.searchLocation !== undefined) {
      updateData.location =
        (data.location !== undefined ? data.location : null) ||
        (data.searchLocation !== undefined ? data.searchLocation : null) ||
        null;
    }
    // Extended contact fields
    if (data.designation !== undefined) updateData.designation = data.designation || null;
    if (data.teamMemberDesignation !== undefined) {
      updateData.teamMemberDesignation = data.teamMemberDesignation || null;
    }
    if (data.teamMemberEmail !== undefined) updateData.teamMemberEmail = data.teamMemberEmail || null;
    if (data.teamMemberPhone !== undefined) updateData.teamMemberPhone = data.teamMemberPhone || null;
    if (data.country !== undefined) updateData.country = data.country || null;
    if (data.city !== undefined) updateData.city = data.city || null;
    if (data.state !== undefined) updateData.state = data.state || null;
    if (data.latitude !== undefined) {
      const n = Number(data.latitude);
      updateData.latitude = Number.isFinite(n) ? n : null;
    }
    if (data.longitude !== undefined) {
      const n = Number(data.longitude);
      updateData.longitude = Number.isFinite(n) ? n : null;
    }
    // Lead management fields
    if (data.campaignName !== undefined) updateData.campaignName = data.campaignName || null;
    if (data.campaignLink !== undefined) updateData.campaignLink = data.campaignLink || null;
    if (data.referralName !== undefined) updateData.referralName = data.referralName || null;
    if (data.sourceWebsiteUrl !== undefined) updateData.sourceWebsiteUrl = data.sourceWebsiteUrl || null;
    if (data.sourceLinkedInUrl !== undefined) updateData.sourceLinkedInUrl = data.sourceLinkedInUrl || null;
    if (data.sourceEmail !== undefined) updateData.sourceEmail = data.sourceEmail || null;
    if (data.otherDetails !== undefined || updateFollowUpSchedule) {
      updateData.otherDetails = otherDetailsForUpdate;
    }
    if (data.lastFollowUp !== undefined) updateData.lastFollowUp = data.lastFollowUp ? new Date(data.lastFollowUp) : null;
    if (data.nextFollowUp !== undefined) updateData.nextFollowUp = data.nextFollowUp ? new Date(data.nextFollowUp) : null;
    if (data.lostReason !== undefined) updateData.lostReason = data.lostReason || null;
    // Agreements & Terms — only touch when the field was sent.
    if (data.agreementsFileName !== undefined) {
      updateData.agreementsFileName = data.agreementsFileName || null;
    }
    if (data.agreementsFileUrl !== undefined) {
      updateData.agreementsFileUrl = data.agreementsFileUrl || null;
      if (data.agreementsUploadedAt === undefined) {
        updateData.agreementsUploadedAt = data.agreementsFileUrl ? new Date() : null;
      }
    }
    if (data.agreementsUploadedAt !== undefined) {
      updateData.agreementsUploadedAt = data.agreementsUploadedAt
        ? new Date(data.agreementsUploadedAt)
        : null;
    }
    applyAgreementTermsUpdateFields(data, updateData);
    // Relations
    if (resolvedAssignedToIdsUpdate !== undefined) {
      // Multi-assignee: array drives both list + primary owner.
      const next = [...resolvedAssignedToIdsUpdate];
      const explicitPrimary = resolvedAssignedToId !== undefined ? resolvedAssignedToId : undefined;
      if (explicitPrimary && !next.includes(explicitPrimary)) next.unshift(explicitPrimary);
      updateData.assignedToIds = next;
      updateData.assignedToId = explicitPrimary ?? next[0] ?? null;
      stampLeadAssigneeVisibility({
        updateData,
        previous: currentLead,
        performerId: data.performedById || req?.user?.id,
        nextPrimaryId: updateData.assignedToId,
        nextIds: updateData.assignedToIds,
      });
    } else if (data.assignedToId !== undefined || data.assignedToName !== undefined) {
      // Single-assignee legacy path — mirror into the list so reads stay in sync.
      updateData.assignedToId = resolvedAssignedToId ?? null;
      stampLeadAssigneeVisibility({
        updateData,
        previous: currentLead,
        performerId: data.performedById || req?.user?.id,
        nextPrimaryId: updateData.assignedToId,
      });
    }
    if (data.convertedToClientId !== undefined) updateData.convertedToClientId = data.convertedToClientId || null;
    if (data.convertedToCandidateId !== undefined) updateData.convertedToCandidateId = data.convertedToCandidateId || null;
    if (data.convertedAt !== undefined) updateData.convertedAt = data.convertedAt ? new Date(data.convertedAt) : null;
    if (data.isDeleted === false) {
      updateData.isDeleted = false;
      updateData.deletedAt = null;
      updateData.deletedBy = null;
    }

    // Status → Converted without a linked client: create Client + link (same as POST /leads/:id/convert).
    if (data.status === 'Converted' && !currentLead.convertedToClientId) {
      const performedById = data.performedById || req?.user?.id || null;
      await assertCanDirectConvertLead(req, performedById);
      await this.convertToClient(id, {
        performedById,
        assignedToId: data.assignedToId !== undefined ? data.assignedToId : currentLead.assignedToId,
        companyName: data.companyName !== undefined ? data.companyName : currentLead.companyName || undefined,
        industry: data.industry !== undefined ? data.industry : currentLead.industry,
        website: data.website !== undefined ? data.website : currentLead.website,
        companySize:
          (data.teamName !== undefined ? data.teamName : null) ||
          (data.companySize !== undefined ? data.companySize : null) ||
          currentLead.teamName ||
          currentLead.companySize,
        linkedin: data.linkedIn !== undefined ? data.linkedIn : currentLead.linkedIn,
        location: data.location !== undefined ? data.location : currentLead.location,
        address:
          (data.location !== undefined ? data.location : null) ||
          currentLead.location ||
          (currentLead.city && currentLead.country ? `${currentLead.city}, ${currentLead.country}` : currentLead.city || currentLead.country) ||
          undefined,
        hiringLocations:
          currentLead.city && currentLead.country
            ? `${currentLead.city}, ${currentLead.country}`
            : currentLead.city || currentLead.country || undefined,
        priority: currentLead.priority
          ? `${String(currentLead.priority).charAt(0)}${String(currentLead.priority).slice(1).toLowerCase()}`
          : data.priority !== undefined
            ? `${String(data.priority).charAt(0)}${String(data.priority).slice(1).toLowerCase()}`
            : undefined,
        servicesNeeded:
          (data.servicesNeeded !== undefined ? data.servicesNeeded : null) ||
          (data.interestedNeeds !== undefined ? data.interestedNeeds : null) ||
          currentLead.servicesNeeded ||
          currentLead.interestedNeeds,
        expectedBusinessValue:
          (data.expectedBusinessValue !== undefined ? data.expectedBusinessValue : null) ||
          currentLead.expectedBusinessValue ||
          currentLead.notes,
        directorName:
          data.directorName !== undefined ? data.directorName : currentLead.directorName,
        contactPerson:
          data.contactPerson !== undefined ? data.contactPerson : currentLead.contactPerson,
        directorSalutation:
          data.directorSalutation !== undefined ? data.directorSalutation : currentLead.directorSalutation,
        email: data.email !== undefined ? data.email : currentLead.email,
        phone: data.phone !== undefined ? data.phone : currentLead.phone,
        emails: data.emails !== undefined ? data.emails : currentLead.emails,
        phones: data.phones !== undefined ? data.phones : currentLead.phones,
        otherDetails: data.otherDetails !== undefined ? data.otherDetails : currentLead.otherDetails,
        teamMemberDesignation:
          data.teamMemberDesignation !== undefined
            ? data.teamMemberDesignation
            : currentLead.teamMemberDesignation,
        teamMemberEmail:
          data.teamMemberEmail !== undefined ? data.teamMemberEmail : currentLead.teamMemberEmail,
        teamMemberPhone:
          data.teamMemberPhone !== undefined ? data.teamMemberPhone : currentLead.teamMemberPhone,
      });
      delete updateData.status;
      delete updateData.convertedToClientId;
      delete updateData.convertedAt;
    }

    if (Object.keys(updateData).length === 0) {
      const refreshed = await prisma.lead.findFirst({
        where: buildLeadAccessWhere(id, req),
        include: {
          assignedTo: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
      });
      if (!refreshed) {
        throw new Error('Lead not found');
      }
      await attachAssignees(refreshed);
      return refreshed;
    }

    // Log the update data in JSON format
    dbLogger.logUpdate('Lead', id, updateData);

    if (data.performedById) {
      const nextAssignees = updateData.assignedToIds?.length
        ? updateData.assignedToIds
        : updateData.assignedToId
          ? [updateData.assignedToId]
          : [];
      const addedAssignees = newlyAddedAssigneeIds(
        currentLeadAssigneeIds(currentLead),
        nextAssignees,
      );
      for (const assigneeId of addedAssignees) {
        await assertCanAssignCrm(data.performedById, assigneeId, { req, modules: ['Leads'] });
      }
    }

    const updated = await prisma.lead.update({
      where: { id },
      data: updateData,
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });

    await attachAssignees(updated);

    // Log the updated lead
    dbLogger.logUpdate('Lead', id, updated);

    if (
      data.assignedToId !== undefined &&
      data.assignedToId &&
      data.assignedToId !== currentLead.assignedToId &&
      updated.assignedTo?.email
    ) {
      try {
        const assignedBy = data.performedById
          ? await prisma.user.findUnique({
              where: { id: data.performedById },
              select: { name: true },
            })
          : null;

        await sendLeadAssignmentEmail({
          toEmail: updated.assignedTo.email,
          assigneeName: updated.assignedTo.name,
          leadCompanyName: updated.companyName,
          contactPerson: updated.contactPerson,
          leadEmail: updated.email,
          leadPhone: updated.phone,
          leadStatus: updated.status,
          leadPriority: updated.priority,
          assignedByName: assignedBy?.name || null,
          senderUserId: data.performedById,
        });

        await createAlertNotification(data.assignedToId, 'lead.assigned', {
          category: 'LEAD',
          title: 'Lead assigned to you',
          description: `${updated.companyName || 'A lead'} was assigned to you${
            assignedBy?.name ? ` by ${assignedBy.name}` : ''
          }.`,
          actionLabel: 'Open lead',
          actionPath: `/leads?leadId=${id}`,
          entityType: 'LEAD',
          entityId: id,
        });
      } catch (emailError) {
        console.error('Failed to send lead assignment email:', emailError);
      }
    }

    if (data.status && data.status !== currentLead.status && updated.assignedToId) {
      try {
        const performer = data.performedById
          ? await prisma.user.findUnique({
              where: { id: data.performedById },
              select: { name: true, firstName: true, lastName: true, email: true },
            })
          : null;
        const performerName = personName(performer);
        if (data.status === 'Lost') {
          await notifyLeadMarkedLost({
            lead: updated,
            lostReason: data.lostReason || updated.lostReason,
            performedById: data.performedById,
            performedByName: performerName,
          });
        } else if (data.status !== 'Converted') {
          await notifyLeadStatusChanged({
            lead: updated,
            previousStatus: currentLead.status,
            newStatus: data.status,
            performedById: data.performedById,
            performedByName: performerName,
          });
        }
      } catch (alertErr) {
        console.warn('[lead.update] lifecycle alert failed:', alertErr?.message || alertErr);
      }
    }

    // Create activity log for significant changes
    if (data.performedById) {
      try {
        const changes = [];
        if (data.status && data.status !== currentLead.status) {
          changes.push(`Status changed from "${currentLead.status}" to "${data.status}"`);
        }
        if (data.assignedToId && data.assignedToId !== currentLead.assignedToId) {
          const newAssignee = await prisma.user.findUnique({
            where: { id: data.assignedToId },
            select: { name: true },
          });
          changes.push(`Assigned to ${newAssignee?.name || 'new user'}`);
        }
        if (data.priority && data.priority !== currentLead.priority) {
          changes.push(`Priority changed to "${data.priority}"`);
        }
        if (data.nextFollowUp) {
          const followUpDate = new Date(data.nextFollowUp);
          const formattedDate = followUpDate.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });

          // Extract follow-up details from statusRemark if available
          let followUpDescription = `Follow-up scheduled for ${formattedDate}`;
          let followUpType = 'Follow-up';
          let followUpNotes = '';

          if (data.statusRemark && data.statusRemark.includes('Follow-up scheduled:')) {
            // statusRemark example:
            // Follow-up scheduled: Call on 2026-03-15 at 14:30. Some notes...
            const remark = data.statusRemark.replace('Follow-up scheduled: ', '');
            followUpDescription = remark;

            // Try to parse type and notes from remark (best-effort)
            const onIndex = remark.indexOf(' on ');
            if (onIndex > 0) {
              followUpType = remark.substring(0, onIndex);
            }
            const notesIndex = remark.indexOf('. ');
            if (notesIndex > 0 && notesIndex + 2 < remark.length) {
              followUpNotes = remark.substring(notesIndex + 2);
            }
          }

          changes.push(followUpDescription);

          // Non-meet: notify lead contact via email. Online meeting invites use persistMeetScheduleAndNotify.
          const resolvedType = String(
            updateFollowUpSchedule?.type || followUpType || 'Follow-up',
          ).trim();
          const resolvedTypeLower = resolvedType.toLowerCase();
          const isOnlineMeet =
            resolvedTypeLower === 'meet' || resolvedTypeLower === 'online meeting';
          if (!isOnlineMeet) {
            try {
              const tz = updateFollowUpSchedule?.timezone || 'UTC';
              const whenLabel = updateFollowUpSchedule
                ? formatFollowUpInTimezone(data.nextFollowUp, tz)
                : formattedDate;
              await sendLeadFollowUpContactNotifications({
                lead: currentLead,
                schedule: updateFollowUpSchedule || {
                  type: resolvedType,
                  notes: followUpNotes || null,
                },
                whenLabel,
                followUpNotes: followUpNotes || data.statusRemark || null,
              });
            } catch (emailError) {
              console.error('Failed to send follow-up notification:', emailError);
            }
          }
        }
        if (data.lostReason) {
          changes.push(`Marked as Lost: ${data.lostReason}`);
        }
        if (data.statusRemark) {
          changes.push(`Remark: ${data.statusRemark}`);
        }

        const baseMetadata = {
          changes: Object.keys(updateData),
          previousStatus: currentLead.status,
          newStatus: data.status || currentLead.status,
          statusRemark: data.statusRemark || null,
        };

        if (changes.length > 0) {
          await activityService.logLeadActivity({
            entityId: id,
            performedById: data.performedById,
            action: 'Lead Updated',
            description: changes.join(', '),
            metadata: baseMetadata,
          });
        } else {
          // General update
          await activityService.logLeadActivity({
            entityId: id,
            performedById: data.performedById,
            action: 'Lead Updated',
            description: data.statusRemark
              ? `Lead "${updated.companyName}" was updated. Remark: ${data.statusRemark}`
              : `Lead "${updated.companyName}" was updated`,
            metadata: baseMetadata,
          });
        }
      } catch (err) {
        console.error('Failed to create activity log:', err);
        // Don't throw - activity logging is non-critical
      }
    }

    queueAiEntryRecommendation({
      entityType: 'LEAD',
      entityId: updated.id,
      entityLabel: updated.companyName || 'Lead',
      snapshot: buildEntitySnapshot('LEAD', updated),
      recipientUserId: updated.assignedToId || data.performedById || req?.user?.id,
      actorUserId: data.performedById || req?.user?.id,
      trigger: 'update',
    });

    if (updateFollowUpSchedule && data.nextFollowUp) {
      return persistMeetScheduleAndNotify(updated.id, updated, updateFollowUpSchedule);
    }

    return updated;
  },

  /** Best image URL from lead uploads (newest first) — reused as client logo after conversion so jobs show the same art. */
  inferLogoUrlFromLeadFiles(files) {
    if (!Array.isArray(files) || !files.length) return null;
    const imgExt = /\.(png|jpe?g|gif|webp|svg)$/i;
    const sorted = [...files].sort(
      (a, b) => new Date(b.uploadDate || b.createdAt || 0) - new Date(a.uploadDate || a.createdAt || 0)
    );
    for (const f of sorted) {
      const url = String(f.fileUrl || '').trim();
      const name = String(f.fileName || '');
      if (!/^https?:\/\//i.test(url)) continue;
      if (
        imgExt.test(name) ||
        /\/image\/upload|res\.cloudinary\.com[^/]*\/image\//i.test(url) ||
        /\.s3[.-][^/]*amazonaws\.com\/.+\.(png|jpe?g|gif|webp)($|[?#])/i.test(url)
      ) {
        return url;
      }
    }
    return null;
  },

  async convertToClient(id, clientData) {
    const lead = await prisma.lead.findUnique({
      where: { id },
      include: {
        files: {
          orderBy: { uploadDate: 'desc' },
          select: { fileName: true, fileUrl: true, uploadDate: true, createdAt: true },
        },
      },
    });
    if (!lead) {
      throw new Error('Lead not found');
    }

    if (lead.convertedToClientId) {
      const linkedClient = await prisma.client.findFirst({
        where: { id: lead.convertedToClientId, isDeleted: { not: true } },
        select: { id: true, companyName: true },
      });
      if (linkedClient) {
        throw makeLeadConversionError(
          `This lead was already converted to client "${linkedClient.companyName}".`,
          'LEAD_ALREADY_CONVERTED',
          { clientId: linkedClient.id, clientName: linkedClient.companyName },
        );
      }
    }

    const targetCompanyName = String(
      clientData.companyName || lead.companyName || lead.contactPerson || '',
    ).trim();

    const duplicateClient = await findDuplicateClientByCompanyName(targetCompanyName);
    if (duplicateClient) {
      throw makeLeadConversionError(
        `A client named "${duplicateClient.companyName}" already exists. This lead cannot be converted again.`,
        'CLIENT_ALREADY_EXISTS',
        { clientId: duplicateClient.id, clientName: duplicateClient.companyName },
      );
    }

    // Log the lead data to see what we're working with
    console.log('\n=== LEAD DATA BEING CONVERTED ===');
    console.log(JSON.stringify({
      id: lead.id,
      companyName: lead.companyName,
      industry: lead.industry,
      companySize: lead.companySize,
      teamName: lead.teamName,
      website: lead.website,
      linkedIn: lead.linkedIn,
      location: lead.location,
      city: lead.city,
      country: lead.country,
      designation: lead.designation,
      contactPerson: lead.contactPerson,
      email: lead.email,
      phone: lead.phone,
      priority: lead.priority,
      servicesNeeded: lead.servicesNeeded,
      interestedNeeds: lead.interestedNeeds,
      expectedBusinessValue: lead.expectedBusinessValue,
      notes: lead.notes,
      nextFollowUp: lead.nextFollowUp,
    }, null, 2));

    // Owner for RBAC client lists: lead assignee, else explicit payload, else the user who converts
    // (unassigned leads would otherwise create clients with no assignee — Sales would not see them.)
    const resolvedAssignedToId =
      clientData.assignedToId ||
      lead.assignedToId ||
      clientData.performedById ||
      null;

    // Map all lead fields to client
    const leadInferredLogo =
      typeof clientData.logo === 'string' && clientData.logo.trim()
        ? clientData.logo.trim()
        : this.inferLogoUrlFromLeadFiles(lead.files || []);

    const contactChannels = normalizeContactChannels({
      email: clientData.email || lead.email,
      phone: clientData.phone || lead.phone,
      emails: clientData.emails || lead.emails,
      phones: clientData.phones || lead.phones,
    });

    const agreementSource = { ...lead, ...clientData };
    const locationParts = [
      clientData.city || lead.city,
      clientData.state || lead.state,
      clientData.country || lead.country,
    ].filter(Boolean);

    const directorName = resolveDirectorNameFromLeadContext(clientData, lead);
    const directorSalutation = resolveDirectorSalutationFromLeadContext(clientData, lead);
    const mergedOtherDetails = mergeDirectorIntoOtherDetails(
      Array.isArray(clientData.otherDetails)
        ? clientData.otherDetails
        : Array.isArray(lead.otherDetails)
          ? lead.otherDetails
          : [],
      {
        directorSalutation,
        directorName,
      },
    );

    const clientCreateData = {
      companyName: String(clientData.companyName || lead.companyName || lead.contactPerson || 'Client').trim() || 'Client',
      industry: clientData.industry || lead.industry,
      website: clientData.website || lead.website,
      logo: leadInferredLogo || null,
      status: 'ACTIVE',
      leadStatus: 'Active',
      assignedToId: resolvedAssignedToId,
      createdById: clientData.performedById || null,
      location:
        clientData.location ||
        lead.location ||
        locationParts.join(', ') ||
        lead.city ||
        lead.country ||
        null,
      address:
        clientData.address ||
        lead.location ||
        (lead.city && lead.country ? `${lead.city}, ${lead.country}` : lead.city || lead.country || null),
      companySize: clientData.companySize || lead.teamName || lead.companySize || null,
      teamMemberDesignation:
        clientData.teamMemberDesignation || lead.teamMemberDesignation || null,
      teamMemberEmail: clientData.teamMemberEmail || lead.teamMemberEmail || null,
      teamMemberPhone: clientData.teamMemberPhone || lead.teamMemberPhone || null,
      linkedin: clientData.linkedin || lead.linkedIn || null,
      hiringLocations:
        clientData.hiringLocations ||
        (locationParts.length ? locationParts.join(', ') : lead.city || lead.country || null),
      timezone: clientData.timezone || null,
      clientSince: new Date(),
      priority:
        clientData.priority ||
        (lead.priority ? lead.priority.charAt(0) + lead.priority.slice(1).toLowerCase() : null),
      servicesNeeded: clientData.servicesNeeded || lead.servicesNeeded || lead.interestedNeeds || null,
      expectedBusinessValue:
        clientData.expectedBusinessValue || lead.expectedBusinessValue || lead.notes || null,
      sla: clientData.sla || null,
      nextFollowUpDue: clientData.nextFollowUpDue
        ? new Date(clientData.nextFollowUpDue)
        : lead.nextFollowUp || null,
      city: clientData.city || lead.city || null,
      state: clientData.state || lead.state || null,
      country: clientData.country || lead.country || null,
      latitude: Number.isFinite(Number(clientData.latitude ?? lead.latitude))
        ? Number(clientData.latitude ?? lead.latitude)
        : undefined,
      longitude: Number.isFinite(Number(clientData.longitude ?? lead.longitude))
        ? Number(clientData.longitude ?? lead.longitude)
        : undefined,
      directorSalutation: directorSalutation || null,
      emails: contactChannels.emails,
      phones: contactChannels.phones,
      otherDetails: mergedOtherDetails,
      agreementsFileName: clientData.agreementsFileName || lead.agreementsFileName || null,
      agreementsFileUrl: clientData.agreementsFileUrl || lead.agreementsFileUrl || null,
      agreementsUploadedAt: clientData.agreementsUploadedAt
        ? new Date(clientData.agreementsUploadedAt)
        : lead.agreementsUploadedAt || null,
      ...buildAgreementTermsCreateFields(agreementSource),
    };

    // Log the client data being created
    console.log('\n=== CLIENT DATA BEING CREATED ===');
    console.log(JSON.stringify(clientCreateData, null, 2));

    let client = await findLiveClientByCompanyName(clientCreateData.companyName);
    if (client) {
      console.log(
        `Lead convert: reusing existing client ${client.id} for "${clientCreateData.companyName}"`,
      );
    } else {
      client = await prisma.client.create({
        data: clientCreateData,
      });
    }

    // Log the created client
    console.log('\n=== CREATED CLIENT ===');
    console.log(JSON.stringify({
      id: client.id,
      companyName: client.companyName,
      industry: client.industry,
      companySize: client.companySize,
      servicesNeeded: client.servicesNeeded,
      expectedBusinessValue: client.expectedBusinessValue,
      website: client.website,
      linkedin: client.linkedin,
      location: client.location,
      hiringLocations: client.hiringLocations,
      timezone: client.timezone,
      priority: client.priority,
      sla: client.sla,
    }, null, 2));

    await prisma.lead.update({
      where: { id },
      data: {
        status: 'Converted',
        convertedToClientId: client.id,
        convertedAt: new Date(),
      },
    });

    // Create a primary director Contact so the client drawer can show the director name.
    const contactPersonName = directorName;
    const contactEmail = String(clientData.email || lead.email || '').trim().toLowerCase();
    const contactPhone = clientData.phone || lead.phone || null;

    if (contactPersonName) {
      try {
        const nameParts = contactPersonName.split(/\s+/).filter(Boolean);
        const firstName = nameParts[0] || contactPersonName;
        const lastName = nameParts.slice(1).join(' ') || '';
        const resolvedEmail = contactEmail || undefined;

        await contactService.create(
          {
            salutation: directorSalutation || null,
            firstName,
            lastName,
            email: resolvedEmail,
            phone: contactPhone,
            companyId: client.id,
            designation: 'Director',
            location:
              locationParts.length
                ? locationParts.join(', ')
                : lead.city || lead.country || lead.location || null,
            linkedinUrl: lead.linkedIn || null,
            contactType: 'CLIENT',
            status: 'ACTIVE',
            ownerId: resolvedAssignedToId || null,
          },
          clientData.performedById,
        );
      } catch (error) {
        // If contact already exists (email unique constraint), log but don't fail
        console.error('Failed to create contact from lead:', error.message);
      }
    }

    dbLogger.logUpdate('Lead', id, { status: 'Converted', convertedToClientId: client.id });

    // Create activity log
    if (clientData.performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: id,
          performedById: clientData.performedById,
          action: 'Lead Converted to Client',
          description: `Lead "${lead.companyName}" was converted to client "${client.companyName}"`,
          metadata: {
            clientId: client.id,
            clientName: client.companyName,
          },
        });
      } catch (err) {
        console.error('Failed to create activity log:', err);
      }
    }

    try {
      const performer = clientData.performedById
        ? await prisma.user.findUnique({
            where: { id: clientData.performedById },
            select: { name: true, firstName: true, lastName: true, email: true },
          })
        : null;
      await notifyLeadConvertedToClient({
        lead,
        client,
        performedById: clientData.performedById,
        performedByName: personName(performer),
      });
    } catch (alertErr) {
      console.warn('[lead.convertToClient] alert failed:', alertErr?.message || alertErr);
    }

    return client;
  },

  /**
   * Merge a duplicate lead into a primary lead.
   * Moves notes, files, and activities; fills blank primary fields from the duplicate;
   * soft-deletes the duplicate (Recycle Bin). Strips trailing " copy" / " copy N" from
   * the kept company name when both names normalize to the same company.
   */
  async mergeLeads(primaryId, duplicateId, performedById, req = null, fieldChoices = {}) {
    if (!primaryId || !duplicateId) {
      throw new Error('primaryId and duplicateId are required');
    }
    if (primaryId === duplicateId) {
      throw new Error('Cannot merge a lead with itself');
    }

    const [primaryWhere, duplicateWhere] = await Promise.all([
      buildLeadAccessWhere(primaryId, req),
      buildLeadAccessWhere(duplicateId, req),
    ]);
    const [primary, duplicate] = await Promise.all([
      prisma.lead.findFirst({ where: { ...primaryWhere, isDeleted: { not: true } } }),
      prisma.lead.findFirst({ where: { ...duplicateWhere, isDeleted: { not: true } } }),
    ]);

    if (!primary || !duplicate) {
      throw new Error('One or both leads not found');
    }

    if (duplicate.convertedToClientId && !primary.convertedToClientId) {
      const err = new Error(
        'The selected duplicate is already converted to a client. Keep that lead as primary, then merge again.',
      );
      err.statusCode = 400;
      throw err;
    }

    await reassignLeadOwnedRecords(duplicate.id, primary.id);

    const choices = fieldChoices && typeof fieldChoices === 'object' ? fieldChoices : {};
    const cleanedPrimaryName = stripLeadCopySuffix(primary.companyName) || primary.companyName;
    const cleanedDuplicateName = stripLeadCopySuffix(duplicate.companyName) || duplicate.companyName;
    let companyName;
    if (choices.companyName === 'duplicate') {
      companyName = cleanedDuplicateName || duplicate.companyName;
    } else if (choices.companyName === 'primary') {
      companyName = cleanedPrimaryName || primary.companyName;
    } else {
      companyName =
        preferredCompanyDisplayName([cleanedPrimaryName, cleanedDuplicateName]) ||
        cleanedPrimaryName ||
        primary.companyName;
    }

    const emails = mergeLeadStringLists(primary.emails, duplicate.emails);
    const phones = mergeLeadStringLists(primary.phones, duplicate.phones);
    const assignedToIds = [
      ...new Set(
        [
          ...(Array.isArray(primary.assignedToIds) ? primary.assignedToIds : []),
          ...(Array.isArray(duplicate.assignedToIds) ? duplicate.assignedToIds : []),
          primary.assignedToId,
          duplicate.assignedToId,
        ].filter(Boolean),
      ),
    ];

    const primaryNotes = String(primary.notes || '').trim();
    const duplicateNotes = String(duplicate.notes || '').trim();
    let notes = pickLeadMergeScalar(primary.notes, duplicate.notes, choices.notes);
    if (!choices.notes && primaryNotes && duplicateNotes && primaryNotes !== duplicateNotes) {
      notes = `${primaryNotes}\n\n--- Merged from duplicate ---\n${duplicateNotes}`;
    }

    const updateData = {
      companyName,
      contactPerson: pickLeadMergeScalar(primary.contactPerson, duplicate.contactPerson, choices.contactPerson),
      contactName: pickLeadMergeScalar(primary.contactName, duplicate.contactName, choices.contactName),
      directorName: pickLeadMergeScalar(primary.directorName, duplicate.directorName, choices.directorName),
      email: pickLeadMergeScalar(primary.email, duplicate.email, choices.email),
      phone: pickLeadMergeScalar(primary.phone, duplicate.phone, choices.phone),
      emails: emails.length ? emails : primary.emails,
      phones: phones.length ? phones : primary.phones,
      status: pickLeadMergeScalar(primary.status, duplicate.status, choices.status),
      priority: pickLeadMergeScalar(primary.priority, duplicate.priority, choices.priority),
      source: pickLeadMergeScalar(primary.source, duplicate.source, choices.source),
      type: pickLeadMergeScalar(primary.type, duplicate.type, choices.type),
      industry: pickLeadMergeScalar(primary.industry, duplicate.industry, choices.industry),
      website: pickLeadMergeScalar(primary.website, duplicate.website, choices.website),
      location: pickLeadMergeScalar(primary.location, duplicate.location, choices.location),
      city: pickLeadMergeScalar(primary.city, duplicate.city, choices.city),
      country: pickLeadMergeScalar(primary.country, duplicate.country, choices.country),
      interestedNeeds: pickLeadMergeScalar(primary.interestedNeeds, duplicate.interestedNeeds, choices.interestedNeeds),
      servicesNeeded: pickLeadMergeScalar(primary.servicesNeeded, duplicate.servicesNeeded, choices.servicesNeeded),
      notes,
      assignedToId: primary.assignedToId || duplicate.assignedToId || null,
      assignedToIds,
      convertedToClientId: primary.convertedToClientId || duplicate.convertedToClientId || null,
      convertedAt: primary.convertedAt || duplicate.convertedAt || null,
    };

    const merged = await prisma.lead.update({
      where: { id: primary.id },
      data: updateData,
      include: {
        assignedTo: { select: { id: true, name: true, email: true, avatar: true } },
      },
    });

    await prisma.lead.update({
      where: { id: duplicate.id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: performedById || null,
      },
    });

    if (performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: primary.id,
          performedById,
          action: 'Lead Merged',
          description: `Merged duplicate lead "${duplicate.companyName}" into "${merged.companyName}"`,
          metadata: {
            primaryId: primary.id,
            duplicateId: duplicate.id,
            duplicateCompanyName: duplicate.companyName,
          },
        });
      } catch (err) {
        console.error('Failed to create lead merge activity log:', err);
      }
    }

    dbLogger.logUpdate('Lead', primary.id, {
      mergedFrom: duplicate.id,
      companyName: merged.companyName,
    });

    return {
      message: 'Leads merged successfully',
      primary: merged,
      duplicateId: duplicate.id,
    };
  },

  async bulkUpdate(payload, req) {
    const {
      leadIds = [],
      selectAllMatching = false,
      filters = {},
      status,
      assignedToId,
      assignedToIds,
      assignMode = 'add',
    } = payload || {};

    let where;
    if (selectAllMatching) {
      where = await buildLeadListWhere(req, filters || {});
    } else {
      const cleanLeadIds = (Array.isArray(leadIds) ? leadIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => isValidObjectId(id));
      if (!cleanLeadIds.length) {
        const err = new Error('No leads selected for bulk update');
        err.statusCode = 400;
        throw err;
      }
      where = await buildLeadListWhere(req, { ids: cleanLeadIds });
    }

    const matchedCount = await prisma.lead.count({ where });
    if (matchedCount === 0) {
      return { updatedCount: 0, matchedCount: 0 };
    }

    const rawAssignees = [
      ...(Array.isArray(assignedToIds) ? assignedToIds : []),
      ...(assignedToId ? [assignedToId] : []),
    ]
      .map((id) => String(id || '').trim())
      .filter((id) => isValidObjectId(id));
    const uniqueAssignees = [...new Set(rawAssignees)];

    if (status === 'Converted') {
      const isHead = req?.user?.id ? await isDepartmentHeadUser(req.user.id) : false;
      const isSuperAdmin = Boolean(
        req?.userWithPermissions?.isSuperAdmin ||
          String(req?.user?.role || '').toUpperCase().includes('SUPER'),
      );
      if (!isHead && !isSuperAdmin) {
        const err = new Error('Bulk convert requires department head access. Submit conversion requests instead.');
        err.statusCode = 403;
        throw err;
      }
      await assertCanDirectConvertLead(req, req?.user?.id);
    }

    if (uniqueAssignees.length) {
      for (const targetUserId of uniqueAssignees) {
        await assertCanAssignCrm(req.user.id, targetUserId, { req, modules: ['Leads'] });
      }
      // Bulk assign always adds. A later assignment to another person keeps the first person.
      await addAssigneesToMatchingLeads(where, uniqueAssignees);
    }

    if (status === 'Converted') {
      const leadsToConvert = await prisma.lead.findMany({
        where,
        select: { id: true, convertedToClientId: true, assignedToId: true },
      });
      let convertedCount = 0;
      for (const lead of leadsToConvert) {
        if (lead.convertedToClientId) {
          convertedCount += 1;
          continue;
        }
        await this.convertToClient(lead.id, {
          performedById: req?.user?.id || null,
          assignedToId: uniqueAssignees[0] || lead.assignedToId,
        });
        convertedCount += 1;
      }

      try {
        dbLogger.logUpdate('Lead', 'bulk', {
          action: 'updateMany',
          detail: `bulkUpdate convert count=${convertedCount} selectAllMatching=${Boolean(selectAllMatching)} assignMode=${assignMode} assignees=${uniqueAssignees.length}`,
        });
      } catch (error) {
        console.warn('[leads] bulk convert log failed:', error?.message || error);
      }

      return {
        updatedCount: convertedCount,
        matchedCount,
        assignedToIds: uniqueAssignees,
        assignMode,
        status,
      };
    }

    if (status) {
      await prisma.lead.updateMany({
        where,
        data: { status },
      });
    }

    try {
      dbLogger.logUpdate('Lead', 'bulk', {
        action: 'updateMany',
        detail: `bulkUpdate count=${matchedCount} selectAllMatching=${Boolean(selectAllMatching)} assignMode=${assignMode} assignees=${uniqueAssignees.length} status=${status || '-'}`,
      });
    } catch (error) {
      console.warn('[leads] bulk update log failed:', error?.message || error);
    }

    return {
      updatedCount: matchedCount,
      matchedCount,
      assignedToIds: uniqueAssignees,
      assignMode,
      status: status || null,
    };
  },

  async bulkDelete(payload, performedById, req) {
    const { leadIds = [], selectAllMatching = false, filters = {} } = payload || {};
    let where;
    if (selectAllMatching) {
      where = await buildLeadListWhere(req, filters || {});
    } else {
      const cleanLeadIds = (Array.isArray(leadIds) ? leadIds : [])
        .map((id) => String(id || '').trim())
        .filter((id) => isValidObjectId(id));
      if (!cleanLeadIds.length) {
        const err = new Error('No leads selected for bulk delete');
        err.statusCode = 400;
        throw err;
      }
      where = await buildLeadListWhere(req, { ids: cleanLeadIds });
    }

    const res = await prisma.lead.updateMany({
      where,
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: performedById || null,
      },
    });
    return { deletedCount: res.count || 0 };
  },

  async delete(id, performedById, req = null) {
    // Soft delete — flips isDeleted=true and stamps deletedAt/deletedBy so the row
    // shows up on the Recycle Bin page and can be restored.
    const lead = await prisma.lead.findFirst({
      where: await buildLeadAccessWhere(id, req),
    });
    if (!lead) {
      throw new Error('Lead not found');
    }

    await prisma.lead.update({
      where: { id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: performedById || null,
      },
    });

    // Create activity log
    if (performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: id,
          performedById,
          action: 'Lead Deleted',
          description: `Lead "${lead.companyName}" was moved to Recycle Bin`,
          metadata: {
            companyName: lead.companyName,
            contactPerson: lead.contactPerson,
            softDelete: true,
          },
        });
      } catch (err) {
        console.error('Failed to create activity log:', err);
      }
    }

    return { message: 'Lead moved to Recycle Bin' };
  },

  /**
   * Recycle Bin — list soft-deleted leads (newest first).
   * Scope mirrors getAll: assignees see only their own deleted records, admins see all.
   */
  async listTrash(req) {
    const page = Math.max(Number.parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '50'), 10) || 50, 1), 500);
    const skip = (page - 1) * limit;

    const andParts = [{ isDeleted: true }];
    if (!canViewAllLeads(req) && req.user?.id) {
      const scope = await applyMemberLeadScope({}, req);
      andParts.push({
        OR: [...(scope.OR || []), { deletedBy: req.user.id }],
      });
    }
    let where = { AND: andParts };
    where = await mergeOrgCompanyListScope(where, req, {
      assignedToIdField: 'assignedToId',
      assignedToIdsField: 'assignedToIds',
      createdByField: 'createdBy',
    });

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        skip,
        take: limit,
        orderBy: { deletedAt: 'desc' },
        include: {
          assignedTo: { select: { id: true, name: true, email: true, avatar: true } },
        },
      }),
      prisma.lead.count({ where }),
    ]);
    await attachAssignees(leads);
    const withAudit = await prepareListWithAuditMeta(leads, ENTITY_TYPES.LEAD, {
      resolveLeadCreators: true,
    });
    return formatPaginationResponse(withAudit, page, limit, total);
  },

  /** Recycle Bin — restore a soft-deleted lead. */
  async restore(id, performedById, req = null) {
    const lead = await prisma.lead.findFirst({
      where: { id, isDeleted: true },
    });
    if (!lead) {
      throw new Error('Deleted lead not found');
    }
    await prisma.lead.update({
      where: { id },
      data: { isDeleted: false, deletedAt: null, deletedBy: null },
    });
    if (performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: id,
          performedById,
          action: 'Lead Restored',
          description: `Lead "${lead.companyName}" was restored from the Recycle Bin`,
          metadata: { companyName: lead.companyName },
        });
      } catch (err) {
        console.error('Failed to create activity log:', err);
      }
    }
    return { message: 'Lead restored' };
  },

  /** Recycle Bin — permanently delete a soft-deleted lead. */
  /**
   * Bulk permanent-delete (Recycle Bin → Delete forever). Sequential so each lead's
   * transactional cleanup is isolated.
   */
  async bulkPurge(ids, performedById, req = null) {
    const unique = Array.from(new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean)));
    if (!unique.length) {
      return { success: 0, failed: 0, failures: [] };
    }
    let success = 0;
    const failures = [];
    for (const leadId of unique) {
      try {
        await this.purge(leadId, performedById, req);
        success += 1;
      } catch (err) {
        failures.push({ id: leadId, message: err?.message || 'Failed to purge lead' });
      }
    }
    return { success, failed: failures.length, failures };
  },

  async purge(id, performedById, req = null) {
    const lead = await prisma.lead.findFirst({
      where: { id, isDeleted: true },
    });
    if (!lead) {
      throw new Error('Deleted lead not found');
    }
    await prisma.lead.delete({ where: { id } });
    if (performedById) {
      try {
        await activityService.logLeadActivity({
          entityId: id,
          performedById,
          action: 'Lead Purged',
          description: `Lead "${lead.companyName}" was permanently deleted`,
          metadata: { companyName: lead.companyName },
        });
      } catch (err) {
        console.error('Failed to create activity log:', err);
      }
    }
    return { message: 'Lead permanently deleted' };
  },

  async checkCreateDuplicate({ email, phone, companyName, contactPerson } = {}) {
    const payload = {
      email: email ? String(email).trim().toLowerCase() : null,
      phone: phone ? String(phone).trim() : null,
      companyName: companyName ? String(companyName).trim() : null,
      contactPerson: contactPerson ? String(contactPerson).trim() : null,
    };

    const duplicate = await findExistingLeadImportDuplicate(payload);
    if (!duplicate?.existing) {
      return { duplicate: false };
    }

    return {
      duplicate: true,
      leadId: duplicate.existing.id,
      matchedBy: duplicate.matchedBy,
      existing: {
        id: duplicate.existing.id,
        companyName: duplicate.existing.companyName,
        contactPerson: duplicate.existing.contactPerson,
        email: duplicate.existing.email,
        phone: duplicate.existing.phone,
        ownerName: duplicate.existing.assignedTo?.name || null,
        createdAt: duplicate.existing.createdAt,
      },
    };
  },

  async checkImportDuplicates({ rows = [], mapping = {} }) {
    const rawColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
    assertLeadImportUsesSystemTemplate(rawColumns);
    const mappedColumns = Object.values(mapping).filter((c) => typeof c === 'string' && c.trim());
    const meaningfulColumns = [
      ...new Set([
        ...filterMeaningfulImportColumns(rawColumns, rows),
        ...mappedColumns,
      ]),
    ];
    const importRows = slimImportRows(rows, meaningfulColumns);
    const duplicates = [];

    for (let index = 0; index < importRows.length; index += 1) {
      const row = importRows[index] || {};
      const payload = buildLeadImportPayload(row, mapping, {});
      const duplicate = await findExistingLeadImportDuplicate(payload);
      if (!duplicate?.existing) continue;

      duplicates.push({
        rowIndex: index + 1,
        matchedBy: duplicate.matchedBy,
        imported: buildLeadImportComparisonSnapshot(payload),
        existing: {
          id: duplicate.existing.id,
          ...buildLeadImportComparisonSnapshot(duplicate.existing),
        },
      });
    }

    return {
      totalRows: importRows.length,
      duplicateCount: duplicates.length,
      duplicates,
      compareFields: LEAD_IMPORT_DUPLICATE_COMPARE_FIELDS,
    };
  },

  async importLeads({ rows = [], mapping = {}, duplicateRule = 'skip', performedById, performedByRole }, req = null) {
    const rawColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
    assertLeadImportUsesSystemTemplate(rawColumns);
    const mappedColumns = Object.values(mapping).filter((c) => typeof c === 'string' && c.trim());
    const meaningfulColumns = [
      ...new Set([
        ...filterMeaningfulImportColumns(rawColumns, rows),
        ...mappedColumns,
      ]),
    ];
    const importRows = slimImportRows(rows, meaningfulColumns);

    const results = {
      total: importRows.length,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    };

    for (let index = 0; index < importRows.length; index += 1) {
      const row = importRows[index] || {};
      const payload = buildLeadImportPayload(row, mapping, { performedById });

      try {
        const duplicate = await findExistingLeadImportDuplicate(payload);
        const existing = duplicate?.existing || null;

        if (existing && duplicateRule === 'skip') {
          results.skipped += 1;
          continue;
        }

        if (req) {
          req._bypassLeadScope = true;
        }

        if (existing && duplicateRule === 'update') {
          const existingAssigneeIds = Array.isArray(existing.assignedToIds)
            ? existing.assignedToIds
            : [];
          const nextAssigneeIds = [
            ...new Set(
              [...existingAssigneeIds, existing.assignedToId, performedById]
                .map((id) => String(id || '').trim())
                .filter(Boolean),
            ),
          ];
          await this.update(
            existing.id,
            buildLeadImportUpdatePayload({
              ...payload,
              isDeleted: false,
              assignedToId: existing.assignedToId || performedById,
              assignedToIds: nextAssigneeIds,
              otherDetails: mergeLeadImportOtherDetails(existing.otherDetails, payload.otherDetails),
            }),
            req,
          );
          results.updated += 1;
          continue;
        }

        const createPayload =
          existing && duplicateRule === 'create'
            ? {
                ...payload,
                companyName: await uniqueLeadCopyName(
                  payload.companyName,
                  existing.companyName || existing.contactPerson || payload.companyName || 'Lead',
                ),
              }
            : payload;

        const importerIds = performedById ? [performedById] : [];
        const nextAssignedToIds =
          Array.isArray(createPayload.assignedToIds) && createPayload.assignedToIds.length
            ? [...new Set([...createPayload.assignedToIds, ...importerIds])]
            : importerIds;

        await this.create(
          {
            ...createPayload,
            performedByRole,
            performedById,
            assignedToId: createPayload.assignedToId || performedById,
            assignedToIds: nextAssignedToIds,
          },
          req,
        );
        results.created += 1;
      } catch (error) {
        results.failed += 1;
        results.errors.push(`Row ${index + 1}: ${error.message}`);
      }
    }

    return results;
  },

  async getActivities(leadId, viewerUserId = null) {
    let where = {
      entityType: 'LEAD',
      entityId: leadId,
    };

    if (viewerUserId) {
      where = await appendEntityActivityVisibilityToWhere(where, viewerUserId);
    }

    const activities = await prisma.activity.findMany({
      where,
      include: {
        performedBy: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return activities;
  },

  /**
   * Mark the currently scheduled follow-up / meet as done with a completion remark.
   * Clears nextFollowUp, sets lastFollowUp to completion time, and removes the stored schedule.
   */
  async completeFollowUp(id, data = {}) {
    const remarkText = String(data.remark || '').trim();
    if (!remarkText) {
      const err = new Error('Remark is required to complete the follow-up');
      err.statusCode = 400;
      throw err;
    }

    const currentLead = await prisma.lead.findUnique({
      where: { id },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!currentLead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    if (!currentLead.nextFollowUp) {
      const err = new Error('No scheduled follow-up to complete');
      err.statusCode = 400;
      throw err;
    }

    const schedule = readFollowUpScheduleFromOtherDetails(currentLead.otherDetails);
    const completedAt = new Date();
    const previousNext = currentLead.nextFollowUp;
    const clearedOtherDetails = mergeFollowUpScheduleIntoOtherDetails(
      Array.isArray(currentLead.otherDetails) ? currentLead.otherDetails : [],
      null,
    );

    const updated = await prisma.lead.update({
      where: { id },
      data: {
        lastFollowUp: completedAt,
        nextFollowUp: null,
        otherDetails: clearedOtherDetails,
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, avatar: true },
        },
      },
    });

    if (data.performedById) {
      try {
        const typeLabel = String(schedule?.type || 'Meet').trim() || 'Meet';
        await activityService.logLeadActivity({
          entityId: id,
          performedById: data.performedById,
          action: 'Follow-up Completed',
          description: `${typeLabel} marked as done. Remark: ${remarkText}`,
          metadata: {
            remark: remarkText,
            completedAt: completedAt.toISOString(),
            scheduledAt:
              previousNext instanceof Date
                ? previousNext.toISOString()
                : previousNext
                  ? new Date(previousNext).toISOString()
                  : null,
            type: typeLabel,
            status: 'completed',
          },
        });
      } catch (err) {
        console.error('Failed to log follow-up completion:', err);
      }
    }

    await attachAssignees(updated);
    return updated;
  },
};
