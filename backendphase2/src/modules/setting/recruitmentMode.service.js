import { prisma } from '../../config/prisma.js';
import {
  findOrgSettingRow,
  upsertOrgSettingJson,
} from './orgSettingStore.util.js';
import { invalidateOrgCandidateCaches } from '../../services/candidateRetrieval/invalidation.service.js';

const KEY_RECRUITMENT_MODE = 'recruitmentMode';
const KEY_PIPELINE_TEMPLATE = 'defaultPipelineTemplate';
const KEY_SUBSCRIPTION_PLAN = 'subscriptionPlan';
const KEY_DEFAULT_CURRENCY = 'defaultCurrency';
const KEY_CLIENT_PAGE_FIELDS = 'clientPageFieldVisibility';
const KEY_CANDIDATE_EDIT_FIELDS = 'candidateEditFieldVisibility';

/** Client list/drawer fields hidden by default until enabled in Recruitment workflow settings. */
export const DEFAULT_CLIENT_PAGE_FIELD_VISIBILITY = {
  interestLevel: false,
  status: false,
  assignedTo: false,
};

/** Core Edit Candidate fields on by default; extras off until enabled in Settings. */
const CANDIDATE_EDIT_FIELD_KEYS = [
  'fullName',
  'phone',
  'email',
  'location',
  'currentCompany',
  'currentTitle',
  'experience',
  'currentSalary',
  'currentBenefits',
  'expectedSalary',
  'expectedBenefits',
  'noticePeriod',
  'educationSummary',
  'languageProficiency',
  'age',
  'gender',
  'maritalStatus',
  'nationality',
  'passportNumber',
  'remarks',
  'avatar',
  'candidateScore',
  'city',
  'state',
  'country',
  'address',
  'zip',
  'currentCompanyWebsite',
  'birthDate',
  'preferredLocation',
  'cvEducationEntries',
  'educationCourses',
  'workHistoryText',
  'extracurricular',
  'volunteers',
  'cvWorkExperienceEntries',
  'linkedIn',
  'twitter',
  'xing',
  'skypeId',
  'facebook',
  'stackOverflow',
  'website',
  'portfolio',
  'cvPortfolioLinks',
  'cvSummary',
  'skills',
  'honours',
  'certifications',
  'projects',
  'hackathons',
  'notes',
  'currentSalaryCurrency',
  'expectedSalaryCurrency',
  'careerCurrentSalaryType',
  'careerCurrentCurrency',
  'careerPreferredRoles',
  'careerPreferredCurrency',
  'careerPreferredSalaryType',
  'careerPreferredLocations',
  'careerWorkModes',
  'careerPreferredIndustries',
  'careerFunctionalAreas',
  'careerJobTypes',
  'careerRelocation',
  'careerEarliestStart',
  'careerDescribeAvailability',
  'hiringSource',
  'hiringAvailability',
  'hiringSalaryCurrency',
  'employment',
  'p1Internships',
  'p1Gap',
  'p1Academic',
  'p1Exams',
  'p1Accomplishments',
  'p1Visa',
  'p1Vaccination',
  'p1Resume',
];

const DEFAULT_ON_CANDIDATE_EDIT_FIELDS = new Set([
  'fullName',
  'phone',
  'email',
  'location',
  'currentCompany',
  'currentTitle',
  'experience',
  'currentSalary',
  'currentBenefits',
  'expectedSalary',
  'expectedBenefits',
  'noticePeriod',
  'educationSummary',
  'languageProficiency',
  'age',
  'gender',
  'maritalStatus',
  'nationality',
  'passportNumber',
  'remarks',
]);

export const DEFAULT_CANDIDATE_EDIT_FIELD_VISIBILITY = Object.fromEntries(
  CANDIDATE_EDIT_FIELD_KEYS.map((key) => [key, DEFAULT_ON_CANDIDATE_EDIT_FIELDS.has(key)]),
);

function normalizeClientPageFieldVisibility(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CLIENT_PAGE_FIELD_VISIBILITY };
  }
  return {
    interestLevel: raw.interestLevel === true,
    status: raw.status === true,
    assignedTo: raw.assignedTo === true,
  };
}

export function normalizeCandidateEditFieldVisibility(raw) {
  const base = { ...DEFAULT_CANDIDATE_EDIT_FIELD_VISIBILITY };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  for (const key of CANDIDATE_EDIT_FIELD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      base[key] = raw[key] === true;
    }
  }
  return base;
}

export async function getClientPageFieldVisibility() {
  const row = await findOrgSettingRow(KEY_CLIENT_PAGE_FIELDS);
  return normalizeClientPageFieldVisibility(row?.value);
}

export async function setClientPageFieldVisibility(fields) {
  const normalized = normalizeClientPageFieldVisibility(fields);
  await upsertOrgSettingJson(KEY_CLIENT_PAGE_FIELDS, normalized);
  return normalized;
}

export async function getCandidateEditFieldVisibility() {
  const row = await findOrgSettingRow(KEY_CANDIDATE_EDIT_FIELDS);
  return normalizeCandidateEditFieldVisibility(row?.value);
}

export async function setCandidateEditFieldVisibility(fields) {
  const normalized = normalizeCandidateEditFieldVisibility(fields);
  await upsertOrgSettingJson(KEY_CANDIDATE_EDIT_FIELDS, normalized);
  return normalized;
}

/** Per-tenant table Columns menu + custom dynamic column labels (synced across browsers). */
const KEY_TABLE_COLUMN_VISIBILITY = 'tableColumnVisibility';

function normalizeTableColumnMap(raw) {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw.columns && typeof raw.columns === 'object' && !Array.isArray(raw.columns)
        ? raw.columns
        : raw
      : {};
  const columns = {};
  for (const [key, value] of Object.entries(source)) {
    const moduleKey = String(key || '').trim();
    if (!moduleKey || moduleKey === 'updatedAt' || moduleKey === 'columns') continue;
    if (!Array.isArray(value)) continue;
    columns[moduleKey] = value.map((item) => String(item)).filter(Boolean);
  }
  return columns;
}

export async function getTableColumnVisibility() {
  const row = await findOrgSettingRow(KEY_TABLE_COLUMN_VISIBILITY);
  return normalizeTableColumnMap(row?.value);
}

/**
 * Merge one module’s visible column ids into the org map.
 * Other modules are left unchanged.
 */
export async function setTableColumnModuleVisibility(moduleKey, visibleIds) {
  const key = String(moduleKey || '').trim();
  if (!key) {
    throw new Error('moduleKey is required');
  }
  const ids = Array.isArray(visibleIds)
    ? visibleIds.map((item) => String(item)).filter(Boolean)
    : [];
  let columns = {};
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await getTableColumnVisibility();
    columns = { ...current, [key]: ids };
    await upsertOrgSettingJson(KEY_TABLE_COLUMN_VISIBILITY, {
      columns,
      updatedAt: new Date().toISOString(),
    });
    const verify = await getTableColumnVisibility();
    const saved = Array.isArray(verify[key]) ? verify[key] : [];
    const same =
      saved.length === ids.length && saved.every((item, index) => item === ids[index]);
    if (same) return verify;
  }
  return columns;
}

export async function setTableColumnVisibility(columnsMap) {
  const incoming = normalizeTableColumnMap(
    columnsMap?.columns ? columnsMap : { columns: columnsMap },
  );
  const current = await getTableColumnVisibility();
  const columns = { ...current, ...incoming };
  await upsertOrgSettingJson(KEY_TABLE_COLUMN_VISIBILITY, {
    columns,
    updatedAt: new Date().toISOString(),
  });
  return columns;
}

const KEY_TENANT_MODULES = 'hqEnabledModules';

function normalizeProductLine(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'recruitment') return 'recruitment';
  if (v === 'hrms') return 'hrms';
  return 'crm';
}

const CRM_SURFACE_MODULE_IDS = new Set(['leads', 'crm_dashboard']);
const RECRUITMENT_SURFACE_MODULE_IDS = new Set([
  'recruitment_clients',
  'jobs',
  'candidates',
  'command_center',
  'pipeline',
  'matches',
  'interviews',
  'placements',
  'inbox',
  'contacts',
  'peoplecore',
  'payroll',
]);

/** Split legacy shared `clients` into CRM vs Recruitment client tabs. */
function expandLegacyClientModules(modules) {
  const list = [...new Set((modules || []).map((m) => String(m || '').trim()).filter(Boolean))];
  if (!list.includes('clients') || list.includes('recruitment_clients')) return list;

  const hasCrm = list.some((id) => CRM_SURFACE_MODULE_IDS.has(id));
  const hasRecruitment = list.some((id) => RECRUITMENT_SURFACE_MODULE_IDS.has(id));

  if (hasRecruitment && !hasCrm) {
    return list.map((id) => (id === 'clients' ? 'recruitment_clients' : id));
  }
  if (hasRecruitment && hasCrm) {
    return [...list, 'recruitment_clients'];
  }
  return list;
}

function normalizeEnabledModules(value) {
  if (!Array.isArray(value)) return [];
  return expandLegacyClientModules(value.map((m) => String(m || '').trim()).filter(Boolean));
}

/**
 * HQ-controlled Phase 2 tabs for this tenant.
 * When `modulesRestricted` is false, Phase 2 shows all RBAC-allowed tabs (legacy / unset).
 */
/** Missing/legacy → true so existing tenants keep Phase 1 All-candidates access. */
function normalizePhase1CommonPoolEnabled(value) {
  return value !== false;
}

/**
 * Existing tenants (module list set before HRMS was a sellable product) get HRMS
 * turned on once. After HQ saves modules intentionally, `hrmsDefaultApplied` stays
 * true so CRM-only / HRMS-off stays off.
 */
async function ensureLegacyHrmsEnabledOnTenantModules(value) {
  let enabledModules = normalizeEnabledModules(value?.enabledModules);
  const modulesRestricted = value?.modulesRestricted === true || enabledModules.length > 0;
  const hrmsDefaultApplied = value?.hrmsDefaultApplied === true;
  if (
    !modulesRestricted ||
    enabledModules.length === 0 ||
    enabledModules.includes('hrms') ||
    hrmsDefaultApplied
  ) {
    return {
      enabledModules,
      modulesRestricted,
      hrmsDefaultApplied,
      changed: false,
    };
  }
  enabledModules = [...enabledModules, 'hrms'];
  return {
    enabledModules,
    modulesRestricted: true,
    hrmsDefaultApplied: true,
    changed: true,
  };
}

export async function getHqEnabledModules() {
  const row = await findOrgSettingRow(KEY_TENANT_MODULES);
  const value = row?.value && typeof row.value === 'object' ? row.value : null;
  const legacy = await ensureLegacyHrmsEnabledOnTenantModules(value);
  if (legacy.changed) {
    await upsertOrgSettingJson(KEY_TENANT_MODULES, {
      productLine: value?.productLine ? normalizeProductLine(value.productLine) : '',
      enabledModules: legacy.enabledModules,
      modulesRestricted: true,
      phase1CommonPoolEnabled: normalizePhase1CommonPoolEnabled(value?.phase1CommonPoolEnabled),
      hrmsDefaultApplied: true,
      updatedAt: new Date().toISOString(),
    });
  }
  return {
    productLine: value?.productLine ? normalizeProductLine(value.productLine) : '',
    enabledModules: legacy.enabledModules,
    modulesRestricted: legacy.modulesRestricted,
    phase1CommonPoolEnabled: normalizePhase1CommonPoolEnabled(value?.phase1CommonPoolEnabled),
    hrmsDefaultApplied: legacy.hrmsDefaultApplied || legacy.enabledModules.includes('hrms'),
  };
}

export async function setHqEnabledModules({
  productLine,
  enabledModules,
  modulesRestricted = true,
  phase1CommonPoolEnabled,
  hrmsDefaultApplied = true,
} = {}) {
  const existing = await getHqEnabledModules().catch(() => null);
  const normalized = {
    productLine: productLine ? normalizeProductLine(productLine) : '',
    enabledModules: normalizeEnabledModules(enabledModules),
    modulesRestricted: modulesRestricted !== false,
    phase1CommonPoolEnabled:
      phase1CommonPoolEnabled === undefined
        ? normalizePhase1CommonPoolEnabled(existing?.phase1CommonPoolEnabled)
        : phase1CommonPoolEnabled !== false,
    // Any intentional HQ/tenant write marks the legacy default as applied.
    hrmsDefaultApplied: hrmsDefaultApplied !== false,
    updatedAt: new Date().toISOString(),
  };
  await upsertOrgSettingJson(KEY_TENANT_MODULES, normalized);
  // Discovery visibility (Phase 1 common pool) changed → this org's candidate lists differ now.
  // Runs inside the target tenant's context (HQ calls this via runWithTenantContext).
  void invalidateOrgCandidateCaches('org-settings:modules');
  return normalized;
}

const KEY_ORGANIZATION_NAME = 'organizationName';

function parseOrganizationNameFromSetting(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object' && typeof value.name === 'string' && value.name.trim()) {
    return value.name.trim();
  }
  return '';
}

/** Company name captured when HQ (or landing) provisions this tenant. */
export async function getOrganizationName() {
  const row = await findOrgSettingRow(KEY_ORGANIZATION_NAME);
  return parseOrganizationNameFromSetting(row?.value);
}

export async function setOrganizationName(name) {
  const normalized = String(name || '').trim();
  if (!normalized) return '';
  await upsertOrgSettingJson(KEY_ORGANIZATION_NAME, { name: normalized });
  return normalized;
}

/**
 * Tenant profile / workspace company name.
 * Prefers the org setting (seeded at provision). Falls back to the HQ directory
 * so existing tenants still show the name entered when the tenant was created.
 */
export async function resolveTenantOrganizationName({ email, tenantDbName } = {}) {
  const local = await getOrganizationName();
  if (local) return local;
  try {
    const { headquartersAuthService } = await import('../auth/headquarters-auth.service.js');
    const { getActiveTenantDbName } = await import('../../config/prisma.js');
    const hq = await headquartersAuthService.findTenantModulesForSession({
      email,
      tenantDbName: tenantDbName || getActiveTenantDbName(),
    });
    const name = String(hq?.organizationName || '').trim();
    if (name) {
      await setOrganizationName(name);
      return name;
    }
  } catch (err) {
    console.warn('[org] organization name lookup failed:', err?.message || err);
  }
  return '';
}

export const SUBSCRIPTION_PLAN_OPTIONS = [
  { id: 'basic', name: 'Basic' },
  { id: 'pro', name: 'Pro' },
  { id: 'enterprise', name: 'Enterprise' },
];

// Tenant-wide default currency. Super admin sets this once and every other
// surface (invoices, placements, dashboards, candidate "expected pay") falls
// back to it instead of a hard-coded "USD".
export const DEFAULT_ORG_CURRENCY = 'USD';
export const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'SGD', 'AUD', 'CAD', 'JPY', 'CNY'];

function normalizeCurrencyCode(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return DEFAULT_ORG_CURRENCY;
  // Accept any 3-letter ISO code; we only validate for the picker, not for save,
  // so legacy values from BillingSettings round-trip cleanly.
  return s.length === 3 ? s : DEFAULT_ORG_CURRENCY;
}

/** Keep in sync with PIPELINE_STAGES in candidateStage.service.js */
const BUCKETS = {
  APPLIED: 'APPLIED',
  SCREENING: 'SCREENING',
  SUBMITTED_TO_CLIENT: 'SUBMITTED_TO_CLIENT',
  INTERVIEW: 'INTERVIEW',
  OFFER: 'OFFER',
  HIRED: 'HIRED',
  REJECTED: 'REJECTED',
};

/** Default org template when standalone mode is enabled (new jobs copy this). */
export function getBuiltinDefaultPipelineTemplate() {
  return [
    { name: 'Applied', order: 1, color: '#3b82f6', systemRole: BUCKETS.APPLIED },
    { name: 'Screening', order: 2, color: '#8b5cf6', systemRole: BUCKETS.SCREENING },
    { name: 'Submit to Client', order: 3, color: '#4f46e5', systemRole: BUCKETS.SUBMITTED_TO_CLIENT },
    { name: 'Interviewing', order: 4, color: '#f59e0b', systemRole: BUCKETS.INTERVIEW },
    { name: 'Offer', order: 5, color: '#10b981', systemRole: BUCKETS.OFFER },
    { name: 'Hired', order: 6, color: '#059669', systemRole: BUCKETS.HIRED },
    { name: 'Rejected', order: 7, color: '#ef4444', systemRole: BUCKETS.REJECTED },
  ];
}

function normalizeMode(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'standalone' ? 'standalone' : 'agency';
}

function parseModeFromSettingValue(value) {
  if (value === null || value === undefined) return 'agency';
  if (typeof value === 'string') return normalizeMode(value);
  if (typeof value === 'object' && value && typeof value.mode === 'string') {
    return normalizeMode(value.mode);
  }
  return 'agency';
}

export async function getRecruitmentMode() {
  const row = await findOrgSettingRow(KEY_RECRUITMENT_MODE);
  return parseModeFromSettingValue(row?.value);
}

export async function setRecruitmentMode(mode) {
  const normalized = normalizeMode(mode);
  await upsertOrgSettingJson(KEY_RECRUITMENT_MODE, { mode: normalized });
  try {
    await applyOrgPipelineTemplateToEmptyJobs();
  } catch (err) {
    console.warn('[recruitmentMode] template backfill failed:', err?.message || err);
  }
  return normalized;
}

export async function getDefaultPipelineTemplate() {
  const row = await findOrgSettingRow(KEY_PIPELINE_TEMPLATE);
  const v = row?.value;
  if (Array.isArray(v) && v.length) return v;
  if (v && typeof v === 'object' && Array.isArray(v.stages)) return v.stages;
  return getBuiltinDefaultPipelineTemplate();
}

export async function setDefaultPipelineTemplate(stages) {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw new Error('Pipeline template must be a non-empty array');
  }
  await upsertOrgSettingJson(KEY_PIPELINE_TEMPLATE, { stages });
  try {
    await applyOrgPipelineTemplateToEmptyJobs();
  } catch (err) {
    console.warn('[recruitmentMode] template backfill failed:', err?.message || err);
  }
  return stages;
}

/** Used after HQ provisions a tenant — same Prisma helpers inside tenant context. */
export async function seedOrgRecruitmentFromOrganizationType(organizationType, extras = {}) {
  const mode = normalizeMode(organizationType);
  await upsertOrgSettingJson(KEY_RECRUITMENT_MODE, { mode });
  const organizationName = String(extras?.organizationName || '').trim();
  if (organizationName) {
    await setOrganizationName(organizationName);
  }
  await setDefaultPipelineTemplate(getBuiltinDefaultPipelineTemplate());
  try {
    await applyOrgPipelineTemplateToEmptyJobs();
  } catch (err) {
    console.warn('[recruitmentMode] initial template backfill failed:', err?.message || err);
  }
  return mode;
}

function normalizeSubscriptionPlanName(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const found = SUBSCRIPTION_PLAN_OPTIONS.find(
    (o) => o.name.toLowerCase() === s.toLowerCase() || o.id.toLowerCase() === s.toLowerCase()
  );
  return found ? found.name : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export async function getSubscriptionPlan() {
  const row = await findOrgSettingRow(KEY_SUBSCRIPTION_PLAN);
  const v = row?.value;
  if (v && typeof v === 'object' && typeof v.name === 'string' && v.name.trim()) {
    return {
      id: v.id ? String(v.id) : null,
      name: String(v.name).trim(),
      billingCycle: String(v.billingCycle || '').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly',
      maxUsers: v.maxUsers ?? null,
      maxJobs: v.maxJobs ?? null,
      ...(v.monthlyJobPublishLimit !== null && v.monthlyJobPublishLimit !== undefined && Number.isFinite(Number(v.monthlyJobPublishLimit))
        ? { monthlyJobPublishLimit: Math.floor(Number(v.monthlyJobPublishLimit)) }
        : {}),
      ...(v.planStartDate ? { planStartDate: String(v.planStartDate).trim() } : {}),
      ...(v.planEndDate ? { planEndDate: String(v.planEndDate).trim() } : {}),
      ...(v.isTrial ? { isTrial: true } : {}),
      ...(v.trialDays ? { trialDays: Number(v.trialDays) || undefined } : {}),
      ...(v.upgradedAt ? { upgradedAt: String(v.upgradedAt) } : {}),
      ...(v.upgradedFrom ? { upgradedFrom: String(v.upgradedFrom) } : {}),
      ...(v.lastPaymentReference ? { lastPaymentReference: String(v.lastPaymentReference) } : {}),
      ...(v.upgradedBy ? { upgradedBy: String(v.upgradedBy) } : {}),
      ...(v.purchasedAt ? { purchasedAt: String(v.purchasedAt) } : {}),
      ...(v.note ? { note: String(v.note) } : {}),
      ...(v.accountKind ? { accountKind: String(v.accountKind) } : {}),
      ...(v.coins != null ? { coins: Number(v.coins) || 0 } : { coins: 0 }),
      ...(v.price ? { price: String(v.price) } : {}),
      ...(v.pendingPlan && typeof v.pendingPlan === 'object' ? { pendingPlan: v.pendingPlan } : {}),
    };
  }
  return null;
}

export async function setSubscriptionPlan(plan) {
  const name = String(plan?.name ?? plan ?? '').trim();
  if (!name) throw new Error('Plan name is required');
  const planStartDate = String(plan?.planStartDate || '').trim();
  const planEndDate = String(plan?.planEndDate || '').trim();

  // Preserve existing coin balance when the caller does not send coins.
  let coins = plan?.coins;
  if (coins === undefined || coins === null) {
    try {
      const existing = await getSubscriptionPlan();
      if (existing?.coins != null) coins = existing.coins;
    } catch {
      /* ignore */
    }
  }

  const payload = {
    ...(plan?.id ? { id: String(plan.id) } : {}),
    name,
    billingCycle: String(plan?.billingCycle || '').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly',
    maxUsers: plan?.maxUsers ?? null,
    maxJobs: plan?.maxJobs ?? null,
    ...(plan?.monthlyJobPublishLimit !== null && plan?.monthlyJobPublishLimit !== undefined && Number.isFinite(Number(plan.monthlyJobPublishLimit))
      ? { monthlyJobPublishLimit: Math.floor(Number(plan.monthlyJobPublishLimit)) }
      : {}),
    ...(planStartDate ? { planStartDate } : {}),
    ...(planEndDate ? { planEndDate } : {}),
    ...(plan?.isTrial ? { isTrial: true } : {}),
    ...(plan?.trialDays ? { trialDays: Number(plan.trialDays) || undefined } : {}),
    ...(plan?.accountKind ? { accountKind: String(plan.accountKind) } : {}),
    ...(plan?.upgradedAt ? { upgradedAt: String(plan.upgradedAt) } : {}),
    ...(plan?.upgradedFrom ? { upgradedFrom: String(plan.upgradedFrom) } : {}),
    ...(plan?.lastPaymentReference ? { lastPaymentReference: String(plan.lastPaymentReference) } : {}),
    ...(plan?.upgradedBy ? { upgradedBy: String(plan.upgradedBy) } : {}),
    ...(plan?.purchasedAt ? { purchasedAt: String(plan.purchasedAt) } : {}),
    ...(plan?.note ? { note: String(plan.note) } : {}),
    ...(coins !== undefined && coins !== null ? { coins: Math.max(0, Number(coins) || 0) } : {}),
    ...(plan?.price ? { price: String(plan.price) } : {}),
    // Include pendingPlan when present; omit key when cleared (null) so queue is removed.
    ...(plan?.pendingPlan && typeof plan.pendingPlan === 'object'
      ? { pendingPlan: plan.pendingPlan }
      : {}),
  };
  await upsertOrgSettingJson(KEY_SUBSCRIPTION_PLAN, payload);
  return payload;
}

export async function getDefaultCurrency() {
  const row = await findOrgSettingRow(KEY_DEFAULT_CURRENCY);
  const v = row?.value;
  if (typeof v === 'string') return normalizeCurrencyCode(v);
  if (v && typeof v === 'object' && typeof v.code === 'string') return normalizeCurrencyCode(v.code);
  return DEFAULT_ORG_CURRENCY;
}

export async function setDefaultCurrency(code) {
  const normalized = normalizeCurrencyCode(code);
  await upsertOrgSettingJson(KEY_DEFAULT_CURRENCY, { code: normalized });
  return normalized;
}

const KEY_COMPANY_SERVICES = 'companyServices';
const KEY_LEAD_STATUS_OPTIONS = 'leadStatusOptions';
const KEY_JOB_STATUS_OPTIONS = 'jobStatusOptions';
const KEY_CLIENT_LEAD_STATUS_OPTIONS = 'clientLeadStatusOptions';
const KEY_CLIENT_PRIORITY_OPTIONS = 'clientPriorityOptions';
const KEY_AGREEMENT_LEVEL_OPTIONS = 'agreementLevelOptions';
const KEY_INTERVIEW_TYPE_OPTIONS = 'interviewTypeOptions';

/** Default recruitment services offered by the agency (org can extend via settings). */
export const DEFAULT_COMPANY_SERVICES = [
  'Permanent Placement',
  'Contract Staffing',
  'Temporary Staffing',
  'Executive Search',
  'RPO (Recruitment Process Outsourcing)',
  'Temp-to-Hire',
  'IT & Software Recruitment',
  'Technology Staffing',
  'Payroll Services',
  'HR Consulting',
  'Background Verification',
  'Training & Development',
];

/** Shown as quick recommendations in lead/client drawers when not yet selected. */
export const RECOMMENDED_COMPANY_SERVICES = [
  'Permanent Placement',
  'Contract Staffing',
  'Executive Search',
];

export const DEFAULT_LEAD_STATUS_OPTIONS = [
  'New',
  'Contacted',
  'Qualified',
  'Converted',
  'Lost',
];

/** CRM job list / drawer status labels (tenant can append custom values). */
export const DEFAULT_JOB_STATUS_OPTIONS = [
  'Active',
  'On Hold',
  'Closed',
  'Closed Won',
  'Closed not Won',
  'Duplicate',
  'Draft',
];

/** Core statuses that cannot be deleted from the tenant catalog. */
export const PROTECTED_JOB_STATUS_OPTIONS = ['Active', 'On Hold', 'Closed'];

export const DEFAULT_CLIENT_LEAD_STATUS_OPTIONS = ['Active', 'On Hold', 'Inactive'];

export const DEFAULT_CLIENT_PRIORITY_OPTIONS = ['High', 'Medium', 'Low'];

export const DEFAULT_AGREEMENT_LEVEL_OPTIONS = [
  'Level 1',
  'Level 2',
  'Level 3',
  'Level 4',
  'Executive',
  'All levels',
];

/** Schedule Interview type labels (tenant can append custom values). */
export const DEFAULT_INTERVIEW_TYPE_OPTIONS = [
  'HR Screening',
  'Technical Round 1',
  'Technical Round 2',
  'System Design',
  'Cultural Fit',
  'Final Round',
  'Client Interview',
];

/** Built-in interview types that cannot be deleted from the tenant catalog. */
export const PROTECTED_INTERVIEW_TYPE_OPTIONS = [...DEFAULT_INTERVIEW_TYPE_OPTIONS];

export function normalizeServiceLabel(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ');
}

function normalizeStatusLabel(raw) {
  const label = String(raw || '').trim().replace(/\s+/g, ' ');
  if (label.includes(',')) return '';
  return label;
}

export function uniqueServicesCaseInsensitive(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const label = normalizeServiceLabel(item);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

function uniqueStatusesCaseInsensitive(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const label = normalizeStatusLabel(item);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

function parseServicesFromSettingValue(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return uniqueServicesCaseInsensitive(value.map((v) => (typeof v === 'string' ? v : v?.name ?? v?.label ?? '')));
  }
  if (typeof value === 'object' && Array.isArray(value.services)) {
    return uniqueServicesCaseInsensitive(value.services.map((v) => (typeof v === 'string' ? v : v?.name ?? '')));
  }
  if (typeof value === 'string') {
    return uniqueServicesCaseInsensitive(value.split(/[;,]/));
  }
  return [];
}

function parseStatusesFromSettingValue(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return uniqueStatusesCaseInsensitive(value.map((v) => (typeof v === 'string' ? v : v?.name ?? v?.label ?? '')));
  }
  if (typeof value === 'object' && Array.isArray(value.statuses)) {
    return uniqueStatusesCaseInsensitive(value.statuses.map((v) => (typeof v === 'string' ? v : v?.name ?? v?.label ?? '')));
  }
  if (typeof value === 'string') {
    return uniqueStatusesCaseInsensitive(value.split(/[;,]/));
  }
  return [];
}

/** Org-specific services saved in settings (can grow large over time). */
export async function getOrgCustomCompanyServices() {
  const row = await findOrgSettingRow(KEY_COMPANY_SERVICES);
  return parseServicesFromSettingValue(row?.value);
}

/** Full merged list — used when persisting append; not sent to typeahead clients. */
export async function getCompanyServices() {
  const custom = await getOrgCustomCompanyServices();
  return uniqueServicesCaseInsensitive([...DEFAULT_COMPANY_SERVICES, ...custom]);
}

export async function setCompanyServices(services) {
  if (!Array.isArray(services)) throw new Error('services must be an array');
  const normalized = uniqueServicesCaseInsensitive(services);
  await upsertOrgSettingJson(KEY_COMPANY_SERVICES, { services: normalized });
  return normalized;
}

/** Append a custom service to the org catalog (deduped, case-insensitive). */
export async function appendCompanyService(service) {
  const label = normalizeServiceLabel(service);
  if (!label) throw new Error('Service name is required');
  const current = await getCompanyServices();
  if (current.some((s) => s.toLowerCase() === label.toLowerCase())) {
    return current;
  }
  const existingCustom = await getOrgCustomCompanyServices();
  const nextCustom = uniqueServicesCaseInsensitive([...existingCustom, label]);
  await upsertOrgSettingJson(KEY_COMPANY_SERVICES, { services: nextCustom });
  return getCompanyServices();
}

async function getOrgCustomStatusOptions(key) {
  const row = await findOrgSettingRow(key);
  return parseStatusesFromSettingValue(row?.value);
}

async function setOrgCustomStatusOptions(key, statuses) {
  if (!Array.isArray(statuses)) throw new Error('statuses must be an array');
  const normalized = uniqueStatusesCaseInsensitive(statuses);
  await upsertOrgSettingJson(key, { statuses: normalized });
  return normalized;
}

async function getMergedStatusOptions(key, defaults) {
  const custom = await getOrgCustomStatusOptions(key);
  return uniqueStatusesCaseInsensitive([...defaults, ...custom]);
}

async function appendOrgStatusOption(key, defaults, status, label = 'Status') {
  const normalized = normalizeStatusLabel(status);
  if (!normalized) throw new Error(`${label} name is required`);
  const current = await getMergedStatusOptions(key, defaults);
  if (current.some((item) => item.toLowerCase() === normalized.toLowerCase())) {
    return current;
  }
  const existingCustom = await getOrgCustomStatusOptions(key);
  const nextCustom = uniqueStatusesCaseInsensitive([...existingCustom, normalized]);
  await upsertOrgSettingJson(key, { statuses: nextCustom });
  return getMergedStatusOptions(key, defaults);
}

async function removeOrgStatusOption(key, defaults, status, label = 'Status') {
  const normalized = normalizeStatusLabel(status);
  if (!normalized) throw new Error(`${label} name is required`);
  if (defaults.some((item) => item.toLowerCase() === normalized.toLowerCase())) {
    throw new Error(`${label} is a default option and cannot be deleted`);
  }

  const existingCustom = await getOrgCustomStatusOptions(key);
  const nextCustom = existingCustom.filter((item) => item.toLowerCase() !== normalized.toLowerCase());
  if (nextCustom.length === existingCustom.length) {
    return getMergedStatusOptions(key, defaults);
  }

  await upsertOrgSettingJson(key, { statuses: nextCustom });
  return getMergedStatusOptions(key, defaults);
}

export async function getOrgCustomLeadStatusOptions() {
  return getOrgCustomStatusOptions(KEY_LEAD_STATUS_OPTIONS);
}

export async function getLeadStatusOptions() {
  return getMergedStatusOptions(KEY_LEAD_STATUS_OPTIONS, DEFAULT_LEAD_STATUS_OPTIONS);
}

export async function setLeadStatusOptions(statuses) {
  return setOrgCustomStatusOptions(KEY_LEAD_STATUS_OPTIONS, statuses);
}

export async function appendLeadStatusOption(status) {
  return appendOrgStatusOption(KEY_LEAD_STATUS_OPTIONS, DEFAULT_LEAD_STATUS_OPTIONS, status, 'Lead status');
}

export async function removeLeadStatusOption(status) {
  return removeOrgStatusOption(KEY_LEAD_STATUS_OPTIONS, DEFAULT_LEAD_STATUS_OPTIONS, status, 'Lead status');
}

export async function getOrgCustomJobStatusOptions() {
  return getOrgCustomStatusOptions(KEY_JOB_STATUS_OPTIONS);
}

async function getOrgJobStatusSettingParts() {
  const row = await findOrgSettingRow(KEY_JOB_STATUS_OPTIONS);
  const value = row?.value;
  const custom = parseStatusesFromSettingValue(value);
  const removed =
    value && typeof value === 'object' && Array.isArray(value.removed)
      ? uniqueStatusesCaseInsensitive(value.removed)
      : [];
  return { custom, removed };
}

export async function getJobStatusOptions() {
  const { custom, removed } = await getOrgJobStatusSettingParts();
  const removedSet = new Set(removed.map((item) => item.toLowerCase()));
  const defaultsVisible = DEFAULT_JOB_STATUS_OPTIONS.filter(
    (item) => !removedSet.has(item.toLowerCase()),
  );
  return uniqueStatusesCaseInsensitive([...defaultsVisible, ...custom]);
}

export async function setJobStatusOptions(statuses) {
  return setOrgCustomStatusOptions(KEY_JOB_STATUS_OPTIONS, statuses);
}

export async function appendJobStatusOption(status) {
  const normalized = normalizeStatusLabel(status);
  if (!normalized) throw new Error('Job status name is required');

  const { custom, removed } = await getOrgJobStatusSettingParts();
  const nextRemoved = removed.filter((item) => item.toLowerCase() !== normalized.toLowerCase());
  const isBuiltIn = DEFAULT_JOB_STATUS_OPTIONS.some(
    (item) => item.toLowerCase() === normalized.toLowerCase(),
  );
  const nextCustom = isBuiltIn
    ? custom
    : uniqueStatusesCaseInsensitive([...custom, normalized]);

  await upsertOrgSettingJson(KEY_JOB_STATUS_OPTIONS, {
    statuses: nextCustom,
    removed: nextRemoved,
  });
  return getJobStatusOptions();
}

export async function removeJobStatusOption(status) {
  const normalized = normalizeStatusLabel(status);
  if (!normalized) throw new Error('Job status name is required');
  if (
    PROTECTED_JOB_STATUS_OPTIONS.some((item) => item.toLowerCase() === normalized.toLowerCase())
  ) {
    throw new Error('Job status is a default option and cannot be deleted');
  }

  const { custom, removed } = await getOrgJobStatusSettingParts();
  const nextCustom = custom.filter((item) => item.toLowerCase() !== normalized.toLowerCase());
  const isBuiltIn = DEFAULT_JOB_STATUS_OPTIONS.some(
    (item) => item.toLowerCase() === normalized.toLowerCase(),
  );
  const nextRemoved = isBuiltIn
    ? uniqueStatusesCaseInsensitive([...removed, normalized])
    : removed;

  await upsertOrgSettingJson(KEY_JOB_STATUS_OPTIONS, {
    statuses: nextCustom,
    removed: nextRemoved,
  });
  return getJobStatusOptions();
}

/**
 * Map a tenant status label to Prisma JobStatus enum.
 * Custom labels keep OPEN so the job remains in active-job metrics unless closed/filled/hold/draft.
 */
export function resolveJobStatusEnumFromLabel(label) {
  const key = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  switch (key) {
    case 'draft':
      return 'DRAFT';
    case 'active':
    case 'open':
    case 'published':
      return 'OPEN';
    case 'on hold':
    case 'hold':
    case 'paused':
      return 'ON_HOLD';
    case 'closed':
    case 'close':
    case 'closed not won':
    case 'duplicate':
      return 'CLOSED';
    case 'closed won':
    case 'filled':
    case 'hired':
      return 'FILLED';
    default:
      return 'OPEN';
  }
}

export async function getOrgCustomClientLeadStatusOptions() {
  return getOrgCustomStatusOptions(KEY_CLIENT_LEAD_STATUS_OPTIONS);
}

export async function getClientLeadStatusOptions() {
  return getMergedStatusOptions(KEY_CLIENT_LEAD_STATUS_OPTIONS, DEFAULT_CLIENT_LEAD_STATUS_OPTIONS);
}

export async function setClientLeadStatusOptions(statuses) {
  return setOrgCustomStatusOptions(KEY_CLIENT_LEAD_STATUS_OPTIONS, statuses);
}

export async function appendClientLeadStatusOption(status) {
  return appendOrgStatusOption(
    KEY_CLIENT_LEAD_STATUS_OPTIONS,
    DEFAULT_CLIENT_LEAD_STATUS_OPTIONS,
    status,
    'Client status',
  );
}

export async function removeClientLeadStatusOption(status) {
  return removeOrgStatusOption(
    KEY_CLIENT_LEAD_STATUS_OPTIONS,
    DEFAULT_CLIENT_LEAD_STATUS_OPTIONS,
    status,
    'Client status',
  );
}

export async function getOrgCustomClientPriorityOptions() {
  return getOrgCustomStatusOptions(KEY_CLIENT_PRIORITY_OPTIONS);
}

export async function getClientPriorityOptions() {
  return getMergedStatusOptions(KEY_CLIENT_PRIORITY_OPTIONS, DEFAULT_CLIENT_PRIORITY_OPTIONS);
}

export async function setClientPriorityOptions(priorities) {
  return setOrgCustomStatusOptions(KEY_CLIENT_PRIORITY_OPTIONS, priorities);
}

export async function appendClientPriorityOption(priority) {
  return appendOrgStatusOption(
    KEY_CLIENT_PRIORITY_OPTIONS,
    DEFAULT_CLIENT_PRIORITY_OPTIONS,
    priority,
    'Interest level',
  );
}

export async function removeClientPriorityOption(priority) {
  return removeOrgStatusOption(
    KEY_CLIENT_PRIORITY_OPTIONS,
    DEFAULT_CLIENT_PRIORITY_OPTIONS,
    priority,
    'Interest level',
  );
}

export async function getOrgCustomAgreementLevelOptions() {
  return getOrgCustomStatusOptions(KEY_AGREEMENT_LEVEL_OPTIONS);
}

export async function getAgreementLevelOptions() {
  return getMergedStatusOptions(KEY_AGREEMENT_LEVEL_OPTIONS, DEFAULT_AGREEMENT_LEVEL_OPTIONS);
}

export async function setAgreementLevelOptions(levels) {
  return setOrgCustomStatusOptions(KEY_AGREEMENT_LEVEL_OPTIONS, levels);
}

export async function appendAgreementLevelOption(level) {
  return appendOrgStatusOption(
    KEY_AGREEMENT_LEVEL_OPTIONS,
    DEFAULT_AGREEMENT_LEVEL_OPTIONS,
    level,
    'Agreement level',
  );
}

export async function removeAgreementLevelOption(level) {
  return removeOrgStatusOption(
    KEY_AGREEMENT_LEVEL_OPTIONS,
    DEFAULT_AGREEMENT_LEVEL_OPTIONS,
    level,
    'Agreement level',
  );
}

export async function getOrgCustomInterviewTypeOptions() {
  return getOrgCustomStatusOptions(KEY_INTERVIEW_TYPE_OPTIONS);
}

export async function getInterviewTypeOptions() {
  return getMergedStatusOptions(KEY_INTERVIEW_TYPE_OPTIONS, DEFAULT_INTERVIEW_TYPE_OPTIONS);
}

export async function setInterviewTypeOptions(types) {
  return setOrgCustomStatusOptions(KEY_INTERVIEW_TYPE_OPTIONS, types);
}

export async function appendInterviewTypeOption(type) {
  return appendOrgStatusOption(
    KEY_INTERVIEW_TYPE_OPTIONS,
    DEFAULT_INTERVIEW_TYPE_OPTIONS,
    type,
    'Interview type',
  );
}

export async function removeInterviewTypeOption(type) {
  return removeOrgStatusOption(
    KEY_INTERVIEW_TYPE_OPTIONS,
    DEFAULT_INTERVIEW_TYPE_OPTIONS,
    type,
    'Interview type',
  );
}

const LEGACY_FOUR_STAGE_NAMES = new Set(['apply', 'interview', 'reject', 'placed']);

/** Map common legacy labels to canonical buckets so we still reseed old jobs. */
function legacyPipelineBucketName(name) {
  const n = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (['apply', 'applied', 'application'].includes(n)) return 'apply';
  if (['interview', 'interviews', 'interviewing'].includes(n)) return 'interview';
  if (['reject', 'rejected', 'rejection', 'declined'].includes(n)) return 'reject';
  if (['placed', 'placement', 'hired', 'joined'].includes(n)) return 'placed';
  return '';
}

function isLegacyFourStagePipeline(stageDocs) {
  if (!Array.isArray(stageDocs) || stageDocs.length !== 4) return false;
  const buckets = stageDocs.map((s) => legacyPipelineBucketName(s.name));
  if (buckets.some((b) => !b)) return false;
  const sorted = [...buckets].sort().join('|');
  const legacy = [...LEGACY_FOUR_STAGE_NAMES].sort().join('|');
  return sorted === legacy;
}

/**
 * Standalone: remove a stray "Apply" row when another stage is clearly the
 * APPLIED bucket (fixes UI showing APP twice after legacy drawer saves).
 */
export async function repairStandaloneDuplicateApplyStages() {
  const jobs = await prisma.job.findMany({ select: { id: true } });
  let removed = 0;
  for (const { id: jobId } of jobs) {
    const stages = await prisma.pipelineStage.findMany({
      where: { jobId },
      select: { id: true, name: true, systemRole: true },
      orderBy: { order: 'asc' },
    });
    const hasAppliedLike = stages.some(
      (s) =>
        String(s.systemRole || '').toUpperCase() === 'APPLIED' ||
        /^applied$/i.test(String(s.name || '').trim())
    );
    if (!hasAppliedLike) continue;
    const applyOnly = stages.filter((s) => String(s.name || '').trim().toLowerCase() === 'apply');
    if (applyOnly.length === 0) continue;
    await prisma.pipelineStage.deleteMany({ where: { id: { in: applyOnly.map((r) => r.id) } } });
    removed += applyOnly.length;
  }
  return { removedStages: removed };
}

/**
 * Backfill jobs using the saved org template:
 * - Jobs with zero stages (create only)
 * - Jobs whose stages are exactly the old four defaults Apply/Interview/Reject/Placed (delete + recreate)
 * Also runs `repairStandaloneDuplicateApplyStages` for standalone tenants.
 */
export async function applyOrgPipelineTemplateToEmptyJobs() {
  const template = await getDefaultPipelineTemplate();
  if (!Array.isArray(template) || template.length === 0) return { updatedJobs: 0, legacyReseeded: 0, removedStages: 0 };

  let removedStages = 0;
  const dup = await repairStandaloneDuplicateApplyStages();
  removedStages = dup.removedStages || 0;

  const allStages = await prisma.pipelineStage.findMany({
    select: { id: true, jobId: true, name: true },
    orderBy: [{ jobId: 'asc' }, { order: 'asc' }],
  });
  const byJob = new Map();
  for (const row of allStages) {
    if (!byJob.has(row.jobId)) byJob.set(row.jobId, []);
    byJob.get(row.jobId).push(row);
  }

  const allJobs = await prisma.job.findMany({ select: { id: true } });
  const emptyJobIds = [];
  const legacyJobIds = [];
  for (const j of allJobs) {
    const list = byJob.get(j.id);
    if (!list || list.length === 0) {
      emptyJobIds.push(j.id);
    } else if (isLegacyFourStagePipeline(list)) {
      legacyJobIds.push(j.id);
    }
  }

  let created = 0;
  let legacyReseeded = 0;

  for (const jobId of emptyJobIds) {
    await Promise.all(
      template.map((stage, index) =>
        prisma.pipelineStage.create({
          data: {
            jobId,
            name: String(stage.name || '').trim() || `Stage ${index + 1}`,
            order: typeof stage.order === 'number' ? stage.order : index + 1,
            color: stage.color || null,
            systemRole: stage.systemRole ? String(stage.systemRole).toUpperCase() : null,
          },
        })
      )
    );
    created += 1;
  }

  for (const jobId of legacyJobIds) {
    await prisma.pipelineStage.deleteMany({ where: { jobId } });
    await Promise.all(
      template.map((stage, index) =>
        prisma.pipelineStage.create({
          data: {
            jobId,
            name: String(stage.name || '').trim() || `Stage ${index + 1}`,
            order: typeof stage.order === 'number' ? stage.order : index + 1,
            color: stage.color || null,
            systemRole: stage.systemRole ? String(stage.systemRole).toUpperCase() : null,
          },
        })
      )
    );
    legacyReseeded += 1;
  }

  return {
    updatedJobs: created + legacyReseeded,
    emptySeeded: created,
    legacyReseeded,
    removedStages,
  };
}

/**
 * Replace ALL pipeline stages of one job with the org template.
 * Wipes existing stages + their pipeline entries (cascade) — destructive,
 * so it's exposed as an explicit per-job action, not a mode-change side effect.
 */
export async function resetJobPipelineToOrgTemplate(jobId) {
  if (!jobId) throw new Error('jobId is required');
  const template = await getDefaultPipelineTemplate();
  if (!Array.isArray(template) || template.length === 0) {
    throw new Error('No org pipeline template configured');
  }
  await prisma.pipelineStage.deleteMany({ where: { jobId } });
  await Promise.all(
    template.map((stage, index) =>
      prisma.pipelineStage.create({
        data: {
          jobId,
          name: String(stage.name || '').trim() || `Stage ${index + 1}`,
          order: typeof stage.order === 'number' ? stage.order : index + 1,
          color: stage.color || null,
          systemRole: stage.systemRole ? String(stage.systemRole).toUpperCase() : null,
        },
      })
    )
  );
  return prisma.pipelineStage.findMany({
    where: { jobId },
    orderBy: { order: 'asc' },
  });
}
