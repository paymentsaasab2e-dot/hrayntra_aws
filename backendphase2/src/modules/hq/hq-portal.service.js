import { env } from '../../config/env.js';
import {
  getCandidateCommonPrismaClient,
  getDefaultPrismaClient,
  getJobPortalPrismaClient,
  prisma,
  runWithTenantContext,
} from '../../config/prisma.js';
import { headquartersAuthService } from '../auth/headquarters-auth.service.js';
import {
  invalidatePortalJobsListCache,
  jobService,
  refreshJobPortalMirror,
  removeJobFromPortalDatabases,
} from '../job/job.service.js';
import {
  PUBLIC_ADZUNA_FEED_URL,
  PUBLIC_CAREERJET_FEED_URL,
  alreadyOptedIntoExternalFeeds,
  feedSkipReason,
  mergeFeedDistributionPlatforms,
} from './hq-portal-feed-push.util.js';
import { gciListService } from './global-candidate-index/gci.list.service.js';

const LIST_LIMIT = Math.min(
  10000,
  Math.max(100, Number(process.env.HQ_PORTAL_LIST_MAX || 2000) || 2000),
);

const CANDIDATE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  personId: true,
  currentTitle: true,
  designation: true,
  location: true,
  city: true,
  status: true,
  recruiterStatus: true,
  source: true,
  stage: true,
  avatar: true,
  createdAt: true,
  updatedAt: true,
};

function portalDbName() {
  const url = String(env.JOB_PORTAL_DATABASE_URL || env.DATABASE_URL || '').trim();
  if (!url) return 'jobportal';
  try {
    return new URL(url).pathname.replace(/^\//, '') || 'jobportal';
  } catch {
    return 'jobportal';
  }
}

function commonDbName() {
  const url = String(env.CANDIDATE_COMMON_DATABASE_URL || '').trim();
  if (url) {
    try {
      return new URL(url).pathname.replace(/^\//, '') || 'candidatecommon';
    } catch {
      return 'candidatecommon';
    }
  }
  return 'candidatecommon';
}

function fullName(first, last) {
  return [first, last].filter(Boolean).join(' ').trim() || '—';
}

function candidateKey(origin, id, tenantDbName = '') {
  return `${origin}:${tenantDbName || ''}:${id}`;
}

function hqCandidateIdentityScore(row) {
  let score = 0;
  if (String(row.personId || '').trim()) score += 16;
  const name = String(row.name || '').trim();
  if (name && name !== '—') score += 4;
  if (String(row.email || '').trim()) score += 4;
  if (String(row.phone || '').trim()) score += 2;
  if (String(row.location || '').trim() && row.location !== '—') score += 1;
  return score;
}

/** One human per HQ Candidates result — never list the same email twice. */
function collapseHqCandidateRows(rows) {
  const chosen = [];
  for (const row of rows || []) {
    const personId = String(row.personId || '').trim();
    const email = String(row.email || '').trim().toLowerCase();
    const name = String(row.name || '').trim();
    if (!personId && !email && (!name || name === '—')) continue;
    const idx = chosen.findIndex((prev) => {
      const prevPerson = String(prev.personId || '').trim();
      const prevEmail = String(prev.email || '').trim().toLowerCase();
      return (personId && prevPerson && personId === prevPerson) || (email && prevEmail && email === prevEmail);
    });
    if (idx < 0) {
      chosen.push(row);
    } else if (hqCandidateIdentityScore(row) > hqCandidateIdentityScore(chosen[idx])) {
      chosen[idx] = row;
    }
  }
  return chosen;
}

function notSoftDeletedWhere() {
  // MongoDB nullable booleans: legacy portal rows store isDeleted as null/unset.
  // `{ not: true }` excludes those rows; match Phase 1 listing behavior instead.
  return {
    OR: [{ isDeleted: false }, { isDeleted: { isSet: false } }],
  };
}

function jobKey(id, tenantDbName = '') {
  return `${tenantDbName || 'phase1'}:${id}`;
}

const JOB_FEED_PUSH_SELECT = {
  id: true,
  status: true,
  isDeleted: true,
  expectedClosureDate: true,
  visibility: true,
  distributionPlatforms: true,
  publishToAdzuna: true,
  publishToCareerjet: true,
  tenantDbName: true,
};

const FEED_PUSH_PAGE = 250;
const FEED_PUSH_MAX = 250000;

async function listJobsPaged(client, extraWhere = {}) {
  const out = [];
  let cursorId = null;
  for (;;) {
    const rows = await client.job.findMany({
      where: { ...notSoftDeletedWhere(), ...extraWhere },
      take: FEED_PUSH_PAGE,
      ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
      orderBy: { id: 'asc' },
      select: JOB_FEED_PUSH_SELECT,
    });
    if (!rows.length) break;
    out.push(...rows);
    cursorId = rows[rows.length - 1].id;
    if (rows.length < FEED_PUSH_PAGE) break;
    if (out.length >= FEED_PUSH_MAX) break;
  }
  return out;
}

function bumpReason(bag, reason) {
  bag[reason] = (bag[reason] || 0) + 1;
}

async function writeFeedOptIn(client, job) {
  await client.job.update({
    where: { id: job.id },
    data: {
      publishToAdzuna: true,
      publishToCareerjet: true,
      distributionPlatforms: mergeFeedDistributionPlatforms(job.distributionPlatforms),
    },
  });
}

async function writePortalFeedOptIn(job) {
  const portalDb = getJobPortalPrismaClient();
  const defaultDb = getDefaultPrismaClient();
  const clients = portalDb === defaultDb ? [portalDb] : [portalDb, defaultDb];
  let updated = false;
  for (const client of clients) {
    try {
      const row = await client.job.findUnique({
        where: { id: job.id },
        select: { id: true, distributionPlatforms: true },
      });
      if (!row) continue;
      await writeFeedOptIn(client, {
        id: row.id,
        distributionPlatforms: job.distributionPlatforms || row.distributionPlatforms,
      });
      updated = true;
    } catch (error) {
      console.warn(
        `[hq-portal] feed opt-in portal update failed for job ${job.id}:`,
        error?.message || error,
      );
    }
  }
  return updated;
}

function evaluatePortalKyc(candidate, profile) {
  const missing = [];
  const fullName =
    profile?.fullName || [candidate?.firstName, candidate?.lastName].filter(Boolean).join(' ');
  if (!String(fullName || '').trim()) missing.push('Full name');
  if (!profile?.dateOfBirth) missing.push('Date of birth');
  const phone = profile?.phoneNumber || candidate?.phone;
  if (!String(phone || '').trim()) missing.push('Phone number');
  if (!String(profile?.passportNumber || '').trim()) missing.push('Passport / ID number');
  if (!String(profile?.profilePhotoUrl || candidate?.avatar || '').trim()) missing.push('Profile photo');
  return { kycVerified: missing.length === 0, missing };
}

function toPortalCandidateRow(doc, origin, extra = {}) {
  const tenantDbName = extra.tenantDbName || '';
  return {
    id: doc.id,
    name: fullName(doc.firstName, doc.lastName),
    email: doc.email || extra.profileEmail || '',
    phone: doc.phone || '',
    personId: doc.personId || '',
    title: doc.currentTitle || doc.designation || '',
    location: doc.location || doc.city || '',
    status: String(doc.status || doc.recruiterStatus || doc.stage || '—'),
    source: doc.source || origin,
    stage: doc.stage || '',
    tenantDbName,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : null,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : null,
    origin,
    kycVerified: Boolean(extra.kycVerified),
    isInterviewer: Boolean(extra.isInterviewer),
  };
}

function toPortalJobRow(doc, origin, extra = {}) {
  const tenantDbName = extra.tenantDbName || doc.tenantDbName || '';
  const company =
    doc.client?.companyName ||
    doc.hiringManager ||
    (doc.showClientNamePublicly === false ? 'Confidential' : '') ||
    '—';

  let postedBy = 'Phase 1 portal';
  if (origin === 'phase2_crm' && tenantDbName) {
    postedBy = `CRM ${tenantDbName}`;
  } else if (tenantDbName) {
    postedBy = `Tenant ${tenantDbName}`;
  }

  const clientVisibleOnPortal =
    doc.showClientNamePublicly !== false &&
    !(
      doc.publicFieldVisibility &&
      typeof doc.publicFieldVisibility === 'object' &&
      doc.publicFieldVisibility.client === false
    );

  return {
    id: doc.id,
    title: doc.title || '—',
    company,
    clientName: doc.client?.companyName || '',
    showClientNamePublicly: clientVisibleOnPortal,
    hqHideClientName: doc.hqHideClientName === true,
    location: doc.location || doc.city || '',
    status: String(doc.status || '—'),
    workMode: doc.workMode || doc.jobLocationType || '',
    tenantDbName,
    postedBy,
    openings: doc.openings ?? 1,
    visibility: doc.visibility || '',
    origin,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : null,
    postedDate:
      doc.postedDate instanceof Date
        ? doc.postedDate.toISOString()
        : doc.createdAt instanceof Date
          ? doc.createdAt.toISOString()
          : null,
  };
}

async function resolveTenantDbNames() {
  const tenants = await headquartersAuthService.listTenants();
  return [
    ...new Set(
      (tenants || [])
        .map((tenant) => String(tenant?.tenantDbName || '').trim())
        .filter(Boolean),
    ),
  ];
}

async function fetchPhase2Candidates(tenantDbNames, { unlimited = false } = {}) {
  if (!tenantDbNames.length) return [];

  const perTenant = unlimited
    ? undefined
    : Math.min(500, Math.max(50, Math.ceil(LIST_LIMIT / tenantDbNames.length)));

  const batches = await Promise.all(
    tenantDbNames.map(async (tenantDbName) => {
      try {
        return await runWithTenantContext(tenantDbName, async () => {
          const rows = await prisma.candidate.findMany({
            where: notSoftDeletedWhere(),
            orderBy: { updatedAt: 'desc' },
            ...(perTenant ? { take: perTenant } : {}),
            select: CANDIDATE_SELECT,
          });
          return rows.map((row) =>
            toPortalCandidateRow(row, 'phase2_crm', { tenantDbName }),
          );
        });
      } catch (error) {
        console.warn(
          `[hq-portal] failed to load Phase 2 candidates for ${tenantDbName}:`,
          error?.message || error,
        );
        return [];
      }
    }),
  );

  return batches.flat();
}

async function fetchPhase2OpenJobs(tenantDbNames) {
  if (!tenantDbNames.length) return [];

  const perTenant = Math.min(
    500,
    Math.max(50, Math.ceil(LIST_LIMIT / tenantDbNames.length)),
  );

  const batches = await Promise.all(
    tenantDbNames.map(async (tenantDbName) => {
      try {
        return await runWithTenantContext(tenantDbName, async () => {
          const rows = await prisma.job.findMany({
            where: {
              ...notSoftDeletedWhere(),
              status: 'OPEN',
            },
            orderBy: { updatedAt: 'desc' },
            take: perTenant,
            include: {
              client: { select: { companyName: true } },
            },
          });
          return rows.map((row) =>
            toPortalJobRow(row, 'phase2_crm', { tenantDbName }),
          );
        });
      } catch (error) {
        console.warn(
          `[hq-portal] failed to load Phase 2 jobs for ${tenantDbName}:`,
          error?.message || error,
        );
        return [];
      }
    }),
  );

  return batches.flat();
}

/** Merge the `client` flag into an existing publicFieldVisibility map without dropping other keys. */
function mergeClientVisibility(existing, show) {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...existing } : {};
  base.client = show;
  return base;
}

/**
 * Flip `showClientNamePublicly` on the Phase 1 job row. The portal DB may be the
 * same client as the default one, so guard against updating twice.
 */
async function updatePortalJobClientVisibility(jobId, show, tenantClientId = null) {
  const portalDb = getJobPortalPrismaClient();
  const defaultDb = getDefaultPrismaClient();
  const clients = portalDb === defaultDb ? [portalDb] : [portalDb, defaultDb];

  let updated = false;
  for (const client of clients) {
    try {
      const row = await client.job.findUnique({
        where: { id: jobId },
        select: { id: true, clientId: true, publicFieldVisibility: true },
      });
      if (!row) continue;
      await client.job.update({
        where: { id: jobId },
        data: {
          showClientNamePublicly: show,
          hqHideClientName: !show,
          publicFieldVisibility: mergeClientVisibility(row.publicFieldVisibility, show),
          // Hiding the client also drops clientId from the mirror (see the portal
          // sync), so restore it when HQ makes the name public again.
          ...(show && !row.clientId && tenantClientId ? { clientId: tenantClientId } : {}),
        },
      });
      updated = true;
    } catch (error) {
      console.warn(
        `[hq-portal] portal client-name visibility update failed for job ${jobId}:`,
        error?.message || error,
      );
    }
  }
  return updated;
}

export const hqPortalService = {
  /**
   * Show / hide the client (company) name on the Phase 1 portal job cards and
   * job detail pages. Updates the Phase 2 tenant job (source of truth) plus the
   * Phase 1 portal mirror that backend1 reads.
   */
  async setPortalJobClientVisibility({ jobId, tenantDbName = '', showClientNamePublicly }) {
    const id = String(jobId || '').trim();
    if (!id) {
      throw new Error('Job ID is required');
    }
    const show = showClientNamePublicly !== false;

    const tenant = String(tenantDbName || '').trim();
    let updatedTenant = false;
    let tenantClientId = null;

    if (tenant) {
      await runWithTenantContext(tenant, async () => {
        const tenantJob = await prisma.job.findFirst({
          where: { id },
          select: { id: true, clientId: true, publicFieldVisibility: true },
        });
        if (!tenantJob) return;
        tenantClientId = tenantJob.clientId || null;
        await prisma.job.update({
          where: { id },
          data: {
            showClientNamePublicly: show,
            hqHideClientName: !show,
            publicFieldVisibility: mergeClientVisibility(tenantJob.publicFieldVisibility, show),
          },
        });
        updatedTenant = true;
      });
    }

    const updatedPortal = await updatePortalJobClientVisibility(id, show, tenantClientId);

    if (!updatedTenant && !updatedPortal) {
      throw new Error('Job not found in tenant or Phase 1 portal');
    }

    await invalidatePortalJobsListCache();

    return {
      jobId: id,
      tenantDbName: tenant,
      showClientNamePublicly: show,
      updatedTenant,
      updatedPortal,
    };
  },

  /**
   * Permanently remove a job from Phase 2 tenant DB and Phase 1 portal mirror.
   * Portal-only jobs (no tenant row) are removed from the shared portal DB only.
   */
  async deletePortalJob({ jobId, tenantDbName = '' }) {
    const id = String(jobId || '').trim();
    if (!id) {
      throw new Error('Job ID is required');
    }

    const tenant = String(tenantDbName || '').trim();
    let deletedFromTenant = false;
    let deletedFromPortal = false;

    if (tenant) {
      await runWithTenantContext(tenant, async () => {
        const tenantJob = await prisma.job.findFirst({
          where: { id },
          select: { id: true },
        });
        if (!tenantJob) return;

        try {
          await removeJobFromPortalDatabases(id);
          deletedFromPortal = true;
        } catch (error) {
          console.warn(
            `[hq-portal] portal mirror delete failed for job ${id}:`,
            error?.message || error,
          );
        }

        const result = await jobService.purgeCompletely(id);
        deletedFromTenant = Boolean(result?.deleted);
      });
    }

    if (!deletedFromPortal) {
      const portal = getJobPortalPrismaClient();
      const portalJob = await portal.job.findUnique({
        where: { id },
        select: { id: true },
      });
      if (portalJob) {
        await removeJobFromPortalDatabases(id);
        deletedFromPortal = true;
      }
    }

    if (!deletedFromTenant && !deletedFromPortal) {
      throw new Error('Job not found in tenant or Phase 1 portal');
    }

    return {
      jobId: id,
      tenantDbName: tenant,
      deletedFromTenant,
      deletedFromPortal,
    };
  },

  /**
   * One HQ action: mark every eligible open/published job for the public
   * Adzuna + Careerjet XML feeds (still one feed URL per platform).
   * Does not create per-job feed URLs or store API keys on jobs.
   */
  async pushEligibleJobsToExternalFeeds() {
    const portal = getJobPortalPrismaClient();
    const tenantDbNames = await resolveTenantDbNames();
    const skippedByReason = {};
    const seen = new Set();
    let scanned = 0;
    let eligible = 0;
    let updated = 0;
    let alreadyInFeed = 0;
    let mirroredToPortal = 0;
    let skipped = 0;

    const portalJobs = await listJobsPaged(portal);
    const portalById = new Map(portalJobs.map((job) => [String(job.id), job]));

    for (const tenantDbName of tenantDbNames) {
      try {
        await runWithTenantContext(tenantDbName, async () => {
          const tenantJobs = await listJobsPaged(prisma, { status: 'OPEN' });
          for (const job of tenantJobs) {
            const id = String(job.id);
            scanned += 1;
            seen.add(id);
            const reason = feedSkipReason(job);
            if (reason) {
              skipped += 1;
              bumpReason(skippedByReason, reason);
              continue;
            }
            eligible += 1;
            const portalJob = portalById.get(id);
            const tenantReady = alreadyOptedIntoExternalFeeds(job);
            const portalReady =
              portalJob &&
              alreadyOptedIntoExternalFeeds(portalJob) &&
              !feedSkipReason(portalJob);
            if (tenantReady && portalReady) {
              alreadyInFeed += 1;
              continue;
            }

            if (!tenantReady) {
              await writeFeedOptIn(prisma, job);
            }

            const needsMirror = !portalJob || Boolean(feedSkipReason(portalJob));
            if (needsMirror) {
              try {
                await refreshJobPortalMirror(id);
                mirroredToPortal += 1;
                updated += 1;
              } catch (error) {
                console.warn(
                  `[hq-portal] feed remirror failed for job ${id}:`,
                  error?.message || error,
                );
                skipped += 1;
                bumpReason(skippedByReason, 'mirror_failed');
              }
            } else {
              const wrote = await writePortalFeedOptIn(job);
              if (wrote) updated += 1;
            }
          }
        });
      } catch (error) {
        console.warn(
          `[hq-portal] feed push skipped tenant ${tenantDbName}:`,
          error?.message || error,
        );
      }
    }

    for (const job of portalJobs) {
      const id = String(job.id);
      if (seen.has(id)) continue;
      scanned += 1;
      seen.add(id);
      const reason = feedSkipReason(job);
      if (reason) {
        skipped += 1;
        bumpReason(skippedByReason, reason);
        continue;
      }
      eligible += 1;
      if (alreadyOptedIntoExternalFeeds(job)) {
        alreadyInFeed += 1;
        continue;
      }
      const wrote = await writePortalFeedOptIn(job);
      if (wrote) updated += 1;
    }

    await invalidatePortalJobsListCache();

    console.log('[hq-portal] pushed eligible jobs to Adzuna/Careerjet feeds', {
      scanned,
      eligible,
      updated,
      alreadyInFeed,
      mirroredToPortal,
      skipped,
    });

    return {
      scanned,
      eligible,
      updated,
      alreadyInFeed,
      mirroredToPortal,
      skipped,
      skippedByReason,
      feedUrls: {
        adzuna: PUBLIC_ADZUNA_FEED_URL,
        careerjet: PUBLIC_CAREERJET_FEED_URL,
      },
    };
  },

  /**
   * Phase 1 candidate directory for HQ Candidates — portal DB + common pool only.
   */
  async listAllCandidates(params = {}) {
    // GCI flag gate (Phase 4 human step): when enabled, serve from
    // headquarters.global_candidate_index; otherwise the legacy merge below
    // keeps serving /hq/candidates unchanged.
    if (env.HQ_GCI_ENABLED) {
      return gciListService.listCandidates(params);
    }
    const portal = getJobPortalPrismaClient();
    const common = getCandidateCommonPrismaClient();

    const [portalCandidateDocs, commonCandidateDocs] = await Promise.all([
      portal.candidate.findMany({
        where: notSoftDeletedWhere(),
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
        select: CANDIDATE_SELECT,
      }),
      common
        ? common.candidateCommon.findMany({
            orderBy: { syncedAt: 'desc' },
            take: LIST_LIMIT,
            select: {
              candidateId: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              personId: true,
              currentTitle: true,
              designation: true,
              location: true,
              city: true,
              stage: true,
              source: true,
              isVerified: true,
              syncedAt: true,
              updatedAt: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const portalIds = portalCandidateDocs.map((row) => String(row.id));
    let profileDocs = [];
    let interviewerDocs = [];
    try {
      [profileDocs, interviewerDocs] = await Promise.all([
        portalIds.length
          ? portal.candidateProfile.findMany({
              where: { candidateId: { in: portalIds } },
              select: {
                candidateId: true,
                fullName: true,
                email: true,
                dateOfBirth: true,
                phoneNumber: true,
                passportNumber: true,
                profilePhotoUrl: true,
              },
            })
          : Promise.resolve([]),
        portalIds.length
          ? portal.interviewerProfile.findMany({
              where: { candidateId: { in: portalIds } },
              select: { candidateId: true },
            })
          : Promise.resolve([]),
      ]);
    } catch (error) {
      console.warn('[hq-portal] KYC / interviewer enrich skipped:', error?.message || error);
    }

    const profileById = new Map(profileDocs.map((row) => [String(row.candidateId), row]));
    const interviewerIds = new Set(interviewerDocs.map((row) => String(row.candidateId)));
    const portalIdSet = new Set(portalIds);

    const portalCandidates = portalCandidateDocs.map((row) => {
      const profile = profileById.get(String(row.id));
      const kyc = evaluatePortalKyc(row, profile);
      return toPortalCandidateRow(row, 'phase1_portal', {
        kycVerified: kyc.kycVerified,
        isInterviewer: interviewerIds.has(String(row.id)),
        profileEmail: profile?.email || '',
      });
    });

    const commonOnlyCandidates = (commonCandidateDocs || [])
      .filter((row) => row?.candidateId && !portalIdSet.has(String(row.candidateId)))
      .map((row) =>
        toPortalCandidateRow(
          {
            id: row.candidateId,
            firstName: row.firstName,
            lastName: row.lastName,
            email: row.email,
            phone: row.phone,
            personId: row.personId,
            currentTitle: row.currentTitle,
            designation: row.designation,
            location: row.location,
            city: row.city,
            stage: row.stage,
            source: row.source || 'phase1',
            status: row.isVerified === false ? 'UNVERIFIED' : row.stage || 'NEW',
            createdAt: row.syncedAt,
            updatedAt: row.updatedAt,
          },
          'phase1_common',
          { kycVerified: Boolean(row.isVerified) },
        ),
      );

    const candidates = collapseHqCandidateRows([
      ...portalCandidates,
      ...commonOnlyCandidates,
    ]).sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });

    return {
      candidates,
      stats: {
        totalCandidates: candidates.length,
        portalCandidates: candidates.filter((row) => row.origin === 'phase1_portal').length,
        commonCandidates: candidates.filter((row) => row.origin === 'phase1_common').length,
        phase2Candidates: 0,
        tenantCount: 0,
      },
      storage: {
        portal: {
          engine: 'MongoDB',
          database: portalDbName(),
          collections: { candidates: 'candidates', jobs: 'jobs' },
        },
        common: common
          ? {
              engine: 'MongoDB',
              database: commonDbName(),
              collection: 'candidatecommon',
            }
          : null,
        phase2: {
          engine: 'MongoDB',
          tenantDatabases: [],
        },
      },
    };
  },

  async getPortalOverview() {
    const portal = getJobPortalPrismaClient();
    const common = getCandidateCommonPrismaClient();
    const tenantDbNames = await resolveTenantDbNames();

    const [
      portalCandidateDocs,
      commonCandidateDocs,
      portalJobDocs,
      phase2Candidates,
      phase2Jobs,
    ] = await Promise.all([
      portal.candidate.findMany({
        where: notSoftDeletedWhere(),
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
        select: CANDIDATE_SELECT,
      }),
      common
        ? common.candidateCommon.findMany({
            where: { isVerified: true },
            orderBy: { syncedAt: 'desc' },
            take: LIST_LIMIT,
            select: {
              candidateId: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              personId: true,
              currentTitle: true,
              designation: true,
              location: true,
              city: true,
              stage: true,
              source: true,
              syncedAt: true,
              updatedAt: true,
            },
          })
        : Promise.resolve([]),
      portal.job.findMany({
        where: notSoftDeletedWhere(),
        orderBy: { updatedAt: 'desc' },
        take: LIST_LIMIT,
        include: {
          client: { select: { companyName: true } },
        },
      }),
      fetchPhase2Candidates(tenantDbNames),
      fetchPhase2OpenJobs(tenantDbNames),
    ]);

    const portalIds = new Set(portalCandidateDocs.map((row) => String(row.id)));

    const portalCandidates = portalCandidateDocs.map((row) =>
      toPortalCandidateRow(row, 'phase1_portal'),
    );

    const commonOnlyCandidates = (commonCandidateDocs || [])
      .filter((row) => row?.candidateId && !portalIds.has(String(row.candidateId)))
      .map((row) =>
        toPortalCandidateRow(
          {
            id: row.candidateId,
            firstName: row.firstName,
            lastName: row.lastName,
            email: row.email,
            phone: row.phone,
            personId: row.personId,
            currentTitle: row.currentTitle,
            designation: row.designation,
            location: row.location,
            city: row.city,
            stage: row.stage,
            source: row.source || 'phase1',
            status: row.stage || 'NEW',
            createdAt: row.syncedAt,
            updatedAt: row.updatedAt,
          },
          'phase1_common',
        ),
      );

    const candidates = collapseHqCandidateRows([
      ...portalCandidates,
      ...commonOnlyCandidates,
      ...phase2Candidates,
    ]).sort((a, b) => {
      const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });

    const portalJobs = portalJobDocs.map((row) => toPortalJobRow(row, 'phase1_portal'));
    const portalMirroredKeys = new Set(
      portalJobs
        .filter((job) => job.tenantDbName)
        .map((job) => jobKey(job.id, job.tenantDbName)),
    );

    const phase2OnlyJobs = phase2Jobs.filter(
      (job) => !portalMirroredKeys.has(jobKey(job.id, job.tenantDbName)),
    );

    const jobByKey = new Map();
    for (const row of [...portalJobs, ...phase2OnlyJobs]) {
      jobByKey.set(jobKey(row.id, row.tenantDbName), row);
    }

    const jobs = Array.from(jobByKey.values()).sort((a, b) => {
      const ta = new Date(a.updatedAt || a.postedDate || 0).getTime();
      const tb = new Date(b.updatedAt || b.postedDate || 0).getTime();
      return tb - ta;
    });

    const phase2CandidateCount = phase2Candidates.length;
    const phase2JobCount = phase2OnlyJobs.length;
    const tenantJobs = jobs.filter((job) => Boolean(job.tenantDbName)).length;

    return {
      candidates,
      jobs,
      stats: {
        totalCandidates: candidates.length,
        portalCandidates: candidates.filter((row) => row.origin === 'phase1_portal').length,
        commonCandidates: candidates.filter((row) => row.origin === 'phase1_common').length,
        phase2Candidates: phase2CandidateCount,
        totalJobs: jobs.length,
        phase2Jobs: phase2JobCount,
        tenantJobs,
        portalOnlyJobs: jobs.length - tenantJobs,
        tenantCount: tenantDbNames.length,
      },
      storage: {
        portal: {
          engine: 'MongoDB',
          database: portalDbName(),
          collections: { candidates: 'candidates', jobs: 'jobs' },
        },
        common: common
          ? {
              engine: 'MongoDB',
              database: commonDbName(),
              collection: 'candidatecommon',
            }
          : null,
        phase2: {
          engine: 'MongoDB',
          tenantDatabases: tenantDbNames,
        },
      },
    };
  },

  /**
   * HQ: push selected Phase 2 tenant jobs into the Phase 1 job portal mirror.
   * Body jobs: [{ tenantDbName, jobId }]
   */
  async syncTenantJobsToPhase1({ jobs = [] } = {}) {
    const items = (Array.isArray(jobs) ? jobs : [])
      .map((row) => ({
        tenantDbName: String(row?.tenantDbName || '').trim(),
        jobId: String(row?.jobId || row?.id || '').trim(),
      }))
      .filter((row) => row.tenantDbName && row.jobId);

    if (!items.length) {
      throw Object.assign(new Error('Select at least one tenant job to sync'), { statusCode: 400 });
    }

    const byTenant = new Map();
    for (const item of items) {
      if (!byTenant.has(item.tenantDbName)) byTenant.set(item.tenantDbName, []);
      byTenant.get(item.tenantDbName).push(item.jobId);
    }

    const results = [];
    let synced = 0;
    let failed = 0;

    for (const [tenantDbName, jobIds] of byTenant.entries()) {
      try {
        await runWithTenantContext(tenantDbName, async () => {
          for (const jobId of [...new Set(jobIds)]) {
            try {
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
                failed += 1;
                results.push({
                  tenantDbName,
                  jobId,
                  ok: false,
                  error: 'Job not found in tenant',
                });
                continue;
              }

              const prev =
                job.distributionPlatforms && typeof job.distributionPlatforms === 'object'
                  ? { ...job.distributionPlatforms }
                  : {};
              const nextPlatforms = {
                ...prev,
                hryantra: true,
                hryantra_job_board: true,
              };

              await prisma.job.update({
                where: { id: jobId },
                data: { distributionPlatforms: nextPlatforms },
              });

              await refreshJobPortalMirror(jobId);
              synced += 1;
              results.push({
                tenantDbName,
                jobId,
                title: job.title,
                ok: true,
              });
            } catch (error) {
              failed += 1;
              results.push({
                tenantDbName,
                jobId,
                ok: false,
                error: error?.message || 'Sync failed',
              });
            }
          }
        });
      } catch (error) {
        for (const jobId of jobIds) {
          failed += 1;
          results.push({
            tenantDbName,
            jobId,
            ok: false,
            error: error?.message || `Tenant ${tenantDbName} unavailable`,
          });
        }
      }
    }

    try {
      await invalidatePortalJobsListCache();
    } catch (error) {
      console.warn('[hq-portal] portal cache invalidate failed:', error?.message || error);
    }

    return {
      requested: items.length,
      synced,
      failed,
      results,
    };
  },
};
