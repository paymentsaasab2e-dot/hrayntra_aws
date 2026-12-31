import crypto from 'crypto';
import path from 'path';
import { prisma } from '../../config/prisma.js';
import { uploadBufferToCloudinary, uploadContentTypeForFile } from '../../utils/s3.js';
import {
  generateApplyLinkToken,
  normalizeApplicationFormSchema,
  schemaFromLegacyQuestions,
  defaultApplicationFormSchema,
} from '../../utils/applicationFormSchema.js';
import {
  updateCandidateStage,
  PIPELINE_STAGES,
  resolveJobPipelineStageForRole,
} from '../stage/candidateStage.service.js';
import { getActiveTenantDbName, getJobPortalPrismaClient } from '../../config/prisma.js';
import logger from '../../utils/logger.js';

/** Keep portal DB candidate row aligned so CRM list merge + mine filters see job links. */
async function syncPortalCandidateAfterApplyLink(candidate, job) {
  if (!candidate?.id || !job?.id) return;
  let portal;
  try {
    portal = getJobPortalPrismaClient();
  } catch {
    return;
  }
  try {
    const assignedJobs = Array.isArray(candidate.assignedJobs)
      ? candidate.assignedJobs.map(String).filter(Boolean)
      : [String(job.id)];
    const row = {
      firstName: candidate.firstName || undefined,
      lastName: candidate.lastName || undefined,
      email: candidate.email || undefined,
      phone: candidate.phone || undefined,
      avatar: candidate.avatar || undefined,
      resumeUrl: candidate.resumeUrl || candidate.resume || undefined,
      source: candidate.source || 'Job Apply Link',
      recruiterStatus: candidate.status || 'ACTIVE',
      assignedJobs,
    };
    await portal.candidate.upsert({
      where: { id: candidate.id },
      create: { id: candidate.id, ...row },
      update: row,
    });
    await portal.application.upsert({
      where: { candidateId_jobId: { candidateId: candidate.id, jobId: job.id } },
      create: {
        candidateId: candidate.id,
        jobId: job.id,
        status: 'SUBMITTED',
      },
      update: { status: 'SUBMITTED' },
    });
  } catch (err) {
    console.warn('[jobPublicApply] portal candidate sync failed:', err?.message || err);
  }
}

function summarizeApplyAnswersForLog(schema, answers, files = {}) {
  const rows = [];
  for (const field of schema?.fields || []) {
    if (field.type === 'section_title') continue;
    if (field.type === 'photo' || field.type === 'resume') {
      const file = files[field.id];
      rows.push({
        fieldId: field.id,
        label: field.label,
        type: field.type,
        value: file?.originalname || '(uploaded)',
      });
      continue;
    }
    const val = answers[field.id];
    if (val == null || val === '') continue;
    rows.push({
      fieldId: field.id,
      label: field.label,
      type: field.type,
      value: val,
    });
  }
  return rows;
}

function splitNameParts(answers, schema) {
  let firstName = '';
  let lastName = '';
  for (const field of schema?.fields || []) {
    const label = String(field.label || '').toLowerCase();
    const val = String(answers[field.id] ?? '').trim();
    if (!val) continue;
    if (label.includes('first') && label.includes('name')) firstName = val;
    else if (label.includes('last') && label.includes('name')) lastName = val;
    else if (label === 'full name' || label === 'name') {
      const parts = val.split(/\s+/).filter(Boolean);
      firstName = parts[0] || '';
      lastName = parts.slice(1).join(' ') || '';
    }
  }
  return { firstName, lastName };
}

function extractEmail(answers, schema) {
  for (const field of schema?.fields || []) {
    if (field.type === 'email') {
      const v = String(answers[field.id] ?? '').trim().toLowerCase();
      if (v) return v;
    }
    const label = String(field.label || '').toLowerCase();
    if (label.includes('email')) {
      const v = String(answers[field.id] ?? '').trim().toLowerCase();
      if (v) return v;
    }
  }
  return '';
}

function extractPhone(answers, schema) {
  for (const field of schema?.fields || []) {
    if (field.type === 'phone') {
      const v = String(answers[field.id] ?? '').trim();
      if (v) return v;
    }
    const label = String(field.label || '').toLowerCase();
    if (label.includes('phone') || label.includes('mobile') || label.includes('whatsapp')) {
      const v = String(answers[field.id] ?? '').trim();
      if (v) return v;
    }
  }
  return '';
}

function resolveJobFormSchema(job) {
  const fromSchema = normalizeApplicationFormSchema(job.applicationFormSchema);
  if (fromSchema) return fromSchema;
  if (job.applicationFormEnabled && Array.isArray(job.applicationFormQuestions)?.length) {
    return schemaFromLegacyQuestions(job.applicationFormQuestions);
  }
  if (job.applicationFormEnabled) return defaultApplicationFormSchema();
  return null;
}

function asPublicStringList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || '').trim()).filter(Boolean);
}

/** Pull Skills bullets from recomposed JD HTML when the skills[] column is empty. */
function extractSkillsFromDescriptionHtml(html) {
  const source = String(html || '');
  if (!source) return [];
  const match = source.match(
    /<h[1-3][^>]*>\s*(?:key\s+)?skills\s*<\/h[1-3]>([\s\S]*?)(?=<h[1-3][^>]*>|$)/i,
  );
  if (!match) return [];
  const block = match[1] || '';
  const fromLis = [...block.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((row) =>
      String(row[1] || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
  if (fromLis.length) return fromLis;
  return String(block)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '\n')
    .split(/\n|•|;/)
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);
}

function isPortalFieldVisible(job, field) {
  if (field === 'companyName') {
    const visibility = job?.publicFieldVisibility;
    if (visibility && typeof visibility === 'object' && visibility.companyName === false) return false;
    if (visibility && typeof visibility === 'object' && visibility.companyName === true) return true;
    return isPortalFieldVisible(job, 'client');
  }
  if (field === 'client') {
    if (job?.showClientNamePublicly === false) return false;
    const visibility = job?.publicFieldVisibility;
    if (visibility && typeof visibility === 'object' && visibility.client === false) return false;
    return true;
  }
  const visibility = job?.publicFieldVisibility;
  if (!visibility || typeof visibility !== 'object') return true;
  // Stale jobs often keep skills/candidateRequirements:false from old defaults while
  // the CRM fields are filled. If content exists, treat as visible on the apply page.
  if (visibility[field] === false) {
    if (field === 'skills') {
      const skills = asPublicStringList(job?.skills);
      const preferred = asPublicStringList(job?.preferredSkills);
      if (skills.length || preferred.length) return true;
      if (extractSkillsFromDescriptionHtml(job?.description || job?.overview || '').length) return true;
    }
    if (field === 'candidateRequirements' && asPublicStringList(job?.candidateRequirements).length) {
      return true;
    }
    return false;
  }
  return true;
}

function buildRecruiterProfile(user) {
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

async function hydrateApplyJobPublicProfile(job) {
  if (!job?.id) return job;
  const needsAbout = job.aboutCompany == null;
  const needsRecruiter = !job.assignedTo && !job.recruiterProfile;
  if (!needsAbout && !needsRecruiter) return job;
  const idStr = String(job.id).trim();
  if (!/^[a-fA-F0-9]{24}$/.test(idStr) || typeof prisma.$runCommandRaw !== 'function') {
    return job;
  }
  try {
    const result = await prisma.$runCommandRaw({
      find: 'jobs',
      filter: { _id: { $oid: idStr } },
      projection: { aboutCompany: 1, recruiterProfile: 1, assignedToId: 1 },
      limit: 1,
    });
    const doc = result?.cursor?.firstBatch?.[0] || result?.documents?.[0] || null;
    if (!doc) return job;
    if (needsAbout && doc.aboutCompany != null) job.aboutCompany = doc.aboutCompany;
    if (needsRecruiter && doc.recruiterProfile) job.recruiterProfile = doc.recruiterProfile;
  } catch (err) {
    console.warn('[jobPublicApply] hydrate public profile failed:', err?.message || err);
  }
  return job;
}

function normalizePublicHtmlEntities(value) {
  let text = String(value || '');
  // Collapse double-escaped entities saved by rich-text editors (e.g. &amp;nbsp; -> space).
  for (let i = 0; i < 2; i += 1) {
    text = text
      .replace(/&amp;nbsp;/gi, ' ')
      .replace(/&amp;amp;/gi, '&amp;')
      .replace(/&amp;lt;/gi, '&lt;')
      .replace(/&amp;gt;/gi, '&gt;')
      .replace(/&amp;quot;/gi, '&quot;')
      .replace(/&amp;#39;/gi, '&#39;')
      .replace(/&amp;#x27;/gi, '&#x27;');
  }
  return text.replace(/&nbsp;/gi, ' ');
}

function toPlainCompareText(value) {
  return normalizePublicHtmlEntities(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isRawDuplicatedJdBlock(rawBody, { hasStructuredLists = false, titleNorm = '', overviewPlain = '' } = {}) {
  if (!hasStructuredLists) return false;
  const plain = toPlainCompareText(rawBody);
  if (!plain || plain.length < 80) return false;
  const looksLikeWholeJdDump =
    /\bkey responsibilities\b/i.test(plain) &&
    (/\brequirements\b/i.test(plain) || /\bdepartment\s*:/i.test(plain) || /\bposition\s*:/i.test(plain));
  if (looksLikeWholeJdDump) return true;
  if (overviewPlain && overviewPlain.length >= 80 && plain.startsWith(overviewPlain.slice(0, 80))) {
    if (/\b(department|position|employment type)\s*:/i.test(plain) || /\bjob overview\b/i.test(plain)) {
      return true;
    }
  }
  if (titleNorm && plain.startsWith(titleNorm) && /\bdepartment\s*:\s*/i.test(plain) && /\bposition\s*:\s*/i.test(plain)) {
    return true;
  }
  return false;
}

function stripLeadingRawRoleDetailsHtml(rawHtml) {
  const source = String(rawHtml || '').trim();
  if (!source) return source;
  // Match a leading raw <p>...</p> dump pasted from a JD containing "Role Details" + "Job Title:" + metadata.
  const leadMatch = source.match(/^<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!leadMatch) return source;
  const plain = toPlainCompareText(leadMatch[1]);
  const isRawMetadataDump =
    /\brole details\b/i.test(plain) &&
    /\bjob title\s*:/i.test(plain) &&
    (/\b(department|organization name|client|number of positions|salary range|target hire date)\s*:/i.test(plain));
  if (!isRawMetadataDump) return source;

  const rest = source.slice(leadMatch[0].length).trim();
  // Preserve just the readable Job Overview paragraph if it was fused at the end of that <p>.
  const innerClean = normalizePublicHtmlEntities(leadMatch[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const overviewMatch = innerClean.match(/\bJob\s+(?:Overview|Summary)\s+([\s\S]+)$/i);
  if (overviewMatch?.[1] && overviewMatch[1].trim().length >= 30) {
    const cleanOverview = overviewMatch[1]
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return `<h3>Job Overview</h3><p>${cleanOverview}</p>${rest}`;
  }
  return rest;
}

function sanitizePublicJobDescription(rawDescription, job) {
  let source = normalizePublicHtmlEntities(rawDescription).trim();
  if (!source) return null;
  if (job?.publicFieldVisibility && typeof job.publicFieldVisibility === 'object' && job.publicFieldVisibility.useRawJdHtml === true) {
    return source;
  }
  source = stripLeadingRawRoleDetailsHtml(source).trim();
  if (!source) return null;
  const hasStructuredLists =
    (Array.isArray(job?.keyResponsibilities) && job.keyResponsibilities.length > 0) ||
    (Array.isArray(job?.requirements) && job.requirements.length > 0) ||
    (Array.isArray(job?.candidateRequirements) && job.candidateRequirements.length > 0);
  if (!hasStructuredLists) return source;

  const titleNorm = toPlainCompareText(job?.title || '');
  const overviewPlain = toPlainCompareText(job?.overview || '');

  if (!/<h[1-3][^>]*>/i.test(source)) {
    return isRawDuplicatedJdBlock(source, { hasStructuredLists, titleNorm, overviewPlain }) ? null : source;
  }

  const parts = source.split(/(?=<h[1-3][^>]*>)/i);
  const kept = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const headingMatch = trimmed.match(/^<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/i);
    if (!headingMatch) {
      if (!isRawDuplicatedJdBlock(trimmed, { hasStructuredLists, titleNorm, overviewPlain })) {
        kept.push(trimmed);
      }
      continue;
    }
    const headingNorm = toPlainCompareText(headingMatch[2]);
    const body = trimmed.replace(/^<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>/i, '').trim();
    const isTitleHeading = Boolean(titleNorm && headingNorm === titleNorm);
    if (isRawDuplicatedJdBlock(body, { hasStructuredLists, titleNorm, overviewPlain })) {
      continue;
    }
    if (isTitleHeading && overviewPlain && toPlainCompareText(body).startsWith(overviewPlain.slice(0, 80)) && overviewPlain.length >= 80) {
      continue;
    }
    kept.push(trimmed);
  }
  return kept.join('').trim() || null;
}

function formatPublicJob(job) {
  const client = job.client;
  const showClient = isPortalFieldVisible(job, 'client');
  const showCompany = isPortalFieldVisible(job, 'companyName');
  const recruiterProfile =
    buildRecruiterProfile(job.assignedTo) ||
    (job.recruiterProfile && typeof job.recruiterProfile === 'object' ? job.recruiterProfile : null);
  const statusKey = String(job.status || '').trim().toUpperCase();
  const acceptingApplications = statusKey === 'OPEN' || statusKey === 'ACTIVE' || statusKey === 'PUBLISHED';
  let closedReason = null;
  if (!acceptingApplications) {
    if (statusKey === 'ON_HOLD') closedReason = 'on_hold';
    else if (statusKey === 'FILLED') closedReason = 'filled';
    else if (statusKey === 'DRAFT') closedReason = 'draft';
    else closedReason = 'closed';
  }

  const payload = {
    id: job.id,
    title: job.title,
    status: statusKey || null,
    statusLabel: String(job.statusLabel || '').trim() || null,
    acceptingApplications,
    closedReason,
    company: showCompany
      ? String(job.postingCompanyName || '').trim() || client?.companyName || null
      : null,
    companyLogo: showCompany ? client?.logo || null : null,
    showClientNamePublicly: showClient,
    publicFieldVisibility:
      job.publicFieldVisibility && typeof job.publicFieldVisibility === 'object'
        ? job.publicFieldVisibility
        : null,
    location: job.location || [job.city, job.state, job.country].filter(Boolean).join(', ') || null,
    description: sanitizePublicJobDescription(job.description || job.overview || null, job),
    overview: (() => {
      const hasStructuredLists =
        (Array.isArray(job?.keyResponsibilities) && job.keyResponsibilities.length > 0) ||
        (Array.isArray(job?.requirements) && job.requirements.length > 0) ||
        (Array.isArray(job?.candidateRequirements) && job.candidateRequirements.length > 0);
      const rawOverview = job.overview ? normalizePublicHtmlEntities(job.overview).trim() : '';
      if (!rawOverview) return null;
      return isRawDuplicatedJdBlock(rawOverview, {
        hasStructuredLists,
        titleNorm: toPlainCompareText(job?.title || ''),
      })
        ? null
        : rawOverview;
    })(),
    keyResponsibilities: job.keyResponsibilities || [],
    requirements: job.requirements || [],
    candidateRequirements: job.candidateRequirements || [],
    skills: (() => {
      const fromColumn = asPublicStringList(job.skills);
      if (fromColumn.length) return fromColumn;
      return extractSkillsFromDescriptionHtml(job.description || job.overview || '');
    })(),
    preferredSkills: asPublicStringList(job.preferredSkills),
    experienceRequired: job.experienceRequired || null,
    education: job.education || null,
    benefits: job.benefits || [],
    employmentType: job.type || null,
    workMode: job.workMode || job.jobLocationType || null,
    openings: job.openings,
    salary: job.salary,
    nationality: job.nationality || null,
    languages: Array.isArray(job.languages) ? job.languages : [],
    industryType: job.jobCategory || job.industryType || null,
    applicationFormNote: job.applicationFormNote || null,
    applicationFormLogo: job.applicationFormLogo || null,
    aboutCompany: String(job.aboutCompany || '').trim() || null,
    recruiterProfile,
  };

  if (!isPortalFieldVisible(job, 'location')) payload.location = null;
  if (!isPortalFieldVisible(job, 'salary')) payload.salary = null;
  if (!isPortalFieldVisible(job, 'jobDescription')) {
    payload.description = null;
    payload.overview = null;
    payload.benefits = [];
  }
  if (!isPortalFieldVisible(job, 'keyResponsibilities')) payload.keyResponsibilities = [];
  if (!isPortalFieldVisible(job, 'qualifications')) {
    payload.requirements = [];
    payload.education = null;
  }
  if (!isPortalFieldVisible(job, 'candidateRequirements')) payload.candidateRequirements = [];
  if (!isPortalFieldVisible(job, 'skills')) {
    payload.skills = [];
    payload.preferredSkills = [];
  }
  if (!isPortalFieldVisible(job, 'experience')) payload.experienceRequired = null;
  if (!isPortalFieldVisible(job, 'employmentType')) payload.employmentType = null;
  if (!isPortalFieldVisible(job, 'openings')) payload.openings = null;
  if (!isPortalFieldVisible(job, 'aboutCompany')) payload.aboutCompany = null;
  if (!isPortalFieldVisible(job, 'recruiterProfile')) payload.recruiterProfile = null;
  if (!isPortalFieldVisible(job, 'nationality')) payload.nationality = null;
  if (!isPortalFieldVisible(job, 'languages')) payload.languages = [];
  if (!isPortalFieldVisible(job, 'industryType')) payload.industryType = null;

  return payload;
}

async function mintUniqueApplyToken(jobId) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const token = generateApplyLinkToken();
    const clash = await prisma.job.findFirst({
      where: {
        applyLinkToken: token,
        id: { not: jobId },
        isDeleted: { not: true },
      },
      select: { id: true },
    });
    if (clash) continue;
    await prisma.job.update({
      where: { id: jobId },
      data: { applyLinkToken: token },
    });
    return token;
  }
  throw new Error('Could not allocate a unique apply link token');
}

/**
 * Return this job's apply token. If the stored token is missing OR shared with
 * another job (legacy duplicates), mint a fresh unique token for this job only.
 */
async function ensureApplyToken(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return null;
  const job = await prisma.job.findUnique({
    where: { id },
    select: { id: true, applyLinkToken: true, isDeleted: true },
  });
  if (!job || job.isDeleted) return null;

  const existing = String(job.applyLinkToken || '').trim();
  if (existing) {
    const owners = await prisma.job.findMany({
      where: {
        applyLinkToken: existing,
        isDeleted: { not: true },
      },
      select: { id: true },
      take: 5,
    });
    const shared = owners.some((row) => String(row.id) !== id);
    if (!shared) return existing;
    console.warn(
      `[apply-link] token collision for job ${id}; reissuing unique token (was shared with ${owners
        .map((row) => row.id)
        .filter((ownerId) => ownerId !== id)
        .join(', ')})`,
    );
  }

  return mintUniqueApplyToken(id);
}

export const jobPublicApplyService = {
  resolveJobFormSchema,

  async ensureApplyTokenForJob(jobId) {
    return ensureApplyToken(jobId);
  },

  async reissueApplyTokenForJob(jobId) {
    const id = String(jobId || '').trim();
    if (!id) return null;
    const job = await prisma.job.findUnique({
      where: { id },
      select: { id: true, isDeleted: true },
    });
    if (!job || job.isDeleted) return null;
    return mintUniqueApplyToken(id);
  },

  async listJobsForApplyToken(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return [];
    return prisma.job.findMany({
      where: {
        applyLinkToken: cleanToken,
        isDeleted: { not: true },
      },
      select: { id: true, title: true, updatedAt: true },
      take: 20,
    });
  },

  async getJobTenantForApplyLink(jobId) {
    return prisma.job.findUnique({
      where: { id: jobId },
      select: { tenantDbName: true },
    });
  },

  async listTemplates(req) {
    const templates = await prisma.jobApplicationFormTemplate.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return templates.map((t) => ({
      id: t.id,
      name: t.name,
      schema: t.schema,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
  },

  async createTemplate(req) {
    const name = String(req.body?.name || '').trim() || 'Untitled template';
    const schema =
      normalizeApplicationFormSchema(req.body?.schema) || defaultApplicationFormSchema();
    const row = await prisma.jobApplicationFormTemplate.create({
      data: {
        name,
        schema,
        createdById: req.user?.id || null,
      },
    });
    return { id: row.id, name: row.name, schema: row.schema };
  },

  async updateTemplate(id, req) {
    const name = req.body?.name != null ? String(req.body.name).trim() : undefined;
    const schema =
      req.body?.schema != null
        ? normalizeApplicationFormSchema(req.body.schema) || defaultApplicationFormSchema()
        : undefined;
    const row = await prisma.jobApplicationFormTemplate.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(schema ? { schema } : {}),
      },
    });
    return { id: row.id, name: row.name, schema: row.schema };
  },

  async deleteTemplate(id) {
    await prisma.jobApplicationFormTemplate.delete({ where: { id } });
    return { deleted: true };
  },

  async getPublicApplyPage(token) {
    const cleanToken = String(token || '').trim();
    // Load by token even when Closed / On Hold so the apply page can show
    // "this job is closed" instead of a generic 404.
    const matches = await prisma.job.findMany({
      where: {
        applyLinkToken: cleanToken,
        isDeleted: { not: true },
      },
      include: {
        client: { select: { companyName: true, logo: true } },
        assignedTo: {
          select: { id: true, name: true, email: true, avatar: true, designation: true },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 10,
    });
    if (!matches.length) {
      throw Object.assign(new Error('Apply link not found or job is no longer accepting applications'), {
        statusCode: 404,
      });
    }
    if (matches.length > 1) {
      console.warn(
        `[apply-link] token ${cleanToken} matched ${matches.length} jobs; using newest ${matches[0].id}`,
      );
    }
    const job = matches[0];
    await hydrateApplyJobPublicProfile(job);
    const formatted = formatPublicJob(job);
    const schema = formatted.acceptingApplications ? resolveJobFormSchema(job) : null;
    return {
      job: formatted,
      formSchema: schema,
      acceptingApplications: Boolean(formatted.acceptingApplications),
      closedReason: formatted.closedReason,
    };
  },

  async submitPublicApplication(token, { answers = {}, files = {} }) {
    const cleanToken = String(token || '').trim();
    const matches = await prisma.job.findMany({
      where: {
        applyLinkToken: cleanToken,
        isDeleted: { not: true },
      },
      include: {
        client: { select: { companyName: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 10,
    });
    const job = matches[0];
    if (!job) {
      throw Object.assign(new Error('Apply link not found'), { statusCode: 404 });
    }
    const statusKey = String(job.status || '').trim().toUpperCase();
    if (!['OPEN', 'ACTIVE', 'PUBLISHED'].includes(statusKey)) {
      const message =
        statusKey === 'ON_HOLD'
          ? 'This job is on hold and is not accepting applications'
          : 'This job is closed and is not accepting applications';
      throw Object.assign(new Error(message), { statusCode: 409 });
    }

    const schema = resolveJobFormSchema(job);
    if (!schema) {
      throw Object.assign(new Error('No application form configured'), { statusCode: 400 });
    }

    const parsedAnswers =
      typeof answers === 'string'
        ? JSON.parse(answers)
        : answers && typeof answers === 'object'
          ? answers
          : {};

    const tenantDb = getActiveTenantDbName() || '(default)';
    const answerLog = summarizeApplyAnswersForLog(schema, parsedAnswers, files);
    console.log('\n-------- Job apply link submission --------');
    console.log(`Tenant DB: ${tenantDb}`);
    console.log(`Job: ${job.title} (${job.id})`);
    console.log(`Apply token: ${String(token || '').trim()}`);
    console.log('Form responses:');
    for (const row of answerLog) {
      const preview =
        typeof row.value === 'object' ? JSON.stringify(row.value) : String(row.value ?? '');
      console.log(`  - ${row.label} (${row.type}): ${preview.slice(0, 500)}`);
    }
    console.log('-------------------------------------------\n');
    logger.info({
      evt: 'job_apply_link_submit',
      tenant: tenantDb,
      jobId: job.id,
      jobTitle: job.title,
      applyToken: String(token || '').trim(),
      formFields: answerLog,
    });

    for (const field of schema.fields) {
      if (field.type === 'section_title') continue;
      if (!field.required) continue;
      if (field.type === 'photo' || field.type === 'resume') {
        if (!files[field.id]) {
          throw Object.assign(new Error(`${field.label} is required`), { statusCode: 400 });
        }
        continue;
      }
      const val = parsedAnswers[field.id];
      if (val == null || String(val).trim() === '') {
        throw Object.assign(new Error(`${field.label} is required`), { statusCode: 400 });
      }
    }

    const email = extractEmail(parsedAnswers, schema);
    if (!email) {
      throw Object.assign(new Error('Email is required'), { statusCode: 400 });
    }

    const { firstName, lastName } = splitNameParts(parsedAnswers, schema);
    const phone = extractPhone(parsedAnswers, schema);
    const recruiterOwnerId = job.assignedToId || job.createdById || null;

    let educationJson = null;
    let workJson = null;
    for (const field of schema.fields) {
      if (field.type === 'education' && parsedAnswers[field.id]) {
        educationJson = parsedAnswers[field.id];
      }
      if (field.type === 'work_history' && parsedAnswers[field.id]) {
        workJson = parsedAnswers[field.id];
      }
    }

    let avatarUrl = null;
    let resumeUrl = null;
    for (const field of schema.fields) {
      const file = files[field.id];
      if (!file?.buffer) continue;
      const mime = file.mimetype || uploadContentTypeForFile(file.originalname);
      const folder =
        field.type === 'photo'
          ? 'jobportal/apply-photos'
          : 'jobportal/apply-resumes';
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      const uploaded = await uploadBufferToCloudinary(file.buffer, {
        folder,
        resourceType: field.type === 'photo' ? 'image' : 'raw',
        publicId: `${job.id}_${field.id}_${Date.now()}${ext || (field.type === 'resume' ? '.pdf' : '')}`,
        contentType: mime,
        originalFilename: file.originalname,
      });
      if (field.type === 'photo') avatarUrl = uploaded.secure_url || uploaded.url;
      if (field.type === 'resume') resumeUrl = uploaded.secure_url || uploaded.url;
    }

    let candidate = await prisma.candidate.findFirst({
      where: { email },
      select: { id: true, assignedJobs: true, stage: true },
    });

    const candidatePayload = {
      firstName: firstName || email.split('@')[0],
      lastName: lastName || '',
      email,
      phone: phone || undefined,
      avatar: avatarUrl || undefined,
      resume: resumeUrl || undefined,
      resumeUrl: resumeUrl || undefined,
      source: 'Job Apply Link',
      stage: 'Applied',
      status: 'ACTIVE',
      lastActivity: new Date(),
      assignedToId: recruiterOwnerId || undefined,
      createdById: job.createdById || recruiterOwnerId || undefined,
      cvEducationEntries: educationJson || undefined,
      cvWorkExperienceEntries: workJson || undefined,
    };

    if (candidate) {
      const union = new Set([
        ...(Array.isArray(candidate.assignedJobs) ? candidate.assignedJobs : []),
        job.id,
      ]);
      candidate = await prisma.candidate.update({
        where: { id: candidate.id },
        data: {
          ...candidatePayload,
          assignedJobs: Array.from(union),
        },
      });
    } else {
      candidate = await prisma.candidate.create({
        data: {
          ...candidatePayload,
          assignedJobs: [job.id],
        },
      });
    }

    const existingApp = await prisma.application.findFirst({
      where: { candidateId: candidate.id, jobId: job.id },
    });
    if (!existingApp) {
      await prisma.application.create({
        data: {
          candidateId: candidate.id,
          jobId: job.id,
          status: 'SUBMITTED',
          screeningAnswers: {
            schemaVersion: 1,
            answers: parsedAnswers,
            submittedVia: 'apply_link',
          },
        },
      });
    } else {
      await prisma.application.update({
        where: { id: existingApp.id },
        data: {
          screeningAnswers: {
            schemaVersion: 1,
            answers: parsedAnswers,
            submittedVia: 'apply_link',
          },
        },
      });
    }

    const existingMatch = await prisma.match.findFirst({
      where: { candidateId: candidate.id, jobId: job.id },
    });
    if (!existingMatch) {
      await prisma.match.create({
        data: {
          candidateId: candidate.id,
          jobId: job.id,
          score: 75,
          status: 'REVIEWED',
          notes: 'Applied via job apply link',
          evaluation: { origin: 'applied', source: 'apply_link' },
          createdById: job.createdById || job.assignedToId || undefined,
        },
      });
    }

    const appliedPipelineStage = await resolveJobPipelineStageForRole(
      job.id,
      PIPELINE_STAGES.APPLIED
    );
    const fallbackStage = await prisma.pipelineStage.findFirst({
      where: { jobId: job.id },
      orderBy: { order: 'asc' },
      select: { id: true },
    });
    const pipelineStageId = appliedPipelineStage?.id || fallbackStage?.id;
    if (pipelineStageId) {
      const pe = await prisma.pipelineEntry.findFirst({
        where: { candidateId: candidate.id, jobId: job.id },
      });
      if (!pe) {
        await prisma.pipelineEntry.create({
          data: {
            candidateId: candidate.id,
            jobId: job.id,
            stageId: pipelineStageId,
            movedById: recruiterOwnerId || undefined,
            notes: 'Applied via job apply link',
          },
        });
      } else {
        await prisma.pipelineEntry.update({
          where: { id: pe.id },
          data: {
            stageId: pipelineStageId,
            movedById: recruiterOwnerId || undefined,
            notes: 'Applied via job apply link',
          },
        });
      }
    }

    try {
      await updateCandidateStage({
        candidateId: candidate.id,
        jobId: job.id,
        stage: PIPELINE_STAGES.APPLIED,
        performedById: job.createdById || job.assignedToId || undefined,
        skipStageActivity: true,
      });
    } catch (stageErr) {
      console.warn('[jobPublicApply] stage update failed:', stageErr?.message || stageErr);
    }

    console.log('\n-------- Job apply link saved --------');
    console.log(`Tenant DB: ${tenantDb}`);
    console.log(`Candidate: ${candidate.firstName} ${candidate.lastName} (${candidate.id})`);
    console.log(`Email: ${candidate.email}`);
    console.log(`Stage: Applied | Owner: ${recruiterOwnerId || 'unassigned'}`);
    console.log('--------------------------------------\n');
    logger.info({
      evt: 'job_apply_link_saved',
      tenant: tenantDb,
      jobId: job.id,
      candidateId: candidate.id,
      email: candidate.email,
      stage: 'Applied',
      assignedToId: recruiterOwnerId,
    });

    await syncPortalCandidateAfterApplyLink(candidate, job);

    return {
      success: true,
      candidateId: candidate.id,
      jobId: job.id,
      message: 'Application submitted successfully',
    };
  },
};

export function buildApplyUrlFromToken(token, frontendBase, tenantDbName) {
  const base = String(frontendBase || process.env.FRONTEND_URL || 'http://localhost:3001').replace(
    /\/$/,
    ''
  );
  const tenant = String(tenantDbName || '').trim();
  const qs = tenant ? `?tenantDbName=${encodeURIComponent(tenant)}` : '';
  return `${base}/apply/${token}${qs}`;
}
