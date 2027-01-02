import {
  prisma,
  getActiveTenantDbName,
  getDefaultPrismaClient,
  getJobPortalPrismaClient,
} from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { mergeDuplicateClientsByCompanyName, markClientRecruitmentEnabledFromJob } from '../client/client.service.js';
import { getPaginationParams, formatPaginationResponse } from '../../utils/pagination.js';
import { dbLogger } from '../../utils/db-logger.js';
import activityService from '../../services/activityService.js';
import { sendJobAssignmentEmail, sendJobClosedEmail } from '../../services/emailService.js';
import { createAlertNotification } from '../setting/alert-dispatch.service.js';
import { notifyJobClosed, personName } from '../setting/alert-notify.helpers.js';
import { buildSuperAdminOwnerScope, mergeWhereWithScope, isSuperAdminUser } from '../../utils/superAdminScope.js';
import { canViewAllAssignments, canViewAllJobs } from '../../utils/permissionScope.js';
import {
  applyOrgCompanyAssigneeWhere,
  decorateAssigneeUser,
  formatUserDisplayName,
  getRequestOrgScope,
  isOrgCompanyScoped,
  isOrgHeadPurpose,
  resolveWriteOrgUnitId,
} from '../../services/orgListScope.service.js';
import { hqPlatformUserEmailNotClause } from '../../utils/hqPlatformUser.js';
import { transferIdentityKey } from '../org/orgTransferIdentity.js';
import { findWorkspaceClient } from '../setting/workspace-client.service.js';
import {
  appendParticipantIds,
  buildInitialParticipantIds,
  buildJobVisibilityOr,
  stampVisibilityOnAssigneeChange,
} from '../../services/memberVisibility.service.js';
import { assertCanAssignCrm } from '../../services/crmAssignmentScope.service.js';
import {
  buildTokenAndSearchWhere,
  compareRelevanceThenDate,
  scoreFieldRelevance,
} from '../../utils/quickSearch.js';
import {
  isMissingRequiredCandidateError,
  pruneOrphanedCandidateLinks,
} from '../../utils/pruneOrphanedCandidateLinks.js';
import {
  getDefaultPipelineTemplate,
  applyOrgPipelineTemplateToEmptyJobs,
  resolveJobStatusEnumFromLabel,
} from '../setting/recruitmentMode.service.js';
import { assertCanCreateJob } from '../setting/planAccess.service.js';
import {
  checkJobPublishAllowance,
  buildJobPublishQuotaError,
  resolveJobPublishCharge,
} from './jobPublishQuota.service.js';
import {
  normalizeApplicationFormSchema,
  schemaFromLegacyQuestions,
  defaultApplicationFormSchema,
} from '../../utils/applicationFormSchema.js';
import {
  USER_BRIEF_SELECT,
  prepareListWithAuditMeta,
  attachAuditMetaToEntity,
} from '../../utils/listAuditMeta.js';
import { ENTITY_TYPES } from '../../services/activityService.js';
import {
  jobPublicApplyService,
  buildApplyUrlFromToken,
} from './jobPublicApply.service.js';
import { upsertPortalJobDocument } from '../../utils/portalJobRawSync.util.js';
import { preScreenAssessmentService } from '../pre-screen-assessment/assessment.service.js';
import {
  queueAiEntryRecommendation,
  buildEntitySnapshot,
} from '../../services/aiEntryRecommendation.service.js';
import { tjdSyncService } from './tenant-job-directory/tjd.sync.service.js';

/** Cap ranked search window — score in memory, then page. Keep small for typing latency. */
const JOB_SEARCH_RANK_WINDOW = Math.min(
  400,
  Math.max(80, Number(process.env.JOB_SEARCH_RANK_WINDOW || 200) || 200),
);

/** Fast typed-search: title / client / location / skills only (no long JD body). */
function buildJobListSearchWhere(search) {
  return buildTokenAndSearchWhere(search, (escaped, rawToken) => [
    { title: { contains: escaped, mode: 'insensitive' } },
    { location: { contains: escaped, mode: 'insensitive' } },
    { country: { contains: escaped, mode: 'insensitive' } },
    { state: { contains: escaped, mode: 'insensitive' } },
    { city: { contains: escaped, mode: 'insensitive' } },
    { department: { contains: escaped, mode: 'insensitive' } },
    { jobCategory: { contains: escaped, mode: 'insensitive' } },
    { workMode: { contains: escaped, mode: 'insensitive' } },
    { jobLocationType: { contains: escaped, mode: 'insensitive' } },
    { priority: { contains: escaped, mode: 'insensitive' } },
    { nationality: { contains: escaped, mode: 'insensitive' } },
    { experienceRequired: { contains: escaped, mode: 'insensitive' } },
    { skills: { hasSome: [rawToken] } },
    { preferredSkills: { hasSome: [rawToken] } },
    { client: { companyName: { contains: escaped, mode: 'insensitive' } } },
  ]);
}

function scoreJobRowForSearch(search, row) {
  return scoreFieldRelevance(search, {
    primary: row?.title,
    secondary: [row?.client?.companyName, ...(Array.isArray(row?.skills) ? row.skills : [])],
    tertiary: [
      row?.location,
      row?.city,
      row?.country,
      row?.state,
      row?.department,
      row?.jobCategory,
      row?.workMode,
      row?.jobLocationType,
      row?.priority,
      row?.nationality,
    ],
  });
}

async function loadRankedJobPage(scopedWhere, search, { skip, limit }) {
  const take = Math.min(JOB_SEARCH_RANK_WINDOW, Math.max(skip + limit * 8, limit * 10, 80));
  const [candidates, total] = await Promise.all([
    prisma.job.findMany({
      where: scopedWhere,
      select: {
        id: true,
        title: true,
        location: true,
        city: true,
        country: true,
        state: true,
        department: true,
        jobCategory: true,
        workMode: true,
        jobLocationType: true,
        priority: true,
        nationality: true,
        skills: true,
        updatedAt: true,
        createdAt: true,
        client: { select: { companyName: true } },
      },
      // Prefer title hits in the candidate window via two cheap queries merged below.
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take,
    }),
    prisma.job.count({ where: scopedWhere }),
  ]);

  // Pull an extra title-focused slice so older exact title matches are not buried
  // behind recently-updated rows outside the recency window.
  const titleClause = buildTokenAndSearchWhere(search, (escaped) => [
    { title: { contains: escaped, mode: 'insensitive' } },
  ]);
  const titleHits = titleClause
    ? await prisma.job.findMany({
        where: { AND: [scopedWhere, titleClause] },
        select: {
          id: true,
          title: true,
          location: true,
          city: true,
          country: true,
          state: true,
          department: true,
          jobCategory: true,
          workMode: true,
          jobLocationType: true,
          priority: true,
          nationality: true,
          skills: true,
          updatedAt: true,
          createdAt: true,
          client: { select: { companyName: true } },
        },
        take: Math.min(100, skip + limit * 5),
        orderBy: [{ updatedAt: 'desc' }],
      })
    : [];

  const byId = new Map();
  for (const row of [...titleHits, ...candidates]) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }

  const ranked = [...byId.values()]
    .map((row) => ({
      id: row.id,
      score: scoreJobRowForSearch(search, row),
      updatedAt: row.updatedAt,
      createdAt: row.createdAt,
    }))
    .sort((a, b) =>
      compareRelevanceThenDate(a.score, b.score, a.updatedAt || a.createdAt, b.updatedAt || b.createdAt),
    );

  const pageIds = ranked.slice(skip, skip + limit).map((row) => row.id);
  return { pageIds, total };
}
async function enrichJobWithApplyLink(job) {
  if (!job?.id) return job;
  // Always go through ensureApplyToken so shared/legacy duplicate tokens are reissued.
  const token = await jobPublicApplyService.ensureApplyTokenForJob(job.id);
  const applyUrl = token
    ? buildApplyUrlFromToken(token, undefined, job.tenantDbName || getActiveTenantDbName())
    : null;
  return {
    ...job,
    applyLinkToken: token,
    applyUrl,
    applicationFormSchema:
      job.applicationFormSchema ||
      (job.applicationFormEnabled
        ? jobPublicApplyService.resolveJobFormSchema(job)
        : null),
  };
}

async function enrichJobWithAssessments(job) {
  if (!job?.id) return enrichJobWithApplyLink(job);
  await decorateJobAssignedTo(job);
  const enriched = await enrichJobWithApplyLink(job);
  const links = await preScreenAssessmentService.getJobLinks(job.id).catch(() => []);
  return { ...enriched, preScreenAssessments: links };
}

function resolveApplicationFormSchemaFromPayload(data) {
  if (data.applicationFormSchema) {
    return normalizeApplicationFormSchema(data.applicationFormSchema);
  }
  if (data.applicationFormEnabled && Array.isArray(data.applicationFormQuestions)?.length) {
    return schemaFromLegacyQuestions(data.applicationFormQuestions);
  }
  return data.applicationFormEnabled ? defaultApplicationFormSchema() : null;
}

async function resolveOwnCompanyClientId() {
  try {
    const workspace = await findWorkspaceClient();
    return workspace?.id ? String(workspace.id) : null;
  } catch {
    return null;
  }
}

function ownCompanyJobClause(ownCompanyClientId) {
  return ownCompanyClientId ? { clientId: ownCompanyClientId } : null;
}

/** HQ / tenant workspace jobs — not mixed into a selected organization. */
function ownCompanyJobsVisible(scope, ownCompanyClientId) {
  if (!ownCompanyClientId || isOrgCompanyScoped(scope)) return null;
  return ownCompanyJobClause(ownCompanyClientId);
}

function uniqueJobIdsKeepOldest(rows) {
  try {
    const seen = new Set();
    const ids = [];
    const sorted = [...rows].sort(
      (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
    );
    for (const row of sorted) {
      const key = transferIdentityKey('jobs', row);
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      ids.push(row.id);
    }
    return ids;
  } catch (error) {
    console.error('[jobs] unique keep-oldest failed', error);
    return (rows || []).map((row) => row.id).filter(Boolean);
  }
}

/** Cap for all-companies identity dedupe window — never load every job id into Node. */
const JOB_LIST_UNIQUE_MAX_K = Math.min(
  10_000,
  Math.max(200, Number(process.env.JOB_LIST_UNIQUE_MAX_K || 2500) || 2500),
);

async function uniqueJobIdsForAllCompanies(where, { skip = 0, limit = 50 } = {}) {
  const pageWindow = Math.max(1, Number(skip) + Number(limit));
  const take = Math.min(JOB_LIST_UNIQUE_MAX_K, Math.max(pageWindow, pageWindow * 2));
  try {
    const rows = await prisma.job.findMany({
      where,
      select: {
        id: true,
        title: true,
        clientId: true,
        location: true,
        city: true,
        department: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take,
    });
    const seen = new Set();
    const kept = [];
    // Prefer newest-first for list UX; still drop transfer-identity duplicates in-window.
    for (const row of rows) {
      const key = transferIdentityKey('jobs', row);
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      kept.push(row);
    }
    const ids = kept.map((row) => row.id).filter(Boolean);
    const capped = ids.length >= take;
    return { ids, capped, take };
  } catch (error) {
    console.error('[jobs] unique all-companies list failed, using bounded id list', error);
    const rows = await prisma.job.findMany({
      where,
      select: { id: true },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take,
    });
    return { ids: rows.map((row) => row.id), capped: rows.length >= take, take };
  }
}

/** Own-company jobs stay on tenant-wide lists, not inside one organization. */
async function mergeJobOrgScope(where, req, ownCompanyClientId) {
  const orgWhere = await applyOrgCompanyAssigneeWhere(req, {
    assignedToIdField: 'assignedToId',
    createdByField: 'createdById',
    extraHasField: 'supportingRecruiters',
  });
  if (!orgWhere) return where;
  const scope = await getRequestOrgScope(req);
  const ownCompany = ownCompanyJobsVisible(scope, ownCompanyClientId);
  return mergeWhereWithScope(where, ownCompany ? { OR: [orgWhere, ownCompany] } : orgWhere);
}

/** First `getAll` per tenant awaits a one-time pipeline repair (empty / legacy → org template). */
const orgPipelineRepairPromiseByTenant = new Map();

async function ensureOrgPipelineTemplateRepairOnce() {
  const tenantDbName = getActiveTenantDbName();
  if (!tenantDbName) return;
  if (!orgPipelineRepairPromiseByTenant.has(tenantDbName)) {
    orgPipelineRepairPromiseByTenant.set(
      tenantDbName,
      (async () => {
        try {
          await applyOrgPipelineTemplateToEmptyJobs();
        } catch (error) {
          console.warn('[job.service] org pipeline repair skipped:', error?.message || error);
        }
      })()
    );
  }
  await orgPipelineRepairPromiseByTenant.get(tenantDbName);
}

// Helper function to get color for pipeline stage
function getStageColor(stageName) {
  const colorMap = {
    'Applied': '#3b82f6',
    'Screening': '#8b5cf6',
    'Screened': '#8b5cf6',
    'Technical Interview': '#f59e0b',
    'Interview': '#f59e0b',
    'HR Interview': '#10b981',
    'Offer': '#10b981',
    'Hired': '#059669',
    'Joined': '#0ea5e9',
  };
  return colorMap[stageName] || '#6b7280';
}

function mapStageToMatchStatus(stage) {
  const normalizedStage = String(stage || '').toLowerCase();

  if (normalizedStage.includes('shortlist')) return 'SHORTLISTED';
  if (normalizedStage.includes('reject')) return 'REJECTED';

  return 'REVIEWED';
}

function normalizeSalaryCurrencyCode(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  // Keep informal custom codes (e.g. CFA) as saved — display uses currencySymbol.
  if (/^[A-Z]{2,5}$/.test(upper)) return upper;
  const lower = trimmed.toLowerCase();
  if (lower.includes('cfa')) return 'XAF';
  if (lower.includes('rupee') || lower.includes('₹')) return 'INR';
  if (lower.includes('dollar') || lower.includes('$') || lower.includes('usd')) return 'USD';
  if (lower.includes('euro') || lower.includes('€') || lower.includes('eur')) return 'EUR';
  if (lower.includes('pound') || lower.includes('£') || lower.includes('gbp')) return 'GBP';
  if (lower.includes('aed')) return 'AED';
  if (lower.includes('sgd')) return 'SGD';
  if (lower.includes('aud')) return 'AUD';
  if (lower.includes('cad')) return 'CAD';
  if (lower.includes('jpy') || lower.includes('yen')) return 'JPY';
  return undefined;
}

function normalizeSalaryData(salary) {
  if (!salary || typeof salary !== 'object') return salary;

  const normalized = { ...salary };

  const toNum = (v) => {
    if (v === undefined || v === null || v === '') return undefined;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    // Strip thousands separators so "100,000" does not become 100.
    const cleaned = String(v).trim().replace(/,/g, '');
    const kMatch = cleaned.match(/^([\d.]+)\s*k$/i);
    if (kMatch) {
      const n = Number(kMatch[1]) * 1000;
      return Number.isFinite(n) ? Math.round(n) : undefined;
    }
    const n = Number(cleaned.replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : undefined;
  };

  const minNum = toNum(normalized.min);
  const maxNum = toNum(normalized.max);
  if (minNum !== undefined) normalized.min = minNum;
  else delete normalized.min;
  if (maxNum !== undefined) normalized.max = maxNum;
  else delete normalized.max;

  if (normalized.amount !== undefined && normalized.amount !== null && normalized.amount !== '') {
    normalized.amount = String(normalized.amount).trim();
  } else {
    delete normalized.amount;
  }

  const currencyCode = normalizeSalaryCurrencyCode(normalized.currency);
  if (currencyCode) normalized.currency = currencyCode;
  else delete normalized.currency;

  const currencySymbol = String(
    normalized.currencySymbol || normalized.symbol || '',
  )
    .trim()
    .slice(0, 8);
  if (currencySymbol) normalized.currencySymbol = currencySymbol;
  else {
    delete normalized.currencySymbol;
    delete normalized.symbol;
  }

  if (normalized.type != null && String(normalized.type).trim() === '') delete normalized.type;

  return Object.keys(normalized).length ? normalized : null;
}

/**
 * Resolved client row (logo included) — portal listings use client.logo when no job-specific image URL exists.
 */
async function loadClientMirrorForPortalSync(job) {
  const clientId = job?.clientId;
  if (!clientId) return null;
  return prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, companyName: true, industry: true, logo: true, location: true },
  });
}

function resolvePortalSyncTenantDbName(job, payload = {}) {
  return (
    getActiveTenantDbName() ||
    String(job?.tenantDbName || '').trim() ||
    String(payload?.tenantDbName || '').trim() ||
    'default'
  );
}

function asStringList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || '').trim()).filter(Boolean);
}

function escapeHtmlText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Standard JD headings rewritten from structured CRM fields (not "Additional JD sections"). */
const COMPOSE_KNOWN_SECTION_HEADINGS = [
  /^key responsibilities$/i,
  /^responsibilities$/i,
  /^role & responsibilities$/i,
  /^preferred education/i,
  /^preferred qualifications?$/i,
  /^qualifications/i,
  /^candidate requirements?$/i,
  /^compensation(?:\s*&\s*benefits)?$/i,
  /^benefits$/i,
  /^skills$/i,
  /^key skills$/i,
  /^required skills$/i,
  /^overview$/i,
  /^job summary$/i,
  /^about the role$/i,
];

/**
 * Keep recruiter "Additional JD sections" when we recompose description HTML
 * from structured fields (otherwise custom h2/h3 blocks were wiped on every save).
 * Frontend historically wrote Additional JD as <h2>; job title is also <h2>.
 */
function extractAdditionalDescriptionSectionsHtml(html, jobTitle = '', overview = '') {
  const source = String(html || '')
    .replace(/&amp;nbsp;/gi, ' ')
    .replace(/&amp;amp;/gi, '&amp;')
    .trim();
  if (!source) return '';
  const parts = source.split(/(?=<h[1-3][^>]*>)/i);
  if (parts.length <= 1) return '';
  const titleNorm = String(jobTitle || '')
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase();
  const overviewNorm = String(overview || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;nbsp;|&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const kept = [];
  const seenHeadings = new Set();
  let sawFirstHeading = false;
  for (const part of parts) {
    const headingMatch = part.match(/^<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/i);
    if (!headingMatch) continue;
    const headingText = String(headingMatch[2] || '')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!headingText) continue;
    const headingNorm = headingText.toLowerCase();
    const isFirstHeading = !sawFirstHeading;
    sawFirstHeading = true;
    // Skip only the leading job-title h2. Later headings can reuse the same
    // title text as an Additional JD section and must be preserved.
    if (isFirstHeading && titleNorm && headingNorm === titleNorm) continue;
    const isKnown = COMPOSE_KNOWN_SECTION_HEADINGS.some((pattern) => pattern.test(headingText));
    if (isKnown) continue;
    if (seenHeadings.has(headingNorm)) continue;
    // Normalize preserved extras to h3 so apply parsing treats them as JD sections.
    const body = part.replace(/^<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>/i, '').trim();
    if (!body) continue;
    const bodyNorm = body
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;nbsp;|&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    // Drop duplicated full-JD blobs re-appended under the job title heading.
    if (titleNorm && headingNorm === titleNorm) {
      const duplicatesOverview =
        overviewNorm.length >= 80 && bodyNorm.startsWith(overviewNorm.slice(0, 80));
      const looksLikeWholeJdDump =
        /\bkey responsibilities\b/i.test(bodyNorm) &&
        (/\brequirements\b/i.test(bodyNorm) ||
          /\bdepartment\s*:/i.test(bodyNorm) ||
          /\bposition\s*:/i.test(bodyNorm));
      if (duplicatesOverview || looksLikeWholeJdDump) continue;
    }
    seenHeadings.add(headingNorm);
    kept.push(`<h3>${escapeHtmlText(headingText)}</h3>${body}`);
  }
  return kept.join('').trim();
}

/**
 * Rebuild public JD HTML from structured CRM fields so /apply/{token} stays in sync
 * after edits. Falls back to existing description when no structured lists exist.
 * Preserves Additional JD sections from the previous description HTML.
 */
function composeJobDescriptionHtml({
  title,
  overview,
  keyResponsibilities,
  requirements,
  candidateRequirements,
  benefits,
  skills,
  fallbackDescription,
} = {}) {
  const responsibilities = asStringList(keyResponsibilities);
  const qualifications = asStringList(requirements);
  const candidateReqs = asStringList(candidateRequirements);
  const benefitItems = asStringList(benefits);
  const skillItems = asStringList(skills);
  const cleanTitle = String(title || '').trim();
  const additionalHtml = extractAdditionalDescriptionSectionsHtml(fallbackDescription, cleanTitle, overview);
  const hasStructured =
    responsibilities.length > 0 ||
    qualifications.length > 0 ||
    candidateReqs.length > 0 ||
    benefitItems.length > 0 ||
    skillItems.length > 0 ||
    Boolean(additionalHtml);
  const fallback = String(fallbackDescription || '').trim();
  if (!hasStructured) return fallback || undefined;

  const listHtml = (items) =>
    `<ul>${items.map((item) => `<li>${escapeHtmlText(item)}</li>`).join('')}</ul>`;
  const parts = [];
  if (cleanTitle) parts.push(`<h2>${escapeHtmlText(cleanTitle)}</h2>`);
  const cleanOverview = String(overview || '').trim();
  if (cleanOverview) parts.push(`<p>${escapeHtmlText(cleanOverview)}</p>`);
  if (responsibilities.length) {
    parts.push(`<h3>Key Responsibilities</h3>${listHtml(responsibilities)}`);
  }
  if (qualifications.length) {
    parts.push(`<h3>Preferred Education / Qualifications</h3>${listHtml(qualifications)}`);
  }
  if (candidateReqs.length) {
    parts.push(`<h3>Candidate Requirements</h3>${listHtml(candidateReqs)}`);
  }
  if (benefitItems.length) {
    parts.push(`<h3>Compensation & Benefits</h3>${listHtml(benefitItems)}`);
  }
  if (skillItems.length) {
    parts.push(`<h3>Skills</h3>${listHtml(skillItems)}`);
  }
  if (additionalHtml) parts.push(additionalHtml);
  return parts.join('') || fallback || undefined;
}

const JOB_PUBLIC_VISIBILITY_FIELDS = [
  'nationality',
  'jobTitle',
  'client',
  'companyName',
  'contactPerson',
  'openings',
  'location',
  'industryType',
  'employmentType',
  'targetHireDate',
  'experience',
  'salary',
  'languages',
  'keyResponsibilities',
  'qualifications',
  'candidateRequirements',
  'skills',
  'jobDescription',
  'videoMediaLink',
  'forecastRevenue',
  'priority',
  'aboutCompany',
  'recruiterProfile',
];

function normalizePublicFieldVisibility(incoming, existing) {
  const merged = Object.fromEntries(JOB_PUBLIC_VISIBILITY_FIELDS.map((key) => [key, true]));
  const apply = (source) => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return;
    for (const key of JOB_PUBLIC_VISIBILITY_FIELDS) {
      if (source[key] === false) merged[key] = false;
      else if (source[key] === true) merged[key] = true;
    }
  };
  apply(existing);
  apply(incoming);
  const companyNameExplicit = (source) =>
    source && typeof source === 'object' && !Array.isArray(source) && source.companyName !== undefined;
  if (!companyNameExplicit(incoming) && !companyNameExplicit(existing)) {
    merged.companyName = merged.client !== false;
  }
  const hasRawJdFlag = (source) =>
    source && typeof source === 'object' && !Array.isArray(source) && typeof source.useRawJdHtml === 'boolean';
  if (hasRawJdFlag(incoming)) {
    merged.useRawJdHtml = incoming.useRawJdHtml;
  } else if (hasRawJdFlag(existing)) {
    merged.useRawJdHtml = existing.useRawJdHtml;
  }
  return merged;
}

function buildRecruiterProfileSnapshot(user) {
  if (!user || !user.id) return null;
  const name = String(user.name || '').trim();
  if (!name) return null;
  return {
    id: String(user.id),
    name,
    designation: user.designation ? String(user.designation).trim() : null,
    avatarUrl: user.avatar ? String(user.avatar).trim() : null,
  };
}

async function resolveRecruiterProfileForJob(job) {
  if (job?.assignedTo) {
    const fromInclude = buildRecruiterProfileSnapshot(job.assignedTo);
    if (fromInclude) return fromInclude;
  }
  const assignedToId = String(job?.assignedToId || '').trim();
  if (!assignedToId) return null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: assignedToId },
      select: { id: true, name: true, email: true, avatar: true, designation: true },
    });
    return buildRecruiterProfileSnapshot(user);
  } catch {
    return null;
  }
}

async function persistTenantJobPublicProfile(jobId, { aboutCompany, recruiterProfile, postingCompanyName }) {
  const idStr = String(jobId || '').trim();
  if (!/^[a-fA-F0-9]{24}$/.test(idStr)) return;
  const setDoc = { updatedAt: { $date: new Date().toISOString() } };
  if (aboutCompany !== undefined) {
    const text = String(aboutCompany || '').trim();
    setDoc.aboutCompany = text || null;
  }
  if (recruiterProfile !== undefined) {
    setDoc.recruiterProfile = recruiterProfile || null;
  }
  if (postingCompanyName !== undefined) {
    const text = String(postingCompanyName || '').trim();
    setDoc.postingCompanyName = text || null;
  }
  try {
    await prisma.$runCommandRaw({
      update: 'jobs',
      updates: [{ q: { _id: { $oid: idStr } }, u: { $set: setDoc } }],
    });
  } catch (err) {
    console.warn('[job] persist aboutCompany/recruiterProfile failed:', err?.message || err);
  }
}

const JOB_ASSIGNEE_SELECT = {
  id: true,
  name: true,
  firstName: true,
  lastName: true,
  email: true,
  avatar: true,
  designation: true,
  orgUnitId: true,
};

async function decorateJobAssignedTo(job) {
  if (!job?.assignedTo) return job;
  job.assignedTo = await decorateAssigneeUser(job.assignedTo);
  return job;
}

async function loadJobForPortalSync(jobId) {
  if (!jobId) return null;
  return prisma.job.findUnique({
    where: { id: jobId },
    include: {
      client: {
        select: { id: true, companyName: true, industry: true, logo: true, location: true },
      },
      assignedTo: {
        select: JOB_ASSIGNEE_SELECT,
      },
    },
  });
}

function isPortalSyncFieldVisible(visibility, showClient, field) {
  if (field === 'companyName') {
    if (visibility && typeof visibility === 'object' && visibility.companyName === false) return false;
    if (visibility && typeof visibility === 'object' && visibility.companyName === true) return true;
    return isPortalSyncFieldVisible(visibility, showClient, 'client');
  }
  if (field === 'client') {
    if (showClient === false) return false;
    if (visibility && typeof visibility === 'object' && visibility.client === false) return false;
    return true;
  }
  if (!visibility || typeof visibility !== 'object') return true;
  return visibility[field] !== false;
}

const PORTAL_DESCRIPTION_SECTION_STRIP = {
  keyResponsibilities: [
    /^key responsibilities$/i,
    /^responsibilities$/i,
    /^role & responsibilities$/i,
  ],
  qualifications: [
    /^requirements$/i,
    /^required skills$/i,
    /^qualifications/i,
    /^preferred qualifications?$/i,
    /^preferred education/i,
  ],
  candidateRequirements: [/^candidate requirements?$/i],
  skills: [/^skills$/i, /^key skills$/i],
};

function stripHiddenPortalDescriptionSections(html, patterns) {
  const source = String(html || '').trim();
  if (!source || !Array.isArray(patterns) || !patterns.length) return source;
  const parts = source.split(/(?=<h[1-3][^>]*>)/i);
  if (parts.length <= 1) return source;
  const kept = [];
  for (const part of parts) {
    const headingMatch = part.match(/^<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
    if (!headingMatch) {
      kept.push(part);
      continue;
    }
    const headingText = String(headingMatch[1] || '')
      .replace(/<[^>]+>/g, '')
      .trim();
    const shouldStrip = patterns.some((pattern) => pattern.test(headingText));
    if (!shouldStrip) kept.push(part);
  }
  return kept.join('').trim();
}

function scrubPortalDescriptionForVisibility(visibility, showClient, value) {
  if (!value || !isPortalSyncFieldVisible(visibility, showClient, 'jobDescription')) return value;
  if (visibility && typeof visibility === 'object' && visibility.useRawJdHtml === true) {
    return value;
  }
  const patterns = [];
  if (!isPortalSyncFieldVisible(visibility, showClient, 'keyResponsibilities')) {
    patterns.push(...PORTAL_DESCRIPTION_SECTION_STRIP.keyResponsibilities);
  }
  if (!isPortalSyncFieldVisible(visibility, showClient, 'qualifications')) {
    patterns.push(...PORTAL_DESCRIPTION_SECTION_STRIP.qualifications);
  }
  if (!isPortalSyncFieldVisible(visibility, showClient, 'candidateRequirements')) {
    patterns.push(...PORTAL_DESCRIPTION_SECTION_STRIP.candidateRequirements);
  }
  if (!isPortalSyncFieldVisible(visibility, showClient, 'skills')) {
    patterns.push(...PORTAL_DESCRIPTION_SECTION_STRIP.skills);
  }
  if (!patterns.length) return value;
  return stripHiddenPortalDescriptionSections(value, patterns) || null;
}

function resolvePostedCompanyName(job, payload = {}) {
  const fromPayload =
    payload.postingCompanyName !== undefined ? payload.postingCompanyName : job?.postingCompanyName;
  const posted = String(fromPayload || '').trim();
  if (posted) return posted;
  return String(job?.client?.companyName || '').trim() || null;
}

async function resolvePostedOrgUnitId(data) {
  const requested = String(data?.orgUnitId || '').trim();
  if (!requested || !/^[a-fA-F0-9]{24}$/.test(requested)) return null;
  try {
    const unit = await prisma.orgUnit.findFirst({
      where: { id: requested },
      select: { id: true },
    });
    return unit?.id || null;
  } catch {
    return null;
  }
}

function applyVisibilityToPortalSyncPayload(jobPortalData, resolvedVisibility, resolvedShowClient) {
  const show = (field) => isPortalSyncFieldVisible(resolvedVisibility, resolvedShowClient, field);
  const out = { ...jobPortalData };

  // Hide CRM client identity on the portal mirror when Client Name is hidden.
  if (!show('client')) {
    out.clientId = null;
    out.showClientNamePublicly = false;
    if (out.publicFieldVisibility && typeof out.publicFieldVisibility === 'object') {
      out.publicFieldVisibility = { ...out.publicFieldVisibility, client: false };
    }
  }
  if (!show('companyName')) {
    out.postingCompanyName = null;
    if (out.publicFieldVisibility && typeof out.publicFieldVisibility === 'object') {
      out.publicFieldVisibility = { ...out.publicFieldVisibility, companyName: false };
    }
  }

  if (!show('location')) {
    out.location = null;
    out.city = null;
    out.state = null;
    out.country = null;
  }
  if (!show('salary')) out.salary = null;
  if (!show('nationality')) out.nationality = null;
  if (!show('priority')) out.priority = null;
  if (!show('openings')) out.openings = null;
  if (!show('experience')) out.experienceRequired = null;
  if (!show('languages')) out.languages = null;
  if (!show('skills')) {
    out.skills = [];
    out.preferredSkills = [];
    out.requirements = [];
  }
  if (!show('keyResponsibilities')) out.keyResponsibilities = [];
  if (!show('qualifications')) {
    out.requirements = [];
    out.education = null;
  }
  if (!show('candidateRequirements')) out.candidateRequirements = [];
  if (!show('jobDescription')) {
    out.description = null;
    out.overview = null;
    out.benefits = [];
  } else {
    if (out.description) {
      out.description = scrubPortalDescriptionForVisibility(
        resolvedVisibility,
        resolvedShowClient,
        out.description,
      );
    }
    if (out.overview) {
      out.overview = scrubPortalDescriptionForVisibility(
        resolvedVisibility,
        resolvedShowClient,
        out.overview,
      );
    }
  }
  if (!show('videoMediaLink')) out.videoMediaLink = null;
  if (!show('forecastRevenue')) out.forecastRevenue = null;
  if (!show('contactPerson')) {
    out.hiringManager = null;
    out.hiringManagerId = null;
  }
  if (!show('aboutCompany')) out.aboutCompany = null;
  if (!show('recruiterProfile')) out.recruiterProfile = null;
  if (!show('industryType')) {
    out.department = null;
    out.jobCategory = null;
  }
  if (!show('targetHireDate')) out.expectedClosureDate = null;
  if (!show('employmentType')) out.type = null;

  return out;
}

export async function invalidatePortalJobsListCache() {
  const base = String(env.JOB_PORTAL_API_URL || '').trim().replace(/\/$/, '');
  if (!base) return;
  try {
    const response = await fetch(`${base}/api/jobs/cache/invalidate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!response.ok) {
      console.warn(`[syncJobToJobPortalDb] cache invalidate HTTP ${response.status}`);
    }
  } catch (error) {
    console.warn('[syncJobToJobPortalDb] cache invalidate failed:', error?.message || error);
  }
}

function queueCandidateJobMatchAlerts(jobId) {
  const id = String(jobId || '').trim();
  const base = String(env.JOB_PORTAL_API_URL || '').trim().replace(/\/$/, '');
  if (!id || !base) return;

  const secret =
    String(process.env.PHASE2_PORTAL_SYNC_SECRET || '').trim();

  setImmediate(() => {
    fetch(`${base}/api/internal/job-match-alerts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-phase2-portal-sync-secret': secret,
      },
      body: JSON.stringify({ jobId: id }),
    }).catch((error) => {
      console.warn('[job.service] job-match-alerts request failed:', error?.message || error);
    });
  });
}

/** Re-mirror a job to the candidate portal (e.g. after assessment links change). */
export async function refreshJobPortalMirror(jobId) {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) return;
  await syncJobToPortal(job, {});
}

/**
 * Phase 1 job-board mirror is opt-in when the create wizard sends distributionPlatforms.
 * Missing / legacy payloads keep previous behaviour (always mirror).
 */
function wantsAdzunaPublish(distributionPlatforms) {
  if (!distributionPlatforms || typeof distributionPlatforms !== 'object') return false;
  return distributionPlatforms.adzuna === true;
}

function wantsCareerjetPublish(distributionPlatforms) {
  if (!distributionPlatforms || typeof distributionPlatforms !== 'object') return false;
  return distributionPlatforms.careerjet === true;
}

function shouldPublishJobToHryantraPortal(distributionPlatforms) {
  if (!distributionPlatforms || typeof distributionPlatforms !== 'object') return true;
  // Adzuna/Careerjet apply URLs live on the HRyantra portal, so those jobs must be mirrored.
  if (wantsAdzunaPublish(distributionPlatforms)) return true;
  if (wantsCareerjetPublish(distributionPlatforms)) return true;
  if (distributionPlatforms.hryantra === false) return false;
  if (distributionPlatforms.hryantra === true) return true;
  if (distributionPlatforms.hryantra_job_board === false) return false;
  if (distributionPlatforms.hryantra_job_board === true) return true;
  // Explicit object was sent but hryantra not selected (other channels only)
  if (
    'hryantra' in distributionPlatforms ||
    'internalCompany' in distributionPlatforms ||
    'companyPage' in distributionPlatforms ||
    'externalPlatforms' in distributionPlatforms ||
    'socialMedia' in distributionPlatforms
  ) {
    return false;
  }
  return true;
}

/** Portal / Phase 1 only lists OPEN jobs. Hold + closed outcomes sync as CLOSED. */
function mapTenantJobStatusToPortal(status) {
  const key = String(status || '').trim().toUpperCase();
  if (key === 'OPEN' || key === 'ACTIVE' || key === 'PUBLISHED') return 'OPEN';
  return 'CLOSED';
}

async function syncJobToPortal(job, payload = {}) {
  const jobForSync = (await loadJobForPortalSync(job?.id)) || job;
  const mergedForSync = {
    ...jobForSync,
    ...(payload.aboutCompany !== undefined ? { aboutCompany: payload.aboutCompany } : {}),
    ...(payload.publicFieldVisibility && typeof payload.publicFieldVisibility === 'object'
      ? { publicFieldVisibility: payload.publicFieldVisibility }
      : {}),
    ...(payload.showClientNamePublicly !== undefined
      ? { showClientNamePublicly: payload.showClientNamePublicly !== false }
      : {}),
  };
  await syncJobToJobPortalDb(mergedForSync, payload);
}

async function upsertPortalClientMirror(portalPrisma, mirrorClient, job) {
  if (!mirrorClient?.id || !mirrorClient.companyName) return null;

  const payload = {
    companyName: mirrorClient.companyName,
    industry: mirrorClient.industry || null,
    logo: mirrorClient.logo || null,
    location: mirrorClient.location || job.location || null,
    status: 'ACTIVE',
  };

  const existingById = await portalPrisma.client.findUnique({
    where: { id: mirrorClient.id },
    select: { id: true },
  }).catch(() => null);

  if (existingById?.id) {
    await portalPrisma.client.update({
      where: { id: existingById.id },
      data: payload,
    });
    return existingById.id;
  }

  const name = String(mirrorClient.companyName || '').trim();
  if (name) {
    const existingByName = await portalPrisma.client.findFirst({
      where: { companyName: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    }).catch(() => null);
    if (existingByName?.id) {
      await portalPrisma.client.update({
        where: { id: existingByName.id },
        data: payload,
      });
      return existingByName.id;
    }
  }

  const created = await portalPrisma.client.create({
    data: {
      id: mirrorClient.id,
      ...payload,
    },
    select: { id: true },
  });
  return created?.id || mirrorClient.id;
}

async function syncJobToJobPortalDb(job, payload = {}) {
  const tenantDbName = resolvePortalSyncTenantDbName(job, payload);

  // Mirror into the shared job-portal DB (JOB_PORTAL_DATABASE_URL), not tenant/default DATABASE_URL.
  // backend1 `/api/jobs` reads this DB — screening questions must land here or Apply shows no modal.
  const portalPrisma = getJobPortalPrismaClient();

  // Mirror tenant client into the portal DB — company name, industry, location, **and logo**
  // — so Explore Jobs shows the same image as Clients / converted Leads.
  const mirrorClient = await loadClientMirrorForPortalSync(job);
  let mirroredClientId = job.clientId || null;
  if (mirrorClient?.id && mirrorClient.companyName) {
    try {
      mirroredClientId = (await upsertPortalClientMirror(portalPrisma, mirrorClient, job)) || mirroredClientId;
    } catch (clientSyncError) {
      console.error(
        `Job portal sync: failed to mirror client ${mirrorClient.id}, proceeding with job sync.`,
        clientSyncError?.message || clientSyncError
      );
    }
  }

  const resolvedVisibility = normalizePublicFieldVisibility(
    payload.publicFieldVisibility && typeof payload.publicFieldVisibility === 'object'
      ? payload.publicFieldVisibility
      : null,
    job.publicFieldVisibility && typeof job.publicFieldVisibility === 'object'
      ? job.publicFieldVisibility
      : null,
  );
  // HQ can force the client name hidden from the HQ Portal screen. That lock wins over
  // whatever the tenant sends from the Create/Edit Job drawer.
  const hqHideClientName =
    payload.hqHideClientName !== undefined
      ? payload.hqHideClientName === true
      : job.hqHideClientName === true;
  const resolvedShowClient = hqHideClientName
    ? false
    : payload.showClientNamePublicly !== undefined
      ? payload.showClientNamePublicly !== false
      : job.showClientNamePublicly === false || resolvedVisibility?.client === false
        ? false
        : true;
  if (hqHideClientName && resolvedVisibility && typeof resolvedVisibility === 'object') {
    resolvedVisibility.client = false;
  }

  const jobPortalData = applyVisibilityToPortalSyncPayload(
    {
    title: job.title,
    location: job.location || null,
    description: job.description || null,
    overview: job.overview || null,
    requirements: Array.isArray(job.requirements) ? job.requirements : [],
    skills: Array.isArray(job.skills) ? job.skills : [],
    preferredSkills: Array.isArray(job.preferredSkills) ? job.preferredSkills : [],
    keyResponsibilities: Array.isArray(job.keyResponsibilities) ? job.keyResponsibilities : [],
    candidateRequirements: Array.isArray(job.candidateRequirements) ? job.candidateRequirements : [],
    type: job.type ? String(job.type) : 'FULL_TIME',
    // Phase 1 / apply links only treat OPEN as live. Closed, filled, on-hold,
    // and draft must not appear as open roles on the candidate portal.
    status: mapTenantJobStatusToPortal(job.status),
    isActive: mapTenantJobStatusToPortal(job.status) === 'OPEN',
    // Origin tenant — backend1 reads this on every apply to route the new
    // Application / Match / pipeline write into the correct tenant DB.
    // Carrying it on every Job means the system supports as many agencies /
    // tenants as needed without any per-deployment env config.
    tenantDbName,
    clientId: mirroredClientId,
    assignedToId: job.assignedToId || null,
    createdById: job.createdById || null,
    openings: job.openings || 1,
    salary: job.salary || null,
    experienceRequired: job.experienceRequired || null,
    education: job.education || null,
    benefits: Array.isArray(job.benefits) ? job.benefits : [],
    hiringManager: job.hiringManager || null,
    hiringManagerId: job.hiringManagerId || null,
    priority: job.priority || null,
    department: job.department || null,
    jobCategory: job.jobCategory || null,
    jobLocationType: job.jobLocationType || null,
    workMode: job.workMode || null,
    expectedClosureDate: job.expectedClosureDate || null,
    jdFileName: job.jdFileName || null,
    hot: Boolean(job.hot),
    aiMatch: Boolean(job.aiMatch),
    noCandidates: Boolean(job.noCandidates),
    slaRisk: Boolean(job.slaRisk),
    visibility: job.visibility || null,
    showClientNamePublicly: resolvedShowClient,
    hqHideClientName,
    publicFieldVisibility: resolvedVisibility,
    distributionPlatforms: job.distributionPlatforms || null,
    publishToAdzuna: wantsAdzunaPublish(job.distributionPlatforms),
    publishToCareerjet: wantsCareerjetPublish(job.distributionPlatforms),
    supportingRecruiters: Array.isArray(job.supportingRecruiters) ? job.supportingRecruiters : [],
    applicationFormEnabled: Boolean(job.applicationFormEnabled),
    applicationFormLogo: job.applicationFormLogo || null,
    applicationFormQuestions: Array.isArray(job.applicationFormQuestions) ? job.applicationFormQuestions : [],
    applicationFormNote: job.applicationFormNote || null,
    preScreenAssessments: await preScreenAssessmentService.getPortalJobAssessments(job.id).catch(() => []),
    nationality: job.nationality || null,
    country: job.country || null,
    state: job.state || null,
    city: job.city || null,
    languages: job.languages || null,
    forecastRevenue: job.forecastRevenue || null,
    videoMediaLink: job.videoMediaLink || null,
    postedDate: job.postedDate || job.createdAt || null,
    postingCompanyName: resolvePostedCompanyName(job, payload),
    aboutCompany: job.aboutCompany || payload.aboutCompany || null,
    recruiterProfile: await resolveRecruiterProfileForJob(job),
  },
    resolvedVisibility,
    resolvedShowClient,
  );

  // MongoDB Atlas rejects Prisma update/upsert when the aggregation pipeline exceeds 50 stages.
  // Use raw Mongo $set upsert (with chunked Prisma fallback) instead.
  await upsertPortalJobDocument(portalPrisma, job.id, jobPortalData);

  console.log(
    `[syncJobToJobPortalDb] mirrored job ${job.id} → portal DB (tenant=${tenantDbName}, showClient=${jobPortalData.showClientNamePublicly}, visibilityKeys=${resolvedVisibility ? Object.keys(resolvedVisibility).filter((k) => resolvedVisibility[k] === false).join(',') || 'all-visible' : 'default'})`,
  );

  const activeTenant = getActiveTenantDbName();
  if (activeTenant && job?.id && job.tenantDbName !== activeTenant) {
    try {
      await prisma.job.update({
        where: { id: job.id },
        data: { tenantDbName: activeTenant },
      });
    } catch (tenantStampError) {
      console.warn(
        `[syncJobToJobPortalDb] could not stamp tenantDbName on job ${job.id}:`,
        tenantStampError?.message || tenantStampError,
      );
    }
  }

  // Mirror this job's pipeline stages into the portal DB so the
  // candidate-portal application-detail view can resolve the per-job
  // stage flow ("Applied → Screening → Interview → Offer …") AND so
  // backend1's `syncApplicationToRecruiterView` can create a per-job
  // PipelineEntry on every apply. Without this, freshly-created portal
  // jobs have no pipeline_stages rows, the apply-time pipeline-entry
  // create bails on "no first stage", and the application detail page
  // is forced to fall back on the global `candidate.stage` (which then
  // bleeds previous-job rejections into brand-new applications).
  try {
    const tenantStages = await prisma.pipelineStage.findMany({
      where: { jobId: job.id },
      orderBy: { order: 'asc' },
      select: { id: true, name: true, order: true, color: true },
    });
    if (tenantStages.length) {
      // Replace-and-rewrite is safer than per-row diff: stage IDs are
      // referenced by `pipeline_entries`, so we delete in two steps to
      // keep referential integrity in the portal DB.
      await portalPrisma.pipelineEntry.deleteMany({
        where: { jobId: job.id, NOT: { stageId: { in: tenantStages.map((s) => s.id) } } },
      });
      for (const stage of tenantStages) {
        await portalPrisma.pipelineStage.upsert({
          where: { id: stage.id },
          create: {
            id: stage.id,
            jobId: job.id,
            name: stage.name,
            order: stage.order,
            color: stage.color || null,
          },
          update: {
            name: stage.name,
            order: stage.order,
            color: stage.color || null,
          },
        });
      }
      // Drop any portal pipeline_stages for this job that no longer exist
      // on the tenant side (e.g. recruiter customised the pipeline and
      // removed a stage).
      await portalPrisma.pipelineStage.deleteMany({
        where: {
          jobId: job.id,
          NOT: { id: { in: tenantStages.map((s) => s.id) } },
        },
      });
    }
  } catch (pipelineMirrorError) {
    console.warn(
      `[syncJobToJobPortalDb] pipeline-stages mirror failed for job ${job.id} (non-fatal):`,
      pipelineMirrorError?.message || pipelineMirrorError
    );
  }

  await invalidatePortalJobsListCache();
}

/**
 * Remove portal / Phase 1 job mirror so backend1 & public listings stay in sync with tenant deletes.
 * Jobs are upserted to `getDefaultPrismaClient()` (DATABASE_URL); applications may live on
 * JOB_PORTAL_DATABASE_URL when it differs from DATABASE_URL.
 */
async function deleteAppsForJob(client, jobId) {
  const applications = await client.application.findMany({
    where: { jobId },
    select: { id: true },
  });
  const applicationIds = applications.map((a) => a.id);
  if (applicationIds.length) {
    await client.applicationTimeline.deleteMany({
      where: { applicationId: { in: applicationIds } },
    });
  }
  await client.application.deleteMany({ where: { jobId } });
}

async function safeDeleteJobRow(client, jobId) {
  try {
    await client.job.delete({ where: { id: jobId } });
  } catch (e) {
    const code = e?.code;
    const msg = String(e?.message || '');
    if (
      code === 'P2025' ||
      msg.includes('Record to delete does not exist') ||
      msg.includes('No record was found')
    ) {
      return;
    }
    throw e;
  }
}

export async function removeJobFromPortalDatabases(jobId) {
  const defaultDb = getDefaultPrismaClient();
  const portalDb = getJobPortalPrismaClient();

  if (defaultDb === portalDb) {
    await defaultDb.$transaction(async (tx) => {
      await deleteAppsForJob(tx, jobId);
      await safeDeleteJobRow(tx, jobId);
    });
  } else {
    await portalDb.$transaction(async (tx) => {
      await deleteAppsForJob(tx, jobId);
      await safeDeleteJobRow(tx, jobId);
    });

    await defaultDb.$transaction(async (tx) => {
      await deleteAppsForJob(tx, jobId);
      await safeDeleteJobRow(tx, jobId);
    });
  }

  await invalidatePortalJobsListCache();
}

async function deleteMirroredJobForPhase1(jobId) {
  if (!getActiveTenantDbName()) return;
  await removeJobFromPortalDatabases(jobId);
}

function isTenantScopedRequest() {
  return Boolean(getActiveTenantDbName());
}

async function getPortalMatchCountMap(jobIds = []) {
  if (!isTenantScopedRequest() || !Array.isArray(jobIds) || !jobIds.length) {
    return new Map();
  }

  const portalPrisma = getDefaultPrismaClient();
  const rows = await portalPrisma.match.findMany({
    where: { jobId: { in: jobIds } },
    select: { jobId: true },
  });

  const counts = new Map();
  for (const row of rows) {
    if (!row?.jobId) continue;
    counts.set(row.jobId, (counts.get(row.jobId) || 0) + 1);
  }
  return counts;
}

/**
 * Unique candidates who actually applied to each job (applications + job-linked matches),
 * merged across tenant and job portal DB without double-counting.
 */
async function getMergedAppliedCountByJobId(jobIds = []) {
  const counts = new Map();
  if (!Array.isArray(jobIds) || !jobIds.length) return counts;

  const uniqIds = [...new Set(jobIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const pairsByJob = new Map();

  const addPair = (jobId, candidateId) => {
    const j = String(jobId || '').trim();
    const c = String(candidateId || '').trim();
    if (!j || !c) return;
    if (!pairsByJob.has(j)) pairsByJob.set(j, new Set());
    pairsByJob.get(j).add(c);
  };

  const [tenantApplications, tenantMatches] = await Promise.all([
    prisma.application.findMany({
      where: { jobId: { in: uniqIds } },
      select: { jobId: true, candidateId: true },
    }),
    prisma.match.findMany({
      where: { jobId: { in: uniqIds } },
      select: {
        id: true,
        jobId: true,
        candidateId: true,
        evaluation: true,
        createdById: true,
      },
    }),
  ]);

  for (const app of tenantApplications) addPair(app.jobId, app.candidateId);

  let portalMatches = [];
  let portalApplications = [];
  if (isTenantScopedRequest()) {
    const portalPrisma = getDefaultPrismaClient();
    [portalMatches, portalApplications] = await Promise.all([
      portalPrisma.match.findMany({
        where: { jobId: { in: uniqIds } },
        select: {
          id: true,
          jobId: true,
          candidateId: true,
          evaluation: true,
          createdById: true,
        },
      }),
      portalPrisma.application.findMany({
        where: { jobId: { in: uniqIds } },
        select: { jobId: true, candidateId: true },
      }),
    ]);
    for (const app of portalApplications) addPair(app.jobId, app.candidateId);
  }

  const jobLinkedMatches = mergeJobMatches(tenantMatches, portalMatches);
  for (const match of jobLinkedMatches) addPair(match.jobId, match.candidateId);

  for (const jobId of uniqIds) {
    counts.set(jobId, pairsByJob.get(jobId)?.size || 0);
  }
  return counts;
}

function hydrateAppliedPipelineStageCounts(pipelineStages = [], appliedCount = 0) {
  if (!appliedCount || !Array.isArray(pipelineStages) || !pipelineStages.length) {
    return pipelineStages;
  }
  return pipelineStages.map((stage) => {
    const role = String(stage?.systemRole || '').toUpperCase();
    const isApplied =
      role === 'APPLIED' || /^applied$/i.test(String(stage?.name || '').trim());
    const entryCount = Number(stage?._count?.entries ?? stage?.entriesCount ?? 0);
    if (!isApplied || entryCount > 0) return stage;
    return {
      ...stage,
      _count: { ...(stage._count || {}), entries: appliedCount },
      entriesCount: appliedCount,
    };
  });
}

function attachAppliedCountsToJobs(jobs = [], appliedCountMap = new Map()) {
  return jobs.map((job) => {
    const appliedCount = Number(appliedCountMap.get(job.id) || 0);
    const pipelineStages = hydrateAppliedPipelineStageCounts(job.pipelineStages, appliedCount);
    return {
      ...job,
      appliedCount,
      pipelineStages,
      _count: {
        ...(job._count || {}),
        applications: Math.max(Number(job?._count?.applications || 0), appliedCount),
      },
      noCandidates: appliedCount === 0 ? job.noCandidates : false,
    };
  });
}

/**
 * Jobs list used to load relation sizes via Prisma nested `_count` on every row
 * (job matches/interviews/placements/applications + per-stage entry counts). That
 * path dominated list latency on large tenants. Fetch the page without nested
 * counts, then attach sizes with a few groupBy queries scoped to the page ids.
 */
async function attachJobListRelationCounts(jobs = []) {
  if (!Array.isArray(jobs) || !jobs.length) return jobs;

  const jobIds = jobs.map((job) => job.id).filter(Boolean);
  const stageIds = [];
  for (const job of jobs) {
    const stages = Array.isArray(job?.pipelineStages) ? job.pipelineStages : [];
    for (const stage of stages) {
      if (stage?.id) stageIds.push(stage.id);
    }
  }

  const emptyGroups = [];
  const [interviewGroups, placementGroups, matchGroups, entryGroups] = await Promise.all([
    jobIds.length
      ? prisma.interview.groupBy({
          by: ['jobId'],
          where: { jobId: { in: jobIds } },
          _count: { _all: true },
        })
      : emptyGroups,
    jobIds.length
      ? prisma.placement.groupBy({
          by: ['jobId'],
          where: { jobId: { in: jobIds } },
          _count: { _all: true },
        })
      : emptyGroups,
    jobIds.length
      ? prisma.match.groupBy({
          by: ['jobId'],
          where: { jobId: { in: jobIds } },
          _count: { _all: true },
        })
      : emptyGroups,
    stageIds.length
      ? prisma.pipelineEntry.groupBy({
          by: ['stageId'],
          where: { stageId: { in: stageIds } },
          _count: { _all: true },
        })
      : emptyGroups,
  ]);

  const interviewByJob = new Map(
    (interviewGroups || []).map((row) => [row.jobId, Number(row?._count?._all || 0)]),
  );
  const placementByJob = new Map(
    (placementGroups || []).map((row) => [row.jobId, Number(row?._count?._all || 0)]),
  );
  const matchByJob = new Map(
    (matchGroups || []).map((row) => [row.jobId, Number(row?._count?._all || 0)]),
  );
  const entryByStage = new Map(
    (entryGroups || []).map((row) => [row.stageId, Number(row?._count?._all || 0)]),
  );

  return jobs.map((job) => {
    const stages = Array.isArray(job?.pipelineStages)
      ? job.pipelineStages.map((stage) => {
          const entries = Number(entryByStage.get(stage.id) || 0);
          return {
            ...stage,
            entriesCount: entries,
            _count: { ...(stage._count || {}), entries },
          };
        })
      : job?.pipelineStages;
    return {
      ...job,
      pipelineStages: stages,
      _count: {
        ...(job._count || {}),
        matches: Number(matchByJob.get(job.id) || 0),
        interviews: Number(interviewByJob.get(job.id) || 0),
        placements: Number(placementByJob.get(job.id) || 0),
        applications: Number(job?._count?.applications || 0),
      },
    };
  });
}

function isJobLinkedMatchRow(match) {
  const evaluation = match?.evaluation;
  if (evaluation && typeof evaluation === 'object' && evaluation.origin != null) {
    const origin = String(evaluation.origin);
    if (origin === 'ai' || origin === 'tenant' || origin === 'phase1') return false;
    if (origin === 'applied') return true;
  }
  return Boolean(match?.createdById);
}

function mergeJobMatches(tenantMatches = [], portalMatches = []) {
  const mergedByKey = new Map();
  for (const match of portalMatches) {
    const key = match?.candidateId || `match:${match?.id || Math.random()}`;
    mergedByKey.set(key, match);
  }
  for (const match of tenantMatches) {
    const key = match?.candidateId || `match:${match?.id || Math.random()}`;
    mergedByKey.set(key, match);
  }
  return Array.from(mergedByKey.values()).filter(isJobLinkedMatchRow);
}

function mergeJobApplications(tenantApplications = [], portalApplications = []) {
  const mergedByKey = new Map();
  const pickNewer = (a, b) => {
    const aTs = a?.appliedAt ? new Date(a.appliedAt).getTime() : 0;
    const bTs = b?.appliedAt ? new Date(b.appliedAt).getTime() : 0;
    return bTs >= aTs ? b : a;
  };
  const mergeOne = (app) => {
    if (!app) return;
    const candId = String(app.candidateId || '').trim();
    const jobId = String(app.jobId || '').trim();
    const key = candId && jobId ? `${candId}:${jobId}` : String(app.id || '').trim();
    if (!key) return;
    const existing = mergedByKey.get(key);
    mergedByKey.set(key, existing ? pickNewer(existing, app) : app);
  };
  for (const app of portalApplications) mergeOne(app);
  for (const app of tenantApplications) mergeOne(app);
  return Array.from(mergedByKey.values()).sort((a, b) => {
    const aTs = a?.appliedAt ? new Date(a.appliedAt).getTime() : 0;
    const bTs = b?.appliedAt ? new Date(b.appliedAt).getTime() : 0;
    return bTs - aTs;
  });
}

export const jobService = {
  async getPublicFeed(req) {
    const rawLimit = Number.parseInt(String(req.query?.limit || '200'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 200;

    const jobs = await prisma.job.findMany({
      where: {
        status: 'OPEN',
      },
      take: limit,
      include: {
        client: {
          select: {
            id: true,
            companyName: true,
            logo: true,
            industry: true,
            location: true,
          },
        },
      },
      orderBy: [
        { postedDate: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    return jobs.map((job) => ({
      id: job.id,
      source: 'phase2',
      clientId: job.clientId || null,
      title: job.title,
      description: job.description || null,
      overview: job.overview || null,
      requirements: Array.isArray(job.requirements) ? job.requirements : [],
      skills: Array.isArray(job.skills) ? job.skills : [],
      preferredSkills: Array.isArray(job.preferredSkills) ? job.preferredSkills : [],
      keyResponsibilities: Array.isArray(job.keyResponsibilities) ? job.keyResponsibilities : [],
      candidateRequirements: Array.isArray(job.candidateRequirements) ? job.candidateRequirements : [],
      location: job.location || null,
      type: job.type || null,
      status: job.status,
      openings: job.openings ?? 1,
      experienceRequired: job.experienceRequired || null,
      education: job.education || null,
      benefits: Array.isArray(job.benefits) ? job.benefits : [],
      postedDate: job.postedDate || job.createdAt || null,
      hiringManager: job.hiringManager || null,
      department: job.department || null,
      jobCategory: job.jobCategory || null,
      jobLocationType: job.jobLocationType || null,
      workMode: job.workMode || null,
      priority: job.priority || null,
      salary: job.salary || null,
      company: (() => {
        const hideCompany = !isPortalSyncFieldVisible(
          job.publicFieldVisibility,
          job.showClientNamePublicly !== false,
          'companyName',
        );
        if (hideCompany) return null;
        const companyName = resolvePostedCompanyName(job);
        if (!companyName && !job.client) return null;
        return {
          id: job.client?.id || null,
          companyName: companyName || job.client?.companyName || null,
          logo: job.client?.logo || null,
          industry: job.client?.industry || null,
          location: job.client?.location || null,
        };
      })(),
    }));
  },

  async notifyAssignment(job, performedById) {
    if (!job?.assignedTo?.email) return;

    try {
      const assignedBy = performedById
        ? await prisma.user.findUnique({
            where: { id: performedById },
            select: { name: true },
          })
        : null;

      await sendJobAssignmentEmail({
        toEmail: job.assignedTo.email,
        assigneeName: job.assignedTo.name,
        jobTitle: job.title,
        clientCompanyName: job.client?.companyName || null,
        jobLocation: job.location,
        jobType: job.type,
        jobStatus: job.status,
        openings: job.openings,
        assignedByName: assignedBy?.name || null,
        senderUserId: performedById,
      });

      if (job.assignedToId) {
        await createAlertNotification(job.assignedToId, 'job.assigned', {
          category: 'JOB',
          title: 'Job assigned to you',
          description: `${job.title || 'A job'} was assigned to you${
            assignedBy?.name ? ` by ${assignedBy.name}` : ''
          }.`,
          actionLabel: 'Open job',
          actionPath: `/job?jobId=${job.id}`,
          entityType: 'JOB',
          entityId: job.id,
        });
      }
    } catch (emailError) {
      console.error('Failed to send job assignment email:', emailError);
    }
  },

  async getAll(req) {
    // Never block Jobs list/search on client dedupe (was a major latency source).
    void mergeDuplicateClientsByCompanyName().catch((err) => {
      console.warn('Client duplicate merge skipped:', err?.message || err);
    });
    const { page, limit, skip } = getPaginationParams(req);
    const { status, clientId, assignedToId, search, mine, ids } = req.query;
    const placementPicker =
      req.query?.placementPicker === 'true' ||
      req.query?.placementPicker === '1' ||
      req.query?.placementPicker === true;

    const hasSearch = Boolean(String(search || '').trim());
    const hasIds = Boolean(String(ids || '').trim());
    // Pipeline repair is one-time and expensive — skip on search/id/picker requests.
    if (!hasSearch && !hasIds && !placementPicker) {
      await ensureOrgPipelineTemplateRepairOnce();
    }

    const where = {};
    // Default Jobs page: keep working pipeline only (hide Closed / Closed Won / Closed not Won / Duplicate).
    // Pass ?status=CLOSED or ?status=FILLED (or any single status) to include closed outcomes.
    // Pass ?status=ALL for pickers (manual placement, etc.) so every accessible job is listed.
    // When fetching by explicit ids (smart search), do not hide closed jobs.
    if (status) {
      const statusRaw = String(status).trim().toUpperCase();
      if (statusRaw && statusRaw !== 'ALL' && statusRaw !== '*') {
        const statusList = statusRaw
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        if (statusList.length > 1) where.status = { in: statusList };
        else if (statusList.length === 1) where.status = statusList[0];
      }
    } else if (!ids) {
      where.status = { in: ['OPEN', 'ON_HOLD', 'DRAFT'] };
    }

    // Some legacy rows may exist with `clientId: null`.
    // `Job.clientId` is optional in Prisma now, so we should avoid filtering logic.
    // Also sanitize query values like the string "null".
    const safeClientId = clientId && clientId !== 'null' ? clientId : undefined;
    const safeAssignedToId = assignedToId && assignedToId !== 'null' ? assignedToId : undefined;

    if (safeClientId) where.clientId = safeClientId;

    if (safeAssignedToId) where.assignedToId = safeAssignedToId;

    // Jobs page: only jobs created by the authenticated user (no seeded/dummy rows unless they match)
    const mineFilter = mine === 'true' || mine === '1';
    const ownCompanyClientId = await resolveOwnCompanyClientId();
    const visibilityOr = [];
    if (mineFilter && req.user?.id) {
      where.createdById = req.user.id;
    } else if (!canViewAllJobs(req) && req.user?.id) {
      const org = await getRequestOrgScope(req);
      if (!isOrgHeadPurpose(org)) {
        visibilityOr.push(...buildJobVisibilityOr(req.user.id));
        const ownCompany = ownCompanyJobsVisible(org, ownCompanyClientId);
        if (ownCompany) visibilityOr.push(ownCompany);
      }
    }
    if (search) {
      const searchWhere = buildJobListSearchWhere(search);
      const andParts = [];
      if (visibilityOr.length) andParts.push({ OR: visibilityOr });
      if (searchWhere) andParts.push(searchWhere);
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), ...andParts];
    } else if (visibilityOr.length) {
      where.OR = visibilityOr;
    }
    const superAdminScope = buildSuperAdminOwnerScope(req, ['createdById', 'assignedToId']);
    let scopedWhere = mergeWhereWithScope(where, superAdminScope);
    scopedWhere = await mergeJobOrgScope(scopedWhere, req, ownCompanyClientId);
    // Recycle Bin: hide soft-deleted rows from the normal Jobs page.
    // `not: true` matches false, null, and missing-field documents (legacy rows from before
    // the soft-delete column existed) without tripping Prisma's "Argument isDeleted is missing".
    scopedWhere = { AND: [scopedWhere, { isDeleted: { not: true } }] };

    let idListOrder = null;
    if (ids) {
      const idList = String(ids)
        .split(',')
        .map((value) => value.trim())
        .filter((value) => /^[a-fA-F0-9]{24}$/.test(value));
      if (idList.length) {
        idListOrder = idList;
        scopedWhere = { AND: [scopedWhere, { id: { in: idList } }] };
      }
    }

    // Manual placement drawer: lean id/title/client/salary only (high limit, no heavy includes).
    if (placementPicker) {
      const pickerLimit = Math.min(
        Math.max(Number.parseInt(String(req.query.limit || '1000'), 10) || 1000, 1),
        2000,
      );
      const pickerPage = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const pickerSkip = (pickerPage - 1) * pickerLimit;
      const [pickerJobs, pickerTotal] = await Promise.all([
        prisma.job.findMany({
          where: scopedWhere,
          skip: pickerSkip,
          take: pickerLimit,
          select: {
            id: true,
            title: true,
            clientId: true,
            salary: true,
            client: { select: { id: true, companyName: true } },
          },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.job.count({ where: scopedWhere }),
      ]);
      return formatPaginationResponse(pickerJobs, pickerPage, pickerLimit, pickerTotal);
    }

    // Slim list select: omit nested Prisma `_count` (batched after page fetch) and
    // heavy JSON/text blobs unused by the Jobs table (form schema, distribution, etc.).
    // JOBS_LIST_HEAVY=1 (testing A/B only) restores pre-slim nested `_count` include.
    const useHeavyList = Boolean(env.JOBS_LIST_HEAVY) && !env.TJD_ENABLED;
    const jobListClientSelect = {
      id: true,
      companyName: true,
      logo: true,
      emails: true,
      teamMemberEmail: true,
      // Skip nested contacts on search — big latency win while typing.
      ...(hasSearch || hasIds
        ? {}
        : {
            contacts: {
              where: { status: 'ACTIVE' },
              orderBy: { updatedAt: 'desc' },
              take: 10,
              select: { email: true, contactType: true },
            },
          }),
    };
    const jobListSelect = useHeavyList
      ? null
      : {
          id: true,
          title: true,
          description: true,
          overview: true,
          requirements: true,
          skills: true,
          preferredSkills: true,
          keyResponsibilities: true,
          candidateRequirements: true,
          benefits: true,
          location: true,
          type: true,
          status: true,
          statusLabel: true,
          clientId: true,
          assignedToId: true,
          createdById: true,
          managerId: true,
          orgUnitId: true,
          participantIds: true,
          openings: true,
          experienceRequired: true,
          education: true,
          hiringManager: true,
          hiringManagerId: true,
          department: true,
          jobCategory: true,
          jobLocationType: true,
          hot: true,
          aiMatch: true,
          noCandidates: true,
          slaRisk: true,
          expectedClosureDate: true,
          workMode: true,
          priority: true,
          nationality: true,
          country: true,
          state: true,
          city: true,
          forecastRevenue: true,
          salary: true,
          supportingRecruiters: true,
          applicationFormEnabled: true,
          applyLinkToken: true,
          showClientNamePublicly: true,
          hqHideClientName: true,
          postingCompanyName: true,
          visibility: true,
          publishToAdzuna: true,
          publishToCareerjet: true,
          firstPublishedAt: true,
          postedDate: true,
          createdAt: true,
          updatedAt: true,
          isDeleted: true,
          client: { select: jobListClientSelect },
          assignedTo: { select: JOB_ASSIGNEE_SELECT },
          manager: { select: { id: true, name: true, email: true } },
          createdBy: { select: USER_BRIEF_SELECT },
          pipelineStages: {
            select: {
              id: true,
              name: true,
              order: true,
              color: true,
              systemRole: true,
            },
            orderBy: { order: 'asc' },
          },
        };
    const jobListInclude = useHeavyList
      ? {
          client: { select: jobListClientSelect },
          assignedTo: { select: JOB_ASSIGNEE_SELECT },
          manager: { select: { id: true, name: true, email: true } },
          createdBy: { select: USER_BRIEF_SELECT },
          pipelineStages: {
            select: {
              id: true,
              name: true,
              order: true,
              color: true,
              systemRole: true,
              _count: { select: { entries: true } },
            },
            orderBy: { order: 'asc' },
          },
          _count: {
            select: { matches: true, interviews: true, placements: true, applications: true },
          },
        }
      : null;

    const orgScope = await getRequestOrgScope(req);
    let jobs;
    let total;
    const jobFindArgs = useHeavyList
      ? { include: jobListInclude }
      : { select: jobListSelect };
    const loadPagedJobs = () =>
      Promise.all([
        prisma.job.findMany({
          where: scopedWhere,
          skip,
          take: limit,
          ...jobFindArgs,
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        prisma.job.count({ where: scopedWhere }),
      ]);
    const loadJobsByOrderedIds = async (pageIds, pageTotal) => {
      total = pageTotal;
      jobs = pageIds.length
        ? await prisma.job.findMany({
            where: { AND: [scopedWhere, { id: { in: pageIds } }] },
            ...jobFindArgs,
          })
        : [];
      const order = new Map(pageIds.map((id, index) => [id, index]));
      jobs.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    };

    // Search search: rank title/client/skills hits above description-only matches.
    if (search && String(search).trim()) {
      try {
        const ranked = await loadRankedJobPage(scopedWhere, String(search).trim(), { skip, limit });
        await loadJobsByOrderedIds(ranked.pageIds, ranked.total);
      } catch (error) {
        console.error('[jobs] ranked search failed, using standard list', error);
        [jobs, total] = await loadPagedJobs();
      }
    } else if (idListOrder?.length) {
      // Smart Search ids arrive pre-ranked — page from the ordered list (no full-id scan).
      try {
        const pageIds = idListOrder.slice(skip, skip + limit);
        const [pageCount] = await Promise.all([prisma.job.count({ where: scopedWhere })]);
        await loadJobsByOrderedIds(pageIds, pageCount);
      } catch (error) {
        console.error('[jobs] ordered ids page load failed, using standard list', error);
        [jobs, total] = await loadPagedJobs();
      }
    } else {
      // Always page real job rows. Transfer-identity dedupe used to hide legitimate
      // openings that share title+client+location (HQ "all companies" view), which made
      // "Showing 1-N of N" disagree with the table and newly created jobs disappear.
      [jobs, total] = await loadPagedJobs();
    }

    if (jobs.length) {
      for (const job of jobs) {
        if (job.assignedTo) {
          job.assignedTo.name = formatUserDisplayName(job.assignedTo) || job.assignedTo.name;
        }
      }
      const jobIds = jobs.map((job) => job.id);
      const appliedCountMap = await getMergedAppliedCountByJobId(jobIds);
      const jobsWithRelationCounts = useHeavyList
        ? jobs
        : await attachJobListRelationCounts(jobs);
      const mergedJobs = attachAppliedCountsToJobs(jobsWithRelationCounts, appliedCountMap);
      const withAudit = await prepareListWithAuditMeta(mergedJobs, ENTITY_TYPES.JOB);
      return formatPaginationResponse(withAudit, page, limit, total);
    }

    const withAudit = await prepareListWithAuditMeta(jobs, ENTITY_TYPES.JOB);
    return formatPaginationResponse(withAudit, page, limit, total);
  },

  async getById(id, req = null) {
    let where = { id };
    const ownCompanyClientId = await resolveOwnCompanyClientId();
    const scope = buildSuperAdminOwnerScope(req, ['createdById', 'assignedToId']);
    where = mergeWhereWithScope(where, scope);
    where = await mergeJobOrgScope(where, req, ownCompanyClientId);
    if (!canViewAllJobs(req) && req?.user?.id) {
      const org = await getRequestOrgScope(req);
      if (!isOrgHeadPurpose(org)) {
        const visibilityOr = [...buildJobVisibilityOr(req.user.id)];
        const ownCompany = ownCompanyJobsVisible(org, ownCompanyClientId);
        if (ownCompany) visibilityOr.push(ownCompany);
        where = mergeWhereWithScope(where, { OR: visibilityOr });
      }
    }

    const leanDrawer = Boolean(env.JOB_DRAWER_LEAN_ENABLED);
    const jobInclude = leanDrawer
      ? {
          client: {
            select: {
              id: true,
              companyName: true,
              logo: true,
              industry: true,
              status: true,
              assignedToId: true,
              emails: true,
              teamMemberEmail: true,
            },
          },
          assignedTo: { select: JOB_ASSIGNEE_SELECT },
          createdBy: { select: USER_BRIEF_SELECT },
          manager: { select: { id: true, name: true, email: true } },
          // Stages only — entries/matches load via Pipeline / Candidates tabs.
          pipelineStages: {
            select: {
              id: true,
              name: true,
              order: true,
              color: true,
              systemRole: true,
            },
            orderBy: { order: 'asc' },
          },
          notes: {
            include: {
              createdBy: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
          files: {
            include: {
              uploadedBy: {
                select: { id: true, name: true, email: true },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        }
      : {
          client: true,
          assignedTo: {
            select: JOB_ASSIGNEE_SELECT,
          },
          createdBy: {
            select: USER_BRIEF_SELECT,
          },
          manager: {
            select: { id: true, name: true, email: true },
          },
          pipelineStages: {
            include: {
              entries: {
                include: {
                  candidate: {
                    select: { id: true, firstName: true, lastName: true, email: true, avatar: true },
                  },
                },
              },
            },
            orderBy: { order: 'asc' },
          },
          matches: {
            include: {
              candidate: true,
            },
          },
          applications: {
            include: {
              candidate: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                },
              },
            },
            orderBy: { appliedAt: 'desc' },
          },
          interviews: {
            include: {
              candidate: {
                select: { id: true, firstName: true, lastName: true, email: true },
              },
            },
          },
          notes: {
            include: {
              createdBy: {
                select: { id: true, name: true, email: true, avatar: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
          files: {
            include: {
              uploadedBy: {
                select: { id: true, name: true, email: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          },
        };

    // Drop dangling candidate FKs before include — Mongo has no referential integrity.
    // Lean drawer skips prune-on-every-open (keep prune on missing-candidate retry).
    if (!leanDrawer) {
      await pruneOrphanedCandidateLinks(prisma, { jobId: id });
    }

    let job;
    try {
      job = await prisma.job.findFirst({
        where,
        include: jobInclude,
      });
    } catch (error) {
      if (!isMissingRequiredCandidateError(error)) throw error;
      await pruneOrphanedCandidateLinks(prisma, { jobId: id });
      job = await prisma.job.findFirst({
        where,
        include: jobInclude,
      });
    }

    if (!job) return null;

    const appliedCountMap = await getMergedAppliedCountByJobId([id]);
    const appliedCount = Number(appliedCountMap.get(id) || 0);
    const baseWithApplied = {
      ...job,
      appliedCount,
      pipelineStages: hydrateAppliedPipelineStageCounts(job.pipelineStages, appliedCount),
      _count: {
        ...(job._count || {}),
        applications: Math.max(
          Number(job._count?.applications || 0),
          Array.isArray(job.applications) ? job.applications.length : 0,
          appliedCount
        ),
      },
    };

    if (!isTenantScopedRequest()) {
      const withAudit = await attachAuditMetaToEntity(baseWithApplied, ENTITY_TYPES.JOB);
      return enrichJobWithAssessments(withAudit);
    }

    const portalPrisma = getJobPortalPrismaClient();
    await pruneOrphanedCandidateLinks(portalPrisma, { jobId: id });

    let portalJob;
    try {
      portalJob = await portalPrisma.job.findUnique({
        where: { id },
        include: {
          matches: {
            include: {
              candidate: true,
            },
          },
          applications: {
            include: {
              candidate: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                },
              },
            },
            orderBy: { appliedAt: 'desc' },
          },
        },
      });
    } catch (error) {
      if (!isMissingRequiredCandidateError(error)) throw error;
      await pruneOrphanedCandidateLinks(portalPrisma, { jobId: id });
      portalJob = await portalPrisma.job.findUnique({
        where: { id },
        include: {
          matches: {
            include: {
              candidate: true,
            },
          },
          applications: {
            include: {
              candidate: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                },
              },
            },
            orderBy: { appliedAt: 'desc' },
          },
        },
      });
    }

    if (!portalJob?.matches?.length && !portalJob?.applications?.length) {
      const withAudit = await attachAuditMetaToEntity(baseWithApplied, ENTITY_TYPES.JOB);
      return enrichJobWithAssessments(withAudit);
    }

    const mergedMatches = mergeJobMatches(job.matches || [], portalJob.matches || []);
    const mergedApplications = mergeJobApplications(job.applications || [], portalJob.applications || []);
    const mergedAppliedCount = mergedApplications.length || mergedMatches.length || appliedCount;

    const mergedJob = {
      ...baseWithApplied,
      matches: mergedMatches,
      applications: mergedApplications,
      appliedCount: mergedAppliedCount,
      pipelineStages: hydrateAppliedPipelineStageCounts(
        baseWithApplied.pipelineStages,
        mergedAppliedCount
      ),
      _count: {
        matches: mergedMatches.length,
        applications: mergedApplications.length,
        interviews: Array.isArray(job.interviews) ? job.interviews.length : 0,
        placements: Array.isArray(job.placements) ? job.placements.length : 0,
      },
    };
    const withAudit = await attachAuditMetaToEntity(mergedJob, ENTITY_TYPES.JOB);
    return enrichJobWithAssessments(withAudit);
  },

  async create(data, createdByUserId, req = null) {
    await assertCanCreateJob();

    // Freemium quota: creating a job with a live status IS a publish — the
    // wizard's last step is literally "Publish Job". When the month is full the
    // job is still saved as a draft so no form work is lost; the 402 payload
    // carries the draft jobId for the Premium modal's post-pay republish.
    const publishIntent = String(data.status || 'OPEN').trim().toUpperCase() === 'OPEN';
    const publishCheck = publishIntent ? await checkJobPublishAllowance() : null;
    const publishBlocked = Boolean(publishCheck && !publishCheck.allowed);

    // Utility function to remove undefined values
    const removeUndefined = (obj) => {
      return Object.fromEntries(
        Object.entries(obj).filter(([, value]) => value !== undefined)
      );
    };

    const jobData = removeUndefined({
      title: data.title,
      description: data.description,
      overview: data.overview,
      requirements: data.requirements || [],
      skills: data.skills || [],
      preferredSkills: data.preferredSkills || [],
      keyResponsibilities: data.keyResponsibilities || [],
      candidateRequirements: data.candidateRequirements || [],
      location: data.location,
      type: data.type || 'FULL_TIME',
      status: data.status || 'OPEN', // Default to OPEN when creating from client drawer
      statusLabel:
        data.statusLabel !== undefined
          ? data.statusLabel
            ? String(data.statusLabel).trim() || null
            : null
          : undefined,
      openings: data.openings || 1,
      salary: normalizeSalaryData(data.salary),
      experienceRequired: data.experienceRequired,
      education: data.education,
      benefits: data.benefits || [],
      postedDate: data.postedDate ? new Date(data.postedDate) : null,
      hiringManager: data.hiringManager,
      hiringManagerId: data.hiringManagerId, // Support hiringManagerId from frontend
      department: data.department,
      jobCategory: data.jobCategory,
      jobLocationType: data.jobLocationType,
      workMode: data.workMode || data.jobLocationType,
      expectedClosureDate: data.expectedClosureDate ? new Date(data.expectedClosureDate) : null,
      jdFileName: data.jdFileName,
      hot: data.hot || false,
      aiMatch: data.aiMatch || false,
      noCandidates: data.noCandidates || false,
      slaRisk: data.slaRisk || false,
      applicationFormEnabled: data.applicationFormEnabled || false,
      applicationFormLogo: data.applicationFormLogo,
      applicationFormQuestions: data.applicationFormQuestions || [],
      applicationFormNote: data.applicationFormNote,
      applicationFormSchema: resolveApplicationFormSchemaFromPayload(data),
      distributionPlatforms: data.distributionPlatforms,
      priority: data.priority,
      nationality: data.nationality,
      country: data.country,
      state: data.state,
      city: data.city,
      forecastRevenue: data.forecastRevenue,
      videoMediaLink: data.videoMediaLink,
      languages: data.languages,
      supportingRecruiters: data.supportingRecruiters,
      showClientNamePublicly: data.showClientNamePublicly !== false,
      publicFieldVisibility:
        data.publicFieldVisibility && typeof data.publicFieldVisibility === 'object'
          ? normalizePublicFieldVisibility(data.publicFieldVisibility, null)
          : null,
      postingCompanyName: String(data.postingCompanyName || '').trim() || null,
    });

    if (publishBlocked) {
      jobData.status = 'DRAFT';
      jobData.statusLabel = 'Draft';
    } else if (publishIntent) {
      jobData.firstPublishedAt = new Date();
    }

    if (data.clientId) {
      const liveClient = await prisma.client.findFirst({
        where: { id: data.clientId, isDeleted: { not: true } },
        select: { id: true },
      });
      if (!liveClient?.id) {
        throw new Error('Selected client was not found. Refresh and pick the existing client.');
      }
      jobData.client = { connect: { id: liveClient.id } };
      void markClientRecruitmentEnabledFromJob(liveClient.id, createdByUserId);
    }

    if (data.assignedToId) {
      if (createdByUserId) {
        await assertCanAssignCrm(createdByUserId, data.assignedToId, { req, modules: ['Jobs'] });
      }
      jobData.assignedTo = { connect: { id: data.assignedToId } };
    }
    if (createdByUserId && Array.isArray(data.supportingRecruiters)) {
      for (const recruiterId of data.supportingRecruiters) {
        if (recruiterId) {
          await assertCanAssignCrm(createdByUserId, recruiterId, { req, modules: ['Jobs'] });
        }
      }
    }

    if (data.managerId) {
      jobData.manager = { connect: { id: data.managerId } };
    }

    if (createdByUserId) {
      jobData.createdBy = { connect: { id: createdByUserId } };
    }

    jobData.participantIds = appendParticipantIds(
      buildInitialParticipantIds(createdByUserId, data.assignedToId),
      data.managerId,
      ...(Array.isArray(data.supportingRecruiters) ? data.supportingRecruiters : []),
    );

    const ownCompanyClientId = await resolveOwnCompanyClientId();
    const isOwnCompanyJob =
      ownCompanyClientId && data.clientId && String(data.clientId) === String(ownCompanyClientId);
    const postedOrgUnitId = await resolvePostedOrgUnitId(data);
    if (postedOrgUnitId) {
      jobData.orgUnitId = postedOrgUnitId;
    } else if (!isOwnCompanyJob) {
      const writeOrgUnitId = req ? await resolveWriteOrgUnitId(req).catch(() => null) : null;
      if (writeOrgUnitId) jobData.orgUnitId = writeOrgUnitId;
    }

    // Log data being stored
    dbLogger.logCreate('JOB', jobData);

    const job = await prisma.job.create({
      data: jobData,
      include: {
        client: {
          select: { id: true, companyName: true, industry: true, logo: true },
        },
        assignedTo: {
          select: JOB_ASSIGNEE_SELECT,
        },
      },
    });

    // Create pipeline stages when provided, or seed from org default template (agency + standalone).
    let pipelineStages = Array.isArray(data.pipelineStages) ? data.pipelineStages : [];
    if (pipelineStages.length === 0) {
      try {
        pipelineStages = await getDefaultPipelineTemplate();
      } catch (modeErr) {
        console.warn('[job.create] default pipeline template read failed, skipping seed:', modeErr?.message || modeErr);
      }
    }
    if (pipelineStages.length > 0) {
      const stagesToCreate = pipelineStages.map((stage, index) => {
        const name = typeof stage === 'string' ? stage : stage.name || `Stage ${index + 1}`;
        const order = typeof stage === 'object' && stage.order != null ? Number(stage.order) : index + 1;
        const color =
          typeof stage === 'object' && stage.color
            ? String(stage.color)
            : getStageColor(name);
        const systemRoleRaw =
          typeof stage === 'object' && stage.systemRole != null && String(stage.systemRole).trim()
            ? String(stage.systemRole).trim().toUpperCase()
            : null;
        return {
          name,
          order,
          color,
          jobId: job.id,
          systemRole: systemRoleRaw,
        };
      });

      await Promise.all(
        stagesToCreate.map((row) =>
          prisma.pipelineStage.create({
            data: row,
          })
        )
      );
    }

    // Log created job with ID
    console.log(`✅ Job created successfully with ID: ${job.id}\n`);

    if (createdByUserId) {
      await activityService.logJobCreated({
        entityId: job.id,
        performedById: createdByUserId,
        entityName: job.title,
        metadata: {
          status: job.status,
          clientId: job.clientId || null,
        },
        clientId: job.clientId || undefined,
      });
    }

    if (job.assignedToId) {
      await this.notifyAssignment(job, createdByUserId);
    }

    if (Array.isArray(data.preScreenAssessments)) {
      await preScreenAssessmentService.replaceJobLinks(job.id, data.preScreenAssessments);
    }

    const recruiterProfile = await resolveRecruiterProfileForJob(job);
    await persistTenantJobPublicProfile(job.id, {
      aboutCompany: data.aboutCompany ?? null,
      recruiterProfile,
      postingCompanyName: data.postingCompanyName ?? job.postingCompanyName ?? null,
    });
    job.aboutCompany = String(data.aboutCompany || '').trim() || null;
    job.recruiterProfile = recruiterProfile;
    job.postingCompanyName = String(data.postingCompanyName || job.postingCompanyName || '').trim() || null;

    try {
      const platforms = data.distributionPlatforms || job.distributionPlatforms;
      if (publishBlocked) {
        // Publish refused by quota — keep the draft tenant-internal so it is
        // not listed publicly before the tenant upgrades and republishes.
      } else if (shouldPublishJobToHryantraPortal(platforms)) {
        await syncJobToPortal(job, data);
        if (String(job.status || '').toUpperCase() === 'OPEN') {
          queueCandidateJobMatchAlerts(job.id);
        }
      } else {
        console.log(
          `[job.create] Skipping Phase 1 portal mirror for job ${job.id} (HRyantra job board not selected)`,
        );
      }
    } catch (syncError) {
      console.error(`Failed to sync job ${job.id} to job portal DB:`, syncError?.message || syncError);
    }

    queueAiEntryRecommendation({
      entityType: 'JOB',
      entityId: job.id,
      entityLabel: job.title || 'Job',
      snapshot: buildEntitySnapshot('JOB', job),
      recipientUserId: job.assignedToId || createdByUserId,
      actorUserId: createdByUserId,
      trigger: 'create',
    });

    if (publishBlocked) {
      throw buildJobPublishQuotaError(publishCheck.quota, { jobId: job.id, draftSaved: true });
    }

    void tjdSyncService.syncFromJobWrite(job.id).catch((err) => {
      console.warn('[tjd] create sync skipped:', err?.message || err);
    });

    return enrichJobWithAssessments(job);
  },

  async update(id, data, req = null) {
    const currentJob = await prisma.job.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        overview: true,
        requirements: true,
        skills: true,
        preferredSkills: true,
        keyResponsibilities: true,
        location: true,
        type: true,
        status: true,
        clientId: true,
        assignedToId: true,
        managerId: true,
        createdById: true,
        participantIds: true,
        openings: true,
        salary: true,
        experienceRequired: true,
        education: true,
        benefits: true,
        postedDate: true,
        firstPublishedAt: true,
        createdAt: true,
        hiringManager: true,
        hiringManagerId: true,
        department: true,
        jobCategory: true,
        jobLocationType: true,
        expectedClosureDate: true,
        jdFileName: true,
        hot: true,
        aiMatch: true,
        noCandidates: true,
        slaRisk: true,
        workMode: true,
        priority: true,
        visibility: true,
        showClientNamePublicly: true,
        hqHideClientName: true,
        publicFieldVisibility: true,
        distributionPlatforms: true,
        supportingRecruiters: true,
        applicationFormEnabled: true,
        applicationFormLogo: true,
        applicationFormQuestions: true,
        applicationFormNote: true,
      },
    });

    if (!currentJob) {
      throw new Error('Job not found');
    }

    const actorUserId = data.performedById || req?.user?.id || null;
    if (actorUserId && data.assignedToId !== undefined && data.assignedToId) {
      const nextAssignee = String(data.assignedToId || '').trim();
      const previousAssignee = String(currentJob.assignedToId || '').trim();
      if (nextAssignee && nextAssignee !== previousAssignee) {
        await assertCanAssignCrm(actorUserId, nextAssignee, { req, modules: ['Jobs'] });
      }
    }
    if (actorUserId && Array.isArray(data.supportingRecruiters)) {
      const previousSupporting = new Set(
        (Array.isArray(currentJob.supportingRecruiters) ? currentJob.supportingRecruiters : [])
          .map((id) => String(id || '').trim())
          .filter(Boolean),
      );
      for (const recruiterId of data.supportingRecruiters) {
        const nextId = String(recruiterId || '').trim();
        if (nextId && !previousSupporting.has(nextId)) {
          await assertCanAssignCrm(actorUserId, nextId, { req, modules: ['Jobs'] });
        }
      }
    }

    const requestedStatusRaw =
      data.status !== undefined
        ? data.status
        : data.statusLabel
          ? resolveJobStatusEnumFromLabel(data.statusLabel)
          : undefined;
    const requestedStatus =
      requestedStatusRaw != null ? String(requestedStatusRaw).toUpperCase() : undefined;
    const existingStatus = String(currentJob.status || '').toUpperCase();
    const nextLabel = data.statusLabel != null ? String(data.statusLabel).trim().toLowerCase() : '';
    const revertingToDraft =
      requestedStatus === 'DRAFT' || nextLabel === 'draft';
    if (revertingToDraft && existingStatus && existingStatus !== 'DRAFT') {
      throw new Error('Once a job is Active, it cannot be set back to Draft');
    }

    // Freemium quota: only the FIRST transition to OPEN consumes a monthly
    // slot. Re-opens (status already stamped) and edits while live are free.
    const publishCharge = resolveJobPublishCharge({
      existingStatus,
      firstPublishedAt: currentJob.firstPublishedAt,
      requestedStatus,
    });
    const publishCheck = publishCharge === 'first-publish' ? await checkJobPublishAllowance() : null;
    const publishBlocked = Boolean(publishCheck && !publishCheck.allowed);

    // Utility function to remove undefined values
    const removeUndefined = (obj) => {
      return Object.fromEntries(
        Object.entries(obj).filter(([, value]) => value !== undefined)
      );
    };

    const nextPublicVisibility =
      data.publicFieldVisibility && typeof data.publicFieldVisibility === 'object'
        ? normalizePublicFieldVisibility(
            data.publicFieldVisibility,
            currentJob.publicFieldVisibility,
          )
        : currentJob.publicFieldVisibility;
    const useRawJdHtml = Boolean(
      nextPublicVisibility &&
        typeof nextPublicVisibility === 'object' &&
        nextPublicVisibility.useRawJdHtml === true,
    );
    const hasIncomingDescription =
      data.description !== undefined && String(data.description || '').trim().length > 0;
    const preserveIncomingDescription =
      hasIncomingDescription && (useRawJdHtml || data.preserveDescriptionHtml === true);

    const nextTitle = data.title !== undefined ? data.title : currentJob.title;
    const nextOverview = data.overview !== undefined ? data.overview : currentJob.overview;
    const nextResponsibilities =
      data.keyResponsibilities !== undefined
        ? data.keyResponsibilities
        : currentJob.keyResponsibilities;
    const nextRequirements =
      data.requirements !== undefined ? data.requirements : currentJob.requirements;
    const nextCandidateRequirements =
      data.candidateRequirements !== undefined
        ? data.candidateRequirements
        : currentJob.candidateRequirements;
    const nextBenefits = data.benefits !== undefined ? data.benefits : currentJob.benefits;
    const nextSkills = data.skills !== undefined ? data.skills : currentJob.skills;
    const nextDescriptionFallback =
      data.description !== undefined ? data.description : currentJob.description;
    const composedDescription = composeJobDescriptionHtml({
      title: nextTitle,
      overview: nextOverview,
      keyResponsibilities: nextResponsibilities,
      requirements: nextRequirements,
      candidateRequirements: nextCandidateRequirements,
      benefits: nextBenefits,
      skills: nextSkills,
      fallbackDescription: nextDescriptionFallback,
    });

    const updateData = removeUndefined({
      title: data.title,
      description: preserveIncomingDescription
        ? String(data.description).trim()
        : data.description !== undefined ||
            data.keyResponsibilities !== undefined ||
            data.requirements !== undefined ||
            data.candidateRequirements !== undefined ||
            data.benefits !== undefined ||
            data.skills !== undefined ||
            data.overview !== undefined
          ? composedDescription
          : undefined,
      overview: data.overview,
      requirements: data.requirements,
      skills: data.skills,
      preferredSkills: data.preferredSkills,
      keyResponsibilities: data.keyResponsibilities,
      candidateRequirements: data.candidateRequirements,
      location: data.location,
      type: data.type,
      status: data.status,
      statusLabel:
        data.statusLabel !== undefined
          ? data.statusLabel
            ? String(data.statusLabel).trim() || null
            : null
          : undefined,
      clientId: data.clientId,
      assignedToId: data.assignedToId,
      openings: data.openings,
      salary: normalizeSalaryData(data.salary),
      experienceRequired: data.experienceRequired,
      education: data.education,
      benefits: data.benefits,
      postedDate: data.postedDate ? new Date(data.postedDate) : undefined,
      hiringManager: data.hiringManager,
      hiringManagerId: data.hiringManagerId,
      department: data.department,
      jobCategory: data.jobCategory,
      jobLocationType: data.jobLocationType,
      expectedClosureDate: data.expectedClosureDate ? new Date(data.expectedClosureDate) : undefined,
      jdFileName: data.jdFileName,
      hot: data.hot,
      aiMatch: data.aiMatch,
      noCandidates: data.noCandidates,
      slaRisk: data.slaRisk,
      workMode: data.workMode,
      priority: data.priority,
      visibility: data.visibility,
      showClientNamePublicly:
        data.showClientNamePublicly === undefined
          ? undefined
          : data.showClientNamePublicly !== false,
      publicFieldVisibility:
        data.publicFieldVisibility && typeof data.publicFieldVisibility === 'object'
          ? nextPublicVisibility
          : undefined,
      distributionPlatforms: data.distributionPlatforms,
      supportingRecruiters: data.supportingRecruiters,
      applicationFormEnabled: data.applicationFormEnabled,
      applicationFormLogo: data.applicationFormLogo,
      applicationFormQuestions: data.applicationFormQuestions,
      applicationFormNote: data.applicationFormNote,
      applicationFormSchema:
        data.applicationFormSchema !== undefined
          ? resolveApplicationFormSchemaFromPayload(data)
          : undefined,
      nationality: data.nationality,
      country: data.country,
      state: data.state,
      city: data.city,
      forecastRevenue: data.forecastRevenue,
      videoMediaLink: data.videoMediaLink,
      languages: data.languages,
      managerId:
        data.managerId === undefined
          ? undefined
          : data.managerId
            ? String(data.managerId).trim() || null
            : null,
      postingCompanyName:
        data.postingCompanyName === undefined
          ? undefined
          : String(data.postingCompanyName || '').trim() || null,
      orgUnitId: data.orgUnitId === undefined ? undefined : (await resolvePostedOrgUnitId(data)) || null,
    });

    // HQ lock wins: a tenant edit can never re-expose a client name HQ has hidden.
    if (currentJob.hqHideClientName === true) {
      delete updateData.showClientNamePublicly;
      if (updateData.publicFieldVisibility && typeof updateData.publicFieldVisibility === 'object') {
        updateData.publicFieldVisibility.client = false;
      }
    }

    // Legacy rows published before firstPublishedAt existed: a job that is
    // already live was provably published — stamp its original date so a later
    // close → re-open does not consume another slot.
    if (!currentJob.firstPublishedAt && existingStatus === 'OPEN') {
      updateData.firstPublishedAt = currentJob.postedDate || currentJob.createdAt || new Date();
    }
    if (publishBlocked) {
      // Rejected publish — strip the status change; the job stays a draft.
      delete updateData.status;
      delete updateData.statusLabel;
    } else if (publishCharge === 'first-publish') {
      updateData.firstPublishedAt = new Date();
    }

    // Log data being updated
    dbLogger.logUpdate('JOB', id, updateData);

    const hasFieldUpdates = Object.keys(updateData).length > 0;
    const hasPipelineStageUpdates = Array.isArray(data.pipelineStages);

    if (publishBlocked) {
      // Still persist the non-status edits so the draft keeps the latest work;
      // pipeline-stage writes are part of the rejected publish and are retried
      // after upgrade (the 402 payload carries the Premium modal data).
      if (hasFieldUpdates) {
        try {
          await prisma.job.update({ where: { id }, data: updateData });
        } catch (draftSaveError) {
          console.warn(
            `[job.update] draft save during rejected publish failed for job ${id}:`,
            draftSaveError?.message || draftSaveError,
          );
        }
      }
      throw buildJobPublishQuotaError(publishCheck.quota, { jobId: id, draftSaved: true });
    }

    if (!hasFieldUpdates && !hasPipelineStageUpdates) {
      if (Array.isArray(data.preScreenAssessments)) {
        await preScreenAssessmentService.replaceJobLinks(id, data.preScreenAssessments);
        return enrichJobWithAssessments(currentJob);
      }
      return enrichJobWithAssessments(currentJob);
    }

    stampVisibilityOnAssigneeChange({
      updateData,
      previous: currentJob,
      performerId: data.performedById || req?.user?.id,
    });

    if (updateData.managerId !== undefined) {
      const prevManager = String(currentJob.managerId || '').trim();
      const nextManager = String(updateData.managerId || '').trim();
      if (prevManager !== nextManager) {
        updateData.participantIds = appendParticipantIds(
          updateData.participantIds || currentJob.participantIds,
          prevManager,
          nextManager,
          data.performedById || req?.user?.id,
          currentJob.createdById,
        );
      }
    }

    if (Array.isArray(updateData.supportingRecruiters)) {
      updateData.participantIds = appendParticipantIds(
        updateData.participantIds || currentJob.participantIds,
        ...(Array.isArray(currentJob.supportingRecruiters) ? currentJob.supportingRecruiters : []),
        ...updateData.supportingRecruiters,
        data.performedById || req?.user?.id,
        currentJob.createdById,
        currentJob.assignedToId,
        updateData.assignedToId,
      );
    }

    if (!hasPipelineStageUpdates) {
      const updatedJob = await prisma.job.update({
        where: { id },
        data: updateData,
        include: {
          client: {
            select: { id: true, companyName: true, industry: true, logo: true },
          },
          assignedTo: {
            select: JOB_ASSIGNEE_SELECT,
          },
        },
      });

      console.log(`âœ… Job updated successfully (ID: ${id})\n`);
      if (data.performedById && hasFieldUpdates) {
        await activityService.logJobFieldChanges({
          entityId: id,
          performedById: data.performedById,
          oldData: currentJob,
          newData: updateData,
          clientId: updatedJob.clientId || currentJob.clientId || undefined,
        });
      }

      if (
        data.assignedToId !== undefined &&
        data.assignedToId &&
        data.assignedToId !== currentJob.assignedToId
      ) {
        await this.notifyAssignment(updatedJob, data.performedById);
      }

      const nextStatus = String(updatedJob.status || '').toUpperCase();
      const prevStatus = String(currentJob.status || '').toUpperCase();
      if (
        ['CLOSED', 'FILLED'].includes(nextStatus) &&
        nextStatus !== prevStatus &&
        updatedJob?.assignedTo?.email
      ) {
        try {
          await sendJobClosedEmail({
            toEmail: updatedJob.assignedTo.email,
            recipientName: updatedJob.assignedTo.name,
            jobTitle: updatedJob.title,
            status: nextStatus,
            senderUserId: data.performedById,
          });
        } catch (emailErr) {
          console.warn('[job.update] job closed email failed:', emailErr?.message || emailErr);
        }
        try {
          const performer = data.performedById
            ? await prisma.user.findUnique({
                where: { id: data.performedById },
                select: { name: true, firstName: true, lastName: true, email: true },
              })
            : null;
          await notifyJobClosed({
            job: updatedJob,
            previousStatus: prevStatus,
            performedById: data.performedById,
            performedByName: personName(performer),
          });
        } catch (alertErr) {
          console.warn('[job.update] job closed alert failed:', alertErr?.message || alertErr);
        }
      }

      if (Array.isArray(data.preScreenAssessments)) {
        await preScreenAssessmentService.replaceJobLinks(id, data.preScreenAssessments);
      }

      const recruiterProfile = await resolveRecruiterProfileForJob(updatedJob);
      await persistTenantJobPublicProfile(id, {
        aboutCompany: data.aboutCompany !== undefined ? data.aboutCompany : updatedJob.aboutCompany,
        recruiterProfile,
        postingCompanyName:
          data.postingCompanyName !== undefined ? data.postingCompanyName : updatedJob.postingCompanyName,
      });
      updatedJob.aboutCompany =
        data.aboutCompany !== undefined
          ? String(data.aboutCompany || '').trim() || null
          : updatedJob.aboutCompany;
      updatedJob.recruiterProfile = recruiterProfile;

      try {
        await syncJobToPortal(updatedJob, data);
      } catch (syncError) {
        console.error(`Failed to sync job ${id} to job portal DB:`, syncError?.message || syncError);
      }

      // Status-only updates take this branch — without TJD write-through the Jobs
      // list (TJD_ENABLED=1) keeps showing the previous status after refresh.
      // Await so an immediate Jobs-list reload cannot race a stale TJD document.
      try {
        await tjdSyncService.syncFromJobWrite(id);
      } catch (err) {
        console.warn('[tjd] update sync skipped:', err?.message || err);
      }

      return enrichJobWithAssessments(updatedJob);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const savedJob = await tx.job.update({
        where: { id },
        data: updateData,
        include: {
          client: {
            select: { id: true, companyName: true, industry: true, logo: true },
          },
          assignedTo: {
            select: JOB_ASSIGNEE_SELECT,
          },
        },
      });

      if (hasPipelineStageUpdates) {
        const incoming = data.pipelineStages
          .map((stage, index) => ({
            id: stage?.id ? String(stage.id) : null,
            name: String(stage?.name || '').trim(),
            order: Number(stage?.order ?? index + 1),
            systemRole:
              stage?.systemRole != null && String(stage.systemRole).trim()
                ? String(stage.systemRole).trim().toUpperCase()
                : null,
          }))
          .filter((stage) => stage.name);

        if (incoming.length) {
          const existingStages = await tx.pipelineStage.findMany({
            where: { jobId: id },
            select: { id: true, name: true },
            orderBy: { order: 'asc' },
          });
          const existingIds = new Set(existingStages.map((s) => s.id));
          const existingStageNames = new Map(existingStages.map((stage) => [stage.id, stage.name]));

          // Upsert stages (update existing by id, create new otherwise)
          const keptIds = new Set();
          for (let idx = 0; idx < incoming.length; idx += 1) {
            const stage = incoming[idx];
            const order = idx + 1;
            const color = getStageColor(stage.name);
            if (stage.id && existingIds.has(stage.id)) {
              keptIds.add(stage.id);
              const previousName = existingStageNames.get(stage.id);
              await tx.pipelineStage.update({
                where: { id: stage.id },
                data: { name: stage.name, order, color, systemRole: stage.systemRole },
              });
              if (previousName && previousName !== stage.name) {
                const candidateIdsInStage = (
                  await tx.pipelineEntry.findMany({
                    where: { jobId: id, stageId: stage.id },
                    select: { candidateId: true },
                  })
                ).map((entry) => entry.candidateId);

                if (candidateIdsInStage.length) {
                  await tx.candidate.updateMany({
                    where: { id: { in: candidateIdsInStage } },
                    data: {
                      stage: stage.name,
                      lastActivity: new Date(),
                    },
                  });

                  await tx.match.updateMany({
                    where: { jobId: id, candidateId: { in: candidateIdsInStage } },
                    data: {
                      status: mapStageToMatchStatus(stage.name),
                    },
                  });
                }
              }
            } else {
              const created = await tx.pipelineStage.create({
                data: { name: stage.name, order, color, jobId: id, systemRole: stage.systemRole },
              });
              keptIds.add(created.id);
            }
          }

          // Re-home any entries from removed stages to the first kept stage
          const fallbackStageId = Array.from(keptIds.values())[0] || null;
          const toDelete = existingStages.map((s) => s.id).filter((stageId) => !keptIds.has(stageId));
          if (fallbackStageId && toDelete.length) {
            const fallbackStage = await tx.pipelineStage.findUnique({
              where: { id: fallbackStageId },
              select: { id: true, name: true },
            });

            await tx.pipelineEntry.updateMany({
              where: { jobId: id, stageId: { in: toDelete } },
              data: { stageId: fallbackStageId, movedAt: new Date() },
            });

            const movedCandidateIds = (
              await tx.pipelineEntry.findMany({
                where: { jobId: id, stageId: fallbackStageId },
                select: { candidateId: true },
              })
            ).map((entry) => entry.candidateId);

            if (fallbackStage?.name && movedCandidateIds.length) {
              await tx.candidate.updateMany({
                where: { id: { in: movedCandidateIds } },
                data: {
                  stage: fallbackStage.name,
                  lastActivity: new Date(),
                },
              });

              await tx.match.updateMany({
                where: { jobId: id, candidateId: { in: movedCandidateIds } },
                data: { status: mapStageToMatchStatus(fallbackStage.name) },
              });
            }
          }

          if (toDelete.length) {
            await tx.pipelineStage.deleteMany({
              where: { jobId: id, id: { in: toDelete } },
            });
          }
        } else {
          // Empty pipeline: remove all stages for this job
          await tx.pipelineStage.deleteMany({ where: { jobId: id } });
        }
      }

      return savedJob;
    }, {
      maxWait: 10000,
      timeout: 20000,
    });

    console.log(`✅ Job updated successfully (ID: ${id})\n`);

    const linkedClientId = updated?.clientId || data.clientId || currentJob.clientId;
    if (linkedClientId) {
      void markClientRecruitmentEnabledFromJob(linkedClientId, data.performedById);
    }

    if (data.performedById && hasFieldUpdates) {
      await activityService.logJobFieldChanges({
        entityId: id,
        performedById: data.performedById,
        oldData: currentJob,
        newData: updateData,
        clientId: updated.clientId || currentJob.clientId || undefined,
      });
    }

    if (
      data.assignedToId !== undefined &&
      data.assignedToId &&
      data.assignedToId !== currentJob.assignedToId
    ) {
      await this.notifyAssignment(updated, data.performedById);
    }

    const nextStatus = String(updated.status || '').toUpperCase();
    const prevStatus = String(currentJob.status || '').toUpperCase();
    if (
      ['CLOSED', 'FILLED'].includes(nextStatus) &&
      nextStatus !== prevStatus &&
      updated?.assignedTo?.email
    ) {
      try {
        await sendJobClosedEmail({
          toEmail: updated.assignedTo.email,
          recipientName: updated.assignedTo.name,
          jobTitle: updated.title,
          status: nextStatus,
          senderUserId: data.performedById,
        });
      } catch (emailErr) {
        console.warn('[job.update] job closed email failed:', emailErr?.message || emailErr);
      }
      try {
        const performer = data.performedById
          ? await prisma.user.findUnique({
              where: { id: data.performedById },
              select: { name: true, firstName: true, lastName: true, email: true },
            })
          : null;
        await notifyJobClosed({
          job: updated,
          previousStatus: prevStatus,
          performedById: data.performedById,
          performedByName: personName(performer),
        });
      } catch (alertErr) {
        console.warn('[job.update] job closed alert failed:', alertErr?.message || alertErr);
      }
    }

    if (Array.isArray(data.preScreenAssessments)) {
      await preScreenAssessmentService.replaceJobLinks(id, data.preScreenAssessments);
    }

    const recruiterProfile = await resolveRecruiterProfileForJob(updated);
    await persistTenantJobPublicProfile(id, {
      aboutCompany: data.aboutCompany !== undefined ? data.aboutCompany : updated.aboutCompany,
      recruiterProfile,
      postingCompanyName:
        data.postingCompanyName !== undefined ? data.postingCompanyName : updated.postingCompanyName,
    });
    updated.aboutCompany =
      data.aboutCompany !== undefined
        ? String(data.aboutCompany || '').trim() || null
        : updated.aboutCompany;
    updated.recruiterProfile = recruiterProfile;

    try {
      await syncJobToPortal(updated, data);
    } catch (syncError) {
      console.error(`Failed to sync job ${id} to job portal DB:`, syncError?.message || syncError);
    }

    void tjdSyncService.syncFromJobWrite(id).catch((err) => {
      console.warn('[tjd] update sync skipped:', err?.message || err);
    });

    return enrichJobWithAssessments(updated);
  },

  async delete(id, performedById) {
    // Soft delete — flips isDeleted=true so the job shows on the Recycle Bin and can be
    // restored. We also drop the mirrored row from the job-portal DB so public listings
    // hide the job immediately; the mirror is recreated on restore via the existing
    // create/update mirror flow if needed.
    const currentJob = await prisma.job.findFirst({
      where: { id, isDeleted: { not: true } },
      select: { id: true, title: true, clientId: true },
    });

    if (!currentJob) {
      throw new Error('Job not found');
    }

    try {
      await deleteMirroredJobForPhase1(id);
    } catch (syncErr) {
      console.error(`deleteMirroredJobForPhase1 failed for job ${id}:`, syncErr?.message || syncErr);
      throw new Error(
        syncErr?.message
          ? `Could not remove job from shared portal database: ${syncErr.message}`
          : 'Could not remove job from shared portal database'
      );
    }

    await prisma.job.update({
      where: { id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: performedById || null,
      },
    });

    if (performedById) {
      await activityService.logJobDeleted({
        entityId: id,
        performedById,
        entityName: currentJob.title,
        clientId: currentJob.clientId || undefined,
      });
    }

    void tjdSyncService.syncFromJobWrite(id, { remove: true }).catch((err) => {
      console.warn('[tjd] delete sync skipped:', err?.message || err);
    });

    return { message: 'Job moved to Recycle Bin' };
  },

  /**
   * Recycle Bin — list soft-deleted jobs (newest first). Same access scope as getAll:
   * non-admins only see jobs they created or are assigned to (or that they deleted).
   */
  async listTrash(req) {
    const page = Math.max(Number.parseInt(String(req.query?.page ?? '1'), 10) || 1, 1);
    const limit = Math.min(
      Math.max(Number.parseInt(String(req.query?.limit ?? '50'), 10) || 50, 1),
      500
    );
    const skip = (page - 1) * limit;

    const ownCompanyClientId = await resolveOwnCompanyClientId();
    let baseWhere = { isDeleted: true };
    if (!canViewAllJobs(req) && req?.user?.id) {
      const org = await getRequestOrgScope(req);
      const visibilityOr = [
        { createdById: req.user.id },
        ...buildJobVisibilityOr(req.user.id),
        { deletedBy: req.user.id },
      ];
      const ownCompany = ownCompanyJobsVisible(org, ownCompanyClientId);
      if (ownCompany) visibilityOr.push(ownCompany);
      baseWhere = {
        ...baseWhere,
        OR: visibilityOr,
      };
    }
    const superAdminScope = buildSuperAdminOwnerScope(req, ['createdById', 'assignedToId']);
    let where = mergeWhereWithScope(baseWhere, superAdminScope);
    where = await mergeJobOrgScope(where, req, ownCompanyClientId);

    const [jobs, total] = await Promise.all([
      prisma.job.findMany({
        where,
        skip,
        take: limit,
        orderBy: { deletedAt: 'desc' },
        include: {
          client: {
            select: {
              id: true,
              companyName: true,
              logo: true,
              emails: true,
              teamMemberEmail: true,
              contacts: {
                where: { status: 'ACTIVE' },
                orderBy: { updatedAt: 'desc' },
                take: 10,
                select: { email: true, contactType: true },
              },
            },
          },
          assignedTo: { select: JOB_ASSIGNEE_SELECT },
          manager: { select: { id: true, name: true, email: true } },
          createdBy: { select: USER_BRIEF_SELECT },
        },
      }),
      prisma.job.count({ where }),
    ]);
    const withAudit = await prepareListWithAuditMeta(jobs, ENTITY_TYPES.JOB);
    return formatPaginationResponse(withAudit, page, limit, total);
  },

  /** Recycle Bin — restore a soft-deleted job. */
  async restore(id, performedById = null) {
    const job = await prisma.job.findFirst({
      where: { id, isDeleted: true },
      select: { id: true, title: true, clientId: true },
    });
    if (!job) {
      throw new Error('Deleted job not found');
    }
    await prisma.job.update({
      where: { id },
      data: { isDeleted: false, deletedAt: null, deletedBy: null },
    });
    if (performedById) {
      try {
        await activityService.logJobActivity({
          entityId: id,
          performedById,
          action: 'Job Restored',
          description: `Job "${job.title}" was restored from the Recycle Bin`,
          metadata: { title: job.title },
        });
      } catch (err) {
        console.error('Failed to log job restore activity:', err);
      }
    }
    void tjdSyncService.syncFromJobWrite(id).catch((err) => {
      console.warn('[tjd] restore sync skipped:', err?.message || err);
    });
    return { message: 'Job restored' };
  },

  /** Recycle Bin — permanently delete a soft-deleted job. */
  /**
   * Bulk permanent-delete (Recycle Bin → Delete forever). Sequential so each job's
   * transactional cleanup is isolated.
   */
  async bulkPurge(ids, performedById) {
    const unique = Array.from(new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean)));
    if (!unique.length) {
      return { success: 0, failed: 0, failures: [] };
    }
    let success = 0;
    const failures = [];
    for (const jobId of unique) {
      try {
        await this.purge(jobId, performedById);
        success += 1;
      } catch (err) {
        failures.push({ id: jobId, message: err?.message || 'Failed to purge job' });
      }
    }
    return { success, failed: failures.length, failures };
  },

  async purge(id) {
    const job = await prisma.job.findFirst({
      where: { id, isDeleted: true },
      select: { id: true },
    });
    if (!job) {
      throw new Error('Deleted job not found');
    }

    await this.purgeCompletely(id);
    return { message: 'Job permanently deleted' };
  },

  /** Hard-delete a tenant job regardless of recycle-bin state (HQ cascade delete). */
  async purgeCompletely(id) {
    const job = await prisma.job.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!job) {
      return { deleted: false };
    }

    await prisma.$transaction(async (tx) => {
      await tx.application.deleteMany({ where: { jobId: id } });
      await tx.assessmentSession.deleteMany({ where: { jobId: id } });
      await tx.pipelineEntry.deleteMany({ where: { jobId: id } });
      await tx.job.delete({ where: { id } });
    });

    return { deleted: true };
  },

  async getMetrics(req) {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - 7);
    startOfWeek.setHours(0, 0, 0, 0);

    const mineFilter = req?.query?.mine === 'true' || req?.query?.mine === '1';
    const superAdminScope = buildSuperAdminOwnerScope(req, ['createdById', 'assignedToId']);
    const ownCompanyClientId = await resolveOwnCompanyClientId();
    const org = await getRequestOrgScope(req);
    const ownCompany = ownCompanyJobsVisible(org, ownCompanyClientId);
    const memberVisibilityOr = req?.user?.id
      ? [...buildJobVisibilityOr(req.user.id), ...(ownCompany ? [ownCompany] : [])]
      : [];
    const ownerScope = superAdminScope || (
      mineFilter && req?.user?.id
        ? { createdById: req.user.id }
        : !canViewAllJobs(req) && req?.user?.id
          ? { OR: memberVisibilityOr }
          : {}
    );

    // Recycle Bin: exclude soft-deleted jobs from every metric so counts match
    // the Jobs list. `not: true` matches false, null, and legacy missing-field rows.
    // Org/company switcher must match getAll — an empty company stays at 0.
    let scope = { AND: [ownerScope, { isDeleted: { not: true } }] };
    scope = await mergeJobOrgScope(scope, req, ownCompanyClientId);
    const allCompaniesView = !isOrgCompanyScoped(org);

    const countUnique = async (where) => {
      // Exact DB count — avoid loading all job ids into Node for metrics.
      return prisma.job.count({ where });
    };

    const activeJobs = await countUnique({ ...scope, status: 'OPEN' });
    const newJobsThisWeek = await countUnique({
      ...scope,
      createdAt: { gte: startOfWeek },
    });

    // Applied = unique candidates who applied (applications + job-linked matches), not all AI matches
    const jobsForCandidateMetrics = await prisma.job.findMany({
      where: {
        ...scope,
      },
      select: allCompaniesView
        ? {
            id: true,
            title: true,
            clientId: true,
            location: true,
            city: true,
            department: true,
            createdAt: true,
          }
        : { id: true },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: JOB_LIST_UNIQUE_MAX_K,
    });
    const metricJobIds = allCompaniesView
      ? uniqueJobIdsKeepOldest(jobsForCandidateMetrics)
      : jobsForCandidateMetrics.map((job) => job.id);

    const appliedCountMap = await getMergedAppliedCountByJobId(metricJobIds);
    const appliedCounts = metricJobIds.map(
      (jobId) => Number(appliedCountMap.get(jobId) || 0)
    );

    const appliedCandidates = appliedCounts.reduce((sum, count) => sum + count, 0);
    const noCandidatesCount = appliedCounts.filter((count) => count === 0).length;

    // Near SLA - jobs with slaRisk = true
    const nearSlaCount = await prisma.job.count({
      where: {
        ...scope,
        slaRisk: true,
        status: { in: ['OPEN', 'DRAFT'] },
      },
    });

    // Closed This Month - jobs closed this month
    const closedThisMonth = await prisma.job.count({
      where: {
        ...scope,
        status: { in: ['CLOSED', 'FILLED'] },
        updatedAt: { gte: startOfMonth },
      },
    });

    return {
      activeJobs,
      newJobsThisWeek,
      appliedCandidates,
      noCandidates: noCandidatesCount,
      nearSla: nearSlaCount,
      closedThisMonth,
    };
  },

  async getClientRemarks(jobId, req = null) {
    const job = await this.getById(jobId, req);
    if (!job) return null;

    const jobTitle = String(job.title || '').trim();
    const defaultClientName = String(job.client?.companyName || '').trim() || 'Client';

    await pruneOrphanedCandidateLinks(prisma, { jobId });

    const [activities, interviews, matches] = await Promise.all([
      prisma.activity.findMany({
        where: {
          entityType: 'CANDIDATE',
          relatedId: jobId,
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.interview.findMany({
        where: { jobId },
        select: {
          id: true,
          notes: true,
          candidateId: true,
          createdAt: true,
          updatedAt: true,
          scheduledAt: true,
          client: { select: { companyName: true } },
          candidate: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
              extraData: true,
            },
          },
        },
      }),
      prisma.match.findMany({
        where: { jobId },
        select: {
          candidateId: true,
          candidate: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
              extraData: true,
            },
          },
        },
      }).catch(async (error) => {
        if (!isMissingRequiredCandidateError(error)) throw error;
        await pruneOrphanedCandidateLinks(prisma, { jobId });
        return prisma.match.findMany({
          where: { jobId },
          select: {
            candidateId: true,
            candidate: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatar: true,
                extraData: true,
              },
            },
          },
        });
      }),
    ]);

    const candidateById = new Map();
    const rememberCandidate = (row) => {
      if (!row?.id || candidateById.has(row.id)) return;
      const name = `${row.firstName || ''} ${row.lastName || ''}`.trim() || row.email || 'Candidate';
      candidateById.set(row.id, {
        id: row.id,
        name,
        email: row.email || null,
        avatar: row.avatar || null,
        extraData: row.extraData,
      });
    };

    for (const match of matches) {
      if (match?.candidate) rememberCandidate(match.candidate);
    }
    for (const interview of interviews) {
      if (interview?.candidate) rememberCandidate(interview.candidate);
    }

    const missingIds = [
      ...new Set(activities.map((row) => String(row.entityId || '').trim()).filter(Boolean)),
    ].filter((id) => !candidateById.has(id));
    if (missingIds.length) {
      const extraCandidates = await prisma.candidate.findMany({
        where: { id: { in: missingIds } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          avatar: true,
          extraData: true,
        },
      });
      extraCandidates.forEach(rememberCandidate);
    }

    const getMeta = (activity) =>
      activity?.metadata && typeof activity.metadata === 'object' && !Array.isArray(activity.metadata)
        ? activity.metadata
        : {};

    const isReviewActivity = (activity) => {
      const metadata = getMeta(activity);
      const action = String(activity?.action || '');
      const description = String(activity?.description || metadata.text || '');
      if (metadata.kind === 'match-client-review') return true;
      if (/^client review submitted/i.test(action)) return true;
      if (/^client uploaded/i.test(action)) return true;
      return description.includes('[Client Tag]') || description.includes('[Client Upload]');
    };

    const isSubmissionActivity = (activity) => {
      if (isReviewActivity(activity)) return false;
      const metadata = getMeta(activity);
      const action = String(activity?.action || '').toLowerCase();
      return metadata.kind === 'match-submission' || action.includes('submitted to client');
    };

    const parseNotes = (notes) => {
      const responses = [];
      const lines = String(notes || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      for (const line of lines) {
        if (line.startsWith('[Client Tag]')) {
          const rest = line.replace('[Client Tag]', '').trim();
          const dashIdx = rest.indexOf(' - ');
          responses.push({
            tag: dashIdx >= 0 ? rest.slice(0, dashIdx).trim() : rest,
            comments: dashIdx >= 0 ? rest.slice(dashIdx + 3).trim() : '',
            documentLabel: null,
            documentFileName: null,
            documentUrl: null,
          });
          continue;
        }
        if (line.startsWith('[Client Upload]')) {
          const rest = line.replace('[Client Upload]', '').trim();
          const colonIdx = rest.indexOf(':');
          const documentLabel = colonIdx >= 0 ? rest.slice(0, colonIdx).trim() : rest;
          const documentFileName = colonIdx >= 0 ? rest.slice(colonIdx + 1).trim() : '';
          const last = responses[responses.length - 1];
          if (last && !last.documentFileName) {
            last.documentLabel = documentLabel;
            last.documentFileName = documentFileName;
          } else {
            responses.push({
              tag: '',
              comments: '',
              documentLabel,
              documentFileName,
              documentUrl: null,
            });
          }
        }
      }
      return responses;
    };

    const buckets = new Map();
    const bucketFor = (candidateId) => {
      const id = String(candidateId || '').trim();
      if (!id) return null;
      if (!buckets.has(id)) {
        const candidate = candidateById.get(id);
        buckets.set(id, {
          candidateId: id,
          candidateName: candidate?.name || 'Candidate',
          email: candidate?.email || null,
          avatar: candidate?.avatar || null,
          submittedAt: null,
          remarks: [],
        });
      }
      return buckets.get(id);
    };

    const remarkKey = (row) =>
      `${String(row.tag || '').trim()}|${String(row.comments || '').trim()}|${String(row.documentFileName || '').trim()}`.toLowerCase();

    const pushRemark = (entry, remark) => {
      if (!entry || !remark) return;
      const tag = String(remark.tag || '').trim();
      const comments = String(remark.comments || '').trim();
      const documentUrl = String(remark.documentUrl || '').trim() || null;
      const documentFileName = String(remark.documentFileName || '').trim() || null;
      if (!tag && !comments && !documentUrl && !documentFileName) return;
      const next = {
        id: String(remark.id || `${entry.candidateId}-${entry.remarks.length}`),
        clientName: String(remark.clientName || defaultClientName).trim() || defaultClientName,
        jobTitle: remark.jobTitle || jobTitle || null,
        tag,
        comments,
        documentUrl,
        documentFileName,
        documentLabel: remark.documentLabel || null,
        repliedAt: remark.repliedAt || null,
        submissionType: remark.submissionType || 'GENERAL',
      };
      const key = remarkKey(next);
      if (entry.remarks.some((row) => remarkKey(row) === key)) return;
      entry.remarks.push(next);
    };

    for (const activity of activities) {
      const entry = bucketFor(activity.entityId);
      if (!entry) continue;
      const metadata = getMeta(activity);
      if (isReviewActivity(activity)) {
        const parsed = parseNotes(String(activity.description || '').replace(/\s+\|\s+/g, '\n'))[0] || null;
        pushRemark(entry, {
          id: activity.id,
          clientName: metadata.clientName || defaultClientName,
          jobTitle: metadata.jobTitle || activity.relatedLabel || jobTitle,
          tag: metadata.tag || parsed?.tag || '',
          comments: metadata.comments || parsed?.comments || '',
          documentUrl: metadata.offerLetterUrl || parsed?.documentUrl || null,
          documentFileName: metadata.documentFileName || parsed?.documentFileName || null,
          documentLabel: parsed?.documentLabel || null,
          repliedAt: activity.createdAt,
          submissionType: metadata.submissionType || 'GENERAL',
        });
      } else if (isSubmissionActivity(activity) && !entry.submittedAt) {
        entry.submittedAt = activity.createdAt;
      }
    }

    for (const interview of interviews) {
      const parsed = parseNotes(interview.notes);
      if (!parsed.length) continue;
      const entry = bucketFor(interview.candidateId);
      parsed.forEach((response, index) => {
        pushRemark(entry, {
          id: `${interview.id}-reply-${index}`,
          clientName: interview.client?.companyName || defaultClientName,
          jobTitle,
          tag: response.tag,
          comments: response.comments,
          documentUrl: response.documentUrl,
          documentFileName: response.documentFileName,
          documentLabel: response.documentLabel,
          repliedAt: interview.updatedAt || interview.scheduledAt || interview.createdAt,
          submissionType: 'GENERAL',
        });
      });
    }

    for (const candidate of candidateById.values()) {
      const extra = candidate.extraData;
      const reviews =
        extra && typeof extra === 'object' && !Array.isArray(extra) && Array.isArray(extra.clientReviews)
          ? extra.clientReviews
          : [];
      const linked = buckets.has(candidate.id);
      for (const row of reviews) {
        if (!row || typeof row !== 'object') continue;
        const rowJobId = String(row.jobId || '').trim();
        const rowJobTitle = String(row.jobTitle || '').trim().toLowerCase();
        const matchesJob =
          (rowJobId && rowJobId === jobId) ||
          (rowJobTitle && rowJobTitle === jobTitle.toLowerCase()) ||
          (!rowJobId && !rowJobTitle && linked);
        if (!matchesJob) continue;
        pushRemark(bucketFor(candidate.id), {
          id: row.id,
          clientName: row.clientName || defaultClientName,
          jobTitle: row.jobTitle || jobTitle,
          tag: row.tag,
          comments: row.comments,
          documentUrl: row.documentUrl,
          documentFileName: row.documentFileName,
          documentLabel: row.documentLabel,
          repliedAt: row.repliedAt,
          submissionType: row.submissionType || 'GENERAL',
        });
      }
    }

    const candidates = [...buckets.values()]
      .map((row) => {
        const remarks = [...row.remarks].sort((a, b) => {
          const aTime = new Date(a.repliedAt || 0).getTime();
          const bTime = new Date(b.repliedAt || 0).getTime();
          return bTime - aTime;
        });
        return {
          candidateId: row.candidateId,
          candidateName: row.candidateName,
          email: row.email,
          avatar: row.avatar,
          submittedAt: row.submittedAt,
          waiting: remarks.length === 0,
          remarks,
        };
      })
      .filter((row) => row.remarks.length > 0 || row.submittedAt)
      .sort((a, b) => {
        const aTime = new Date(a.remarks[0]?.repliedAt || a.submittedAt || 0).getTime();
        const bTime = new Date(b.remarks[0]?.repliedAt || b.submittedAt || 0).getTime();
        return bTime - aTime;
      });

    return {
      jobId,
      jobTitle,
      clientName: defaultClientName,
      remarkCount: candidates.reduce((sum, row) => sum + row.remarks.length, 0),
      candidates,
    };
  },

  /**
   * Super Admin: list active members who have jobs (created or assigned).
   */
  async listPortalAccessMembers(req) {
    assertPortalAccessSuperAdmin(req);
    const emailExclude = hqPlatformUserEmailNotClause();
    const members = await prisma.user.findMany({
      where: {
        AND: [
          { OR: [{ status: 'ACTIVE' }, { status: null }] },
          ...(Object.keys(emailExclude).length ? [emailExclude] : []),
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        name: true,
        email: true,
        systemRole: { select: { roleName: true } },
      },
      orderBy: [{ firstName: 'asc' }, { name: 'asc' }],
    });

    const jobGroups = await prisma.job.groupBy({
      by: ['createdById'],
      where: {
        isDeleted: { not: true },
        createdById: { not: null },
      },
      _count: { _all: true },
    });
    const assignedGroups = await prisma.job.groupBy({
      by: ['assignedToId'],
      where: {
        isDeleted: { not: true },
        assignedToId: { not: null },
      },
      _count: { _all: true },
    });

    const createdCount = new Map(
      jobGroups.map((row) => [String(row.createdById), Number(row._count?._all || 0)]),
    );
    const assignedCount = new Map(
      assignedGroups.map((row) => [String(row.assignedToId), Number(row._count?._all || 0)]),
    );

    return members
      .map((user) => {
        const id = String(user.id);
        const jobsCreated = createdCount.get(id) || 0;
        const jobsAssigned = assignedCount.get(id) || 0;
        const jobCount = Math.max(jobsCreated, jobsAssigned); // rough; detail view is exact
        const name =
          String(user.name || '').trim() ||
          [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
          user.email ||
          'User';
        return {
          id,
          name,
          email: user.email || '',
          roleName: user.systemRole?.roleName || '',
          jobsCreated,
          jobsAssigned,
          jobCount: jobsCreated + jobsAssigned,
        };
      })
      .filter((row) => row.jobsCreated > 0 || row.jobsAssigned > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  /**
   * Super Admin: jobs for one member with HRyantra portal flag.
   */
  async listPortalAccessJobsForMember(userId, req) {
    assertPortalAccessSuperAdmin(req);
    const id = String(userId || '').trim();
    if (!id) throw Object.assign(new Error('Pick a team member.'), { statusCode: 400 });

    const member = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        firstName: true,
        lastName: true,
        email: true,
        systemRole: { select: { roleName: true } },
      },
    });
    if (!member) throw Object.assign(new Error('Member not found.'), { statusCode: 404 });

    const jobs = await prisma.job.findMany({
      where: {
        isDeleted: { not: true },
        OR: [{ createdById: id }, { assignedToId: id }],
      },
      select: {
        id: true,
        title: true,
        status: true,
        location: true,
        createdAt: true,
        postedDate: true,
        distributionPlatforms: true,
        createdById: true,
        assignedToId: true,
        client: { select: { id: true, companyName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const items = jobs.map((job) => {
      const platforms =
        job.distributionPlatforms && typeof job.distributionPlatforms === 'object'
          ? job.distributionPlatforms
          : null;
      const onHryantraPortal = shouldPublishJobToHryantraPortal(platforms);
      return {
        id: String(job.id),
        title: job.title || 'Untitled job',
        status: job.status || '',
        location: job.location || '',
        clientName: job.client?.companyName || '',
        createdAt: job.createdAt,
        postedDate: job.postedDate,
        createdByMe: String(job.createdById || '') === id,
        assignedToMe: String(job.assignedToId || '') === id,
        onHryantraPortal,
        distributionPlatforms: platforms,
      };
    });

    const name =
      String(member.name || '').trim() ||
      [member.firstName, member.lastName].filter(Boolean).join(' ').trim() ||
      member.email;

    return {
      member: {
        id: String(member.id),
        name,
        email: member.email || '',
        roleName: member.systemRole?.roleName || '',
      },
      jobs: items,
      missingCount: items.filter((row) => !row.onHryantraPortal).length,
      publishedCount: items.filter((row) => row.onHryantraPortal).length,
    };
  },

  /**
   * Super Admin override: turn HRyantra job-board on/off for existing jobs and sync portal.
   */
  async setJobsHryantraPortalAccess(req, { jobIds = [], enabled = true } = {}) {
    assertPortalAccessSuperAdmin(req);
    const ids = (Array.isArray(jobIds) ? jobIds : [])
      .map((value) => String(value || '').trim())
      .filter(Boolean);
    if (!ids.length) throw Object.assign(new Error('Select at least one job.'), { statusCode: 400 });

    const wantOn = enabled !== false;
    const results = [];

    for (const jobId of ids) {
      const job = await prisma.job.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          title: true,
          isDeleted: true,
          distributionPlatforms: true,
        },
      });
      if (!job || job.isDeleted) {
        results.push({ id: jobId, ok: false, error: 'Job not found' });
        continue;
      }

      const prev =
        job.distributionPlatforms && typeof job.distributionPlatforms === 'object'
          ? { ...job.distributionPlatforms }
          : {};
      const nextPlatforms = {
        ...prev,
        hryantra: wantOn,
        hryantra_job_board: wantOn,
      };

      const updated = await prisma.job.update({
        where: { id: jobId },
        data: { distributionPlatforms: nextPlatforms },
      });

      try {
        if (wantOn) {
          await syncJobToPortal(updated, { distributionPlatforms: nextPlatforms });
        } else {
          await removeJobFromPortalDatabases(jobId);
        }
        results.push({
          id: jobId,
          title: job.title,
          ok: true,
          onHryantraPortal: wantOn,
        });
      } catch (error) {
        results.push({
          id: jobId,
          title: job.title,
          ok: false,
          error: error?.message || 'Portal sync failed',
        });
      }
    }

    return {
      enabled: wantOn,
      updated: results.filter((row) => row.ok).length,
      failed: results.filter((row) => !row.ok).length,
      results,
    };
  },
};

function assertPortalAccessSuperAdmin(req) {
  if (!isSuperAdminUser(req)) {
    const err = new Error('Only the tenant Super Admin can manage HRyantra portal access.');
    err.statusCode = 403;
    throw err;
  }
}
