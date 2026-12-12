const { prisma, retryQuery } = require('../lib/prisma');
const matchingService = require('../services/matching.service');
const { runJobMatchingPipeline: runJobMatchingPipelinePhase1 } = require('../services/job-matching-pipeline-phase1.service');
const { formatPortalJob, hydrateJobsPublicProfileFields, shouldShowClientNamePublicly, resolvePublicCompanyName } = require('../utils/formatPortalJob.util');
const { normalizeContentLocale } = require('../services/contentTranslation.service');
const { localizePortalJob, localizePortalJobs } = require('../utils/localizePortalJob.util');
const {
  recordAdminAudit,
  auditContextFromReq,
} = require('../services/audit.service');
const { sendAdzunaXml } = require('../routes/adzuna.routes');
const { sendCareerjetXml } = require('../routes/careerjet.routes');
const { getAdzunaStatus: adzunaStatus } = require('../services/adzuna.service');

// simple in-memory cache
const cache = {
  jobs: null,
  lastFetched: 0,
  TTL: 300000, // 5 minutes
  /** Bump when job list payload shape changes so old cache entries cannot hide new fields (e.g. screening questions). */
  version: 10,
};

function invalidateJobsListCache() {
  cache.jobs = null;
  cache.lastFetched = 0;
}

/** When recruiters upload a job / apply-form image, Phase 2 stores HTTPS URL here — use for portal job cards */
function listingImageUrlFromJob(job) {
  const raw = job?.applicationFormLogo;
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return /^https?:\/\//i.test(t) ? t : null;
}

/** Job-specific image wins; else CRM client logo — never when client is hidden from public. */
function jobListingThumbnail(job) {
  if (!shouldShowClientNamePublicly(job)) return null;
  const custom = listingImageUrlFromJob(job);
  if (custom) return custom;
  if (typeof job.client?.logo === 'string' && job.client.logo.trim()) return job.client.logo.trim();
  if (typeof job.company?.logoUrl === 'string' && job.company.logoUrl.trim()) return job.company.logoUrl.trim();
  return null;
}

/**
 * The portal/CRM may send a `workMode` filter as any of: "Remote", "REMOTE", "remote",
 * "On-site", "On_Site", "ON_SITE", "Hybrid", etc. Phase 2 also writes free-form
 * display strings into the shared Mongo collection, so the stored value can take
 * any of those forms. We return the full list of variants to OR-match in Prisma.
 * Returns null when the value can't be classified (so we skip the filter instead
 * of crashing the listing).
 */
function workModeFilterVariants(value) {
  if (typeof value !== 'string') return null;
  const key = value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!key) return null;
  if (key.includes('remote') || key === 'wfh' || key.includes('work from home')) {
    return ['REMOTE', 'Remote', 'remote'];
  }
  if (key.includes('hybrid')) {
    return ['HYBRID', 'Hybrid', 'hybrid'];
  }
  if (
    key.includes('on site') ||
    key.includes('onsite') ||
    key.includes('office') ||
    key === 'on premise' ||
    key === 'on premises'
  ) {
    return ['ON_SITE', 'On-site', 'On_Site', 'on site', 'on_site', 'onsite', 'On site', 'Onsite', 'onSite'];
  }
  return null;
}

/**
 * Same idea for `employmentType` — collect all reasonable variants of FULL_TIME / PART_TIME /
 * CONTRACT / INTERNSHIP / FREELANCE so an OR-match works regardless of how Phase 2 stored it.
 */
function employmentTypeFilterVariants(value) {
  if (typeof value !== 'string') return null;
  const key = value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!key) return null;
  if (key.includes('full')) return ['FULL_TIME', 'Full-time', 'Full Time', 'full time', 'full_time', 'fullTime'];
  if (key.includes('part')) return ['PART_TIME', 'Part-time', 'Part Time', 'part time', 'part_time', 'partTime'];
  if (key.includes('contract')) return ['CONTRACT', 'Contract', 'contract'];
  if (key.includes('intern')) return ['INTERNSHIP', 'Internship', 'internship'];
  if (key.includes('freelance') || key.includes('temp')) return ['FREELANCE', 'Freelance', 'freelance'];
  return null;
}

/**
 * Raised when prisma/schema.prisma was updated (Job.workMode as String) but
 * `prisma generate` was not rerun while the backend still holds the Prisma DLL open (Windows EPERM).
 */
function prismaStaleWorkModeHint(error) {
  const message = String(error?.message || '');
  if (!/not found in enum/i.test(message) || !/WorkMode/i.test(message)) return null;
  return (
    'Regenerate Prisma Client: stop this backend (all `node`/watch processes using backend1), ' +
    'then in `backend1` run `npx prisma generate` (Windows EPERM = engine DLL still locked until Node exits). '
  );
}

function isDbUnavailableError(error) {
  const message = String(error?.message || '');
  return (
    error?.code === 'P2010' ||
    error?.code === 'P1001' ||
    message.includes('Server selection timeout') ||
    message.includes('No available servers') ||
    message.includes('ReplicaSetNoPrimary') ||
    message.includes('No such host is known') ||
    message.includes('ECONNREFUSED') ||
    message.includes('ETIMEDOUT') ||
    message.includes('connection')
  );
}

/**
 * Alias of GET /api/adzuna/jobs.xml
 * GET /api/jobs/adzuna.xml
 */
async function getAdzunaFeed(req, res) {
  return sendAdzunaXml(req, res);
}

/**
 * Alias of GET /api/careerjet/jobs.xml
 * GET /api/jobs/careerjet.xml
 */
async function getCareerjetFeed(req, res) {
  return sendCareerjetXml(req, res);
}

/**
 * GET /api/jobs/adzuna/status
 */
async function getAdzunaStatus(req, res) {
  return adzunaStatus(req, res);
}

/**
 * Get all active jobs
 * GET /api/jobs
 */
async function getAllJobs(req, res) {
  try {
    const { page = 1, limit = 10, location, industry, workMode, employmentType, includeInactive, locale: localeQuery } = req.query;
    const locale = normalizeContentLocale(localeQuery);
    
    // Check cache for default query (page 1, limit 10, no filters, English only)
    const isDefaultQuery =
      page == 1 && limit == 10 && !location && !industry && !workMode && !employmentType && locale === 'en';
    if (
      isDefaultQuery &&
      cache.jobs &&
      cache.storedVersion === cache.version &&
      Date.now() - cache.lastFetched < cache.TTL
    ) {
      console.log('⚡ Serving jobs list from cache');
      return res.json(cache.jobs);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const startedAt = Date.now();

    // Build where clause
    const where = {};

    // Phase 2 mirrors Closed / On Hold / Draft / Filled as non-OPEN. Never show
    // those on the candidate Explore Jobs list. Legacy rows with null status
    // stay visible so older portal jobs are not wiped.
    const inactivePortalStatuses = [
      'CLOSED',
      'ON_HOLD',
      'FILLED',
      'DRAFT',
      'PAUSED',
      'INACTIVE',
      'UNPUBLISHED',
      'REJECTED',
    ];
    if (String(includeInactive || '').trim() !== '1' && String(includeInactive || '').trim() !== 'true') {
      where.NOT = {
        status: { in: inactivePortalStatuses },
      };
    }

    if (location) {
      where.location = {
        contains: location,
      };
    }

    if (industry) {
      where.industry = {
        contains: industry,
      };
    }

    const workModeVariants = workModeFilterVariants(workMode);
    if (workModeVariants) {
      where.OR = (where.OR || []).concat([
        { workMode: { in: workModeVariants } },
        { jobLocationType: { in: workModeVariants } },
      ]);
    } else if (workMode) {
      console.warn(`⚠️ Ignoring unrecognized workMode filter "${workMode}" — falling back to no work-mode filter`);
    }

    const employmentTypeVariants = employmentTypeFilterVariants(employmentType);
    if (employmentTypeVariants) {
      where.employmentType = { in: employmentTypeVariants };
    } else if (employmentType) {
      console.warn(`⚠️ Ignoring unrecognized employmentType filter "${employmentType}" — falling back to no employment-type filter`);
    }

    console.log(
      `📥 DB fetch requested: jobs-list | page=${page} | limit=${limit} | location=${location || '-'} | industry=${industry || '-'} | workMode=${workMode || '-'}${workModeVariants ? '→[' + workModeVariants.join(',') + ']' : ''} | employmentType=${employmentType || '-'}${employmentTypeVariants ? '→[' + employmentTypeVariants.join(',') + ']' : ''}`
    );

    // Fetch jobs with retry support to survive transient DB/connectivity failures.
    const [jobs, total] = await retryQuery(async () => {
      return await Promise.all([
        prisma.job.findMany({
          where,
          include: {
            company: {
              select: {
                id: true,
                name: true,
                logoUrl: true,
              },
            },
            client: {
              select: {
                id: true,
                companyName: true,
                logo: true,
              },
            },
          },
          orderBy: {
            postedAt: 'desc',
          },
          skip,
          take: parseInt(limit),
        }),
        prisma.job.count({ where }),
      ]);
    });

    await hydrateJobsPublicProfileFields(prisma, jobs);

    // Format jobs for frontend (includes Phase 2 CRM fields for job detail UI)
    const formattedJobs = jobs.map((job) => {
      const thumb = jobListingThumbnail(job);
      return {
        ...formatPortalJob(job, { thumbnail: thumb }),
        matchScore: null,
        assignedRecruiter: null,
      };
    });
    const localizedJobs = await localizePortalJobs(formattedJobs, locale);

    console.log(
      `📦 DB fetch result: jobs-list | page=${page} | limit=${limit} | locale=${locale} | returned=${jobs.length} | total=${total} | elapsedMs=${Date.now() - startedAt}`
    );

    const responsePayload = {
      success: true,
      data: {
        jobs: localizedJobs,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
    };

    if (isDefaultQuery) {
      cache.jobs = responsePayload;
      cache.lastFetched = Date.now();
      cache.storedVersion = cache.version;
    }

    res.json(responsePayload);
  } catch (error) {
    if (isDbUnavailableError(error)) {
      console.warn('DB unavailable in getAllJobs:', error?.message || error);
      if (
        cache.jobs &&
        cache.storedVersion === cache.version &&
        Date.now() - cache.lastFetched < cache.TTL
      ) {
        console.log('Serving stale cached jobs due to DB outage');
        return res.json(cache.jobs);
      }
      return res.status(503).json({
        success: false,
        message: 'Database unavailable',
      });
    }

    const hint = prismaStaleWorkModeHint(error);
    if (hint) {
      console.error('Error fetching jobs (stale Prisma client suspected):', error?.message || error);
      console.error(hint);
    } else {
      console.error('Error fetching jobs:', error);
    }
    res.status(500).json({
      success: false,
      message: hint || 'Failed to fetch jobs',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
      hint: hint || undefined,
    });
  }
}

/**
 * Get job by ID
 * GET /api/jobs/:jobId
 */
async function getJobById(req, res) {
  try {
    const { jobId } = req.params;
    const startedAt = Date.now();

    if (!jobId) {
      return res.status(400).json({
        success: false,
        message: 'Job ID is required',
      });
    }

    console.log(`📥 DB fetch requested: job-by-id | jobId=${jobId}`);
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        company: true,
        client: true,
      },
    });

    if (!job) {
      return res.status(404).json({
        success: false,
        message: 'Job not found',
      });
    }

    await hydrateJobsPublicProfileFields(prisma, job);

    console.log(
      `📦 DB fetch result: job-by-id | jobId=${jobId} | found=true | elapsedMs=${Date.now() - startedAt}`
    );

    const thumb = jobListingThumbnail(job);
    const locale = normalizeContentLocale(req.query.locale);
    const formattedJob = {
      ...formatPortalJob(job, { thumbnail: thumb }),
      assignedRecruiter: null,
    };
    const localizedJob = await localizePortalJob(formattedJob, locale);

    res.json({
      success: true,
      data: localizedJob,
    });
  } catch (error) {
    console.error('Error fetching job:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch job',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
}

/**
 * Seed sample jobs for testing
 * POST /api/jobs/seed
 */
async function seedSampleJobs(req, res) {
  try {
    // Check if companies exist, if not create them
    let company1 = await prisma.company.findFirst({
      where: { name: 'Tech Solutions Inc' },
    });

    if (!company1) {
      company1 = await prisma.company.create({
        data: {
          name: 'Tech Solutions Inc',
          industry: 'Technology',
          location: 'San Francisco, CA',
          overview: 'Leading technology solutions provider',
        },
      });
    }

    let company2 = await prisma.company.findFirst({
      where: { name: 'Digital Innovations Ltd' },
    });

    if (!company2) {
      company2 = await prisma.company.create({
        data: {
          name: 'Digital Innovations Ltd',
          industry: 'Software',
          location: 'New York, NY',
          overview: 'Innovative software development company',
        },
      });
    }

    let company3 = await prisma.company.findFirst({
      where: { name: 'Global Systems Corp' },
    });

    if (!company3) {
      company3 = await prisma.company.create({
        data: {
          name: 'Global Systems Corp',
          industry: 'IT Services',
          location: 'Austin, TX',
          overview: 'Global IT services and consulting',
        },
      });
    }

    // Create sample jobs
    const sampleJobs = [
      {
        companyId: company1.id,
        title: 'Senior Software Engineer',
        location: 'San Francisco, CA',
        salaryMin: 120000,
        salaryMax: 180000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '5+ Years',
        employmentType: 'FULL_TIME',
        workMode: 'HYBRID',
        industry: 'Technology',
        aboutRole: 'We are looking for an experienced software engineer to join our team.',
        responsibilities: 'Design and develop scalable web applications. Lead technical initiatives.',
        visaSponsorship: true,
        isActive: true,
      },
      {
        companyId: company2.id,
        title: 'Full Stack Developer',
        location: 'New York, NY',
        salaryMin: 100000,
        salaryMax: 150000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '3-5 Years',
        employmentType: 'FULL_TIME',
        workMode: 'REMOTE',
        industry: 'Software',
        aboutRole: 'Join our dynamic team to build cutting-edge applications.',
        responsibilities: 'Develop frontend and backend features. Collaborate with cross-functional teams.',
        visaSponsorship: false,
        isActive: true,
      },
      {
        companyId: company3.id,
        title: 'DevOps Engineer',
        location: 'Austin, TX',
        salaryMin: 110000,
        salaryMax: 160000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '3+ Years',
        employmentType: 'FULL_TIME',
        workMode: 'ON_SITE',
        industry: 'IT Services',
        aboutRole: 'Help us build and maintain our cloud infrastructure.',
        responsibilities: 'Manage CI/CD pipelines. Monitor and optimize system performance.',
        visaSponsorship: true,
        isActive: true,
      },
      {
        companyId: company1.id,
        title: 'React Developer',
        location: 'San Francisco, CA',
        salaryMin: 90000,
        salaryMax: 130000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '2-4 Years',
        employmentType: 'FULL_TIME',
        workMode: 'REMOTE',
        industry: 'Technology',
        aboutRole: 'Build beautiful and responsive user interfaces.',
        responsibilities: 'Develop React components. Implement responsive designs.',
        visaSponsorship: false,
        isActive: true,
      },
      {
        companyId: company2.id,
        title: 'Backend Developer',
        location: 'New York, NY',
        salaryMin: 105000,
        salaryMax: 155000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '3-5 Years',
        employmentType: 'FULL_TIME',
        workMode: 'HYBRID',
        industry: 'Software',
        aboutRole: 'Design and implement robust backend systems.',
        responsibilities: 'Develop RESTful APIs. Optimize database queries.',
        visaSponsorship: true,
        isActive: true,
      },
      {
        companyId: company1.id,
        title: 'Senior Financial Analyst',
        location: 'New York, NY',
        salaryMin: 95000,
        salaryMax: 140000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '4+ Years',
        employmentType: 'FULL_TIME',
        workMode: 'HYBRID',
        industry: 'Finance',
        aboutRole: 'Strategic financial planning and analysis role in a high-growth fintech.',
        responsibilities: 'Manage financial modeling. Drive annual budgeting process.',
        visaSponsorship: false,
        isActive: true,
      },
      {
        companyId: company2.id,
        title: 'Investment Banking Associate',
        location: 'London, UK',
        salaryMin: 130000,
        salaryMax: 190000,
        salaryCurrency: 'USD',
        salaryType: 'ANNUAL',
        experienceLevel: '3-5 Years',
        employmentType: 'FULL_TIME',
        workMode: 'ON_SITE',
        industry: 'Banking',
        aboutRole: 'Join our M&A team for high-value transactional work.',
        responsibilities: 'Build pitch decks. Analyze market trends.',
        visaSponsorship: true,
        isActive: true,
      },
    ];

    // Check if jobs already exist for these titles
    const existingTitles = await prisma.job.findMany({
      where: {
        title: { in: sampleJobs.map(j => j.title) },
      },
      select: { title: true },
    });

    const existingTitlesSet = new Set(existingTitles.map(j => j.title));

    // Filter out jobs that already exist
    const jobsToCreate = sampleJobs.filter(job => !existingTitlesSet.has(job.title));

    if (jobsToCreate.length === 0) {
      // All jobs exist, return existing ones
      const allJobs = await prisma.job.findMany({
        where: { isActive: true },
        include: {
          company: {
            select: {
              id: true,
              name: true,
              logoUrl: true,
            },
          },
        },
        orderBy: { postedAt: 'desc' },
        take: 10,
      });

      return res.json({
        success: true,
        message: 'Sample jobs already exist',
        data: {
          existingCount: allJobs.length,
          jobs: allJobs,
        },
      });
    }

    // Create new jobs
    const createdJobs = await Promise.all(
      jobsToCreate.map((job) => prisma.job.create({ data: job }))
    );

    res.json({
      success: true,
      message: 'Sample jobs created successfully',
      data: {
        count: createdJobs.length,
        jobs: createdJobs,
      },
    });
  } catch (error) {
    const message = String(error?.message || '');
    const isDbUnavailable =
      error?.code === 'P2010' ||
      message.includes('Server selection timeout') ||
      message.includes('No such host is known') ||
      message.includes('forcibly closed by the remote host') ||
      message.includes('connection');

    if (isDbUnavailable) {
      console.warn('DB unavailable - seedSampleJobs skipped');
      return res.status(503).json({
        success: false,
        message: 'Database unavailable',
      });
    }

    console.error('Error seeding jobs:', message);
    res.status(500).json({
      success: false,
      message: 'Failed to seed jobs',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
}

/**
 * Recommend jobs based on search query (for autocomplete) — database jobs only.
 * GET /api/jobs/recommend?q=...
 */
async function recommendJobs(req, res) {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) {
      return res.json({ success: true, data: [] });
    }

    const startedAt = Date.now();
    const query = String(q).trim();

    const jobs = await prisma.job.findMany({
      where: {
        AND: [
          {
            NOT: {
              status: {
                in: ['CLOSED', 'ON_HOLD', 'FILLED', 'DRAFT', 'PAUSED', 'INACTIVE', 'UNPUBLISHED', 'REJECTED'],
              },
            },
          },
          {
            OR: [
              { title: { contains: query, mode: 'insensitive' } },
              { skills: { hasSome: [query] } },
              { industry: { contains: query, mode: 'insensitive' } },
              { jobCategory: { contains: query, mode: 'insensitive' } },
            ],
          },
        ],
      },
      include: {
        company: { select: { id: true, name: true, logoUrl: true } },
        client: { select: { companyName: true, logo: true } },
      },
      take: 12,
      orderBy: { postedAt: 'desc' },
    });

    console.log(
      `📦 Job recommend (DB only): q="${query}" | jobs=${jobs.length} | elapsedMs=${Date.now() - startedAt}`
    );

    const dbFormatted = jobs.map((job) => ({
      id: job.id,
      title: job.title,
      company: resolvePublicCompanyName(job, null),
      location: job.location,
      type: job.type || job.employmentType || 'Full-time',
      logo: jobListingThumbnail(job) || '',
      isAiSuggestion: false,
    }));

    res.json({
      success: true,
      data: dbFormatted,
    });
  } catch (error) {
    console.error('Error recommending jobs:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to recommend jobs',
    });
  }
}

/**
 * Recommend locations from jobs in the database only (no AI / static hubs).
 * GET /api/jobs/location-recommend?q=...
 */
async function recommendLocations(req, res) {
  try {
    const { q } = req.query;
    if (!q || q.length < 1) {
      return res.json({ success: true, data: [] });
    }

    const query = String(q).trim();
    const dbJobs = await prisma.job.findMany({
      where: {
        OR: [
          { location: { contains: query, mode: 'insensitive' } },
          { city: { contains: query, mode: 'insensitive' } },
          { state: { contains: query, mode: 'insensitive' } },
          { country: { contains: query, mode: 'insensitive' } },
        ],
      },
      select: { location: true, city: true, state: true, country: true },
      take: 80,
      orderBy: { postedAt: 'desc' },
    });

    const seen = new Set();
    const final = [];
    for (const row of dbJobs) {
      const labels = [
        row.location,
        [row.city, row.state, row.country].filter(Boolean).join(', '),
        row.city,
        row.country,
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      for (const loc of labels) {
        const normalized = loc.toLowerCase();
        if (seen.has(normalized)) continue;
        if (!normalized.includes(query.toLowerCase())) continue;
        seen.add(normalized);
        final.push({ name: loc, isAi: false, isDb: true });
        if (final.length >= 12) break;
      }
      if (final.length >= 12) break;
    }

    res.json({
      success: true,
      data: final,
    });
  } catch (error) {
    console.error('Error recommending locations:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to recommend locations',
    });
  }
}

/**
 * Get personalized job recommendations for a specific candidate
 * Uses an advanced 3-Step tiered ranking pipeline:
 * Rule-based (Top 40) -> Embeddings (Top 10) -> GPT Analysis (Top 5)
 */
async function getPersonalizedJobs(req, res) {
  try {
    const { candidateId, locale: localeQuery } = req.query;
    const locale = normalizeContentLocale(localeQuery);
    if (!candidateId) return res.status(400).json({ success: false, message: 'Candidate ID is required' });

    // 1. Fetch Candidate Context
    const candidate = await prisma.candidate.findUnique({
      where: { id: candidateId },
      include: {
        resume: true,
        summary: true,
        profile: true,
        skills: { include: { skill: true } },
        workExperiences: true,
        careerPreferences: true,
        educations: true,
        project: true,
        internship: true,
        certifications: true,
        gapExplanation: true,
        visaWorkAuthorization: true
      }
    });

    if (!candidate) return res.status(404).json({ success: false, message: 'Candidate not found' });
    const candidateSnapshot = matchingService.summarizeCandidate(candidate);

    // 2. Fetch Active Jobs
    const activeJobs = await prisma.job.findMany({
      where: {},
      include: {
        company: { select: { name: true, logoUrl: true } },
        client: { select: { companyName: true, logo: true } }
      },
      take: 100 // Bounded pool for matching (was 500; keep personalized quality without huge fetch)
    });

    await hydrateJobsPublicProfileFields(prisma, activeJobs);

    console.log(`🤖 AI Pipeline: Initial Rule Scan for ${activeJobs.length} roles...`);

    console.log('\n' + '='.repeat(90));
    console.log('PERSONALIZED JOB MATCHING STARTED');
    console.log('='.repeat(90));
    console.log(`Candidate ID: ${candidateId}`);
    console.log(`Total jobs fetched from database for scan: ${activeJobs.length}`);
    console.log('Extracted Candidate Data:', JSON.stringify({
      id: candidateSnapshot.id,
      name: candidateSnapshot.name,
      email: candidateSnapshot.email,
      currentTitle: candidateSnapshot.currentTitle,
      currentLocation: candidateSnapshot.currentLocation,
      candidateExperience: candidateSnapshot.candidateExperience,
      preferredRoles: candidateSnapshot.preferredRoles,
      preferredLocations: candidateSnapshot.preferredLocations,
      preferredIndustry: candidateSnapshot.preferredIndustry,
      preferredWorkMode: candidateSnapshot.preferredWorkMode,
      currentSalary: candidateSnapshot.currentSalary,
      expectedSalary: candidateSnapshot.expectedSalary,
      availabilityToStart: candidateSnapshot.availabilityToStart,
      openToRelocation: candidateSnapshot.openToRelocation,
      workTitles: candidateSnapshot.workTitles,
      skillsCount: candidateSnapshot.normalizedSkills.length,
      skills: candidateSnapshot.normalizedSkills,
      keywordsCount: candidateSnapshot.keywords.length,
      summaryText: candidateSnapshot.summaryText,
    }, null, 2));
    console.log('AI Pipeline: Initial Rule Scan started...');

    // --- STEP 1: RULE-BASED FAST SCAN (TOP 40) ---
    const ruleMatches = await Promise.all(
      activeJobs.map(async job => {
        const ruleData = await matchingService.getRuleScore(candidate, job);
        const behaviorBoost = await matchingService.getBehaviorScore(candidateId, job.id);
        return {
          ...job,
          ruleScore: ruleData.score,
          behaviorBoost,
          matchedSkills: ruleData.matchedSkills,
          missingSkills: ruleData.missingSkills,
          penalties: ruleData.penalties,
          candidateSummary: ruleData.candidateSummary,
          jobSummary: ruleData.jobSummary,
          keywordScore: ruleData.keywordScore,
          preferenceScore: ruleData.preferenceScore,
          locationScore: ruleData.locationScore,
          experienceScore: ruleData.experienceScore,
          titleMatch: ruleData.titleMatch,
          preferenceSignals: ruleData.preferenceSignals
        };
      })
    );

    const step1Top = ruleMatches
      .sort((a, b) => b.ruleScore - a.ruleScore)
      .slice(0, 100);

    // --- STEP 2: EMBEDDING PASS (EXTENDED) ---
    // Process all Step 1 candidates through the semantic reranker
    const embeddingMatches = await Promise.all(
      ruleMatches.map(async job => {
        const eScore = await matchingService.getEmbeddingScore(candidate, job);
        return { ...job, embeddingScore: eScore };
      })
    );

    const step2Top = embeddingMatches
      .sort((a, b) => b.embeddingScore - a.embeddingScore);

    console.log(`✨ AI Pipeline: GPT Analysis for the Elite Tier...`);

    // --- STEP 3: GPT DEEP ANALYSIS (TOP 15 FOR REAL-TIME COST CONTROL) ---
    const finalResults = await Promise.all(
      step2Top.map(async (job, index) => {
        if (index < 15) {
          const gptData = await matchingService.getGptAnalysis(candidate, job);
          return { ...job, gptScore: gptData.fitScore, insights: gptData };
        }
        // Fallback for standard matches (Score 60-70 based on Step 1 & 2 performance)
        const ruleWeight = job.ruleScore / 100;
        return { ...job, gptScore: Math.round(60 + (ruleWeight * 10)), insights: { reasoning: 'Standard Match Profile analyzed.' } };
      })
    );

    // --- FINAL BLENDING & NORMALIZATION ---
    let maxRawScore = 0;
    const scoredResults = finalResults.map(job => {
      // Balanced Scoring Formula:
      // Final = (Rule * 0.35) + (Embedding * 0.30) + (LLM * 0.25) + (Behavior * 0.10)
      const rawScore = (
        (job.ruleScore * 0.35) + 
        (job.embeddingScore * 0.30) + 
        (job.gptScore * 0.25) + 
        (job.behaviorBoost * 10) // Weight behavior appropriately
      );
      if (rawScore > maxRawScore) maxRawScore = rawScore;
      return { ...job, rawScore };
    });

    const normalized = scoredResults.map(job => {
      const normalizedScore = maxRawScore > 0 ? Math.round((job.rawScore / maxRawScore) * 100) : job.rawScore;
      const salaryJson = job.salary || undefined;
      const salaryMin = job.salaryMin ?? salaryJson?.min ?? null;
      const salaryMax = job.salaryMax ?? salaryJson?.max ?? null;
      const salaryCurrency = job.salaryCurrency ?? salaryJson?.currency ?? null;
      const salaryType = job.salaryType ?? salaryJson?.type ?? null;
      const responsibilitiesArray = Array.isArray(job.keyResponsibilities)
        ? job.keyResponsibilities.filter(Boolean)
        : [];
      
      // Confidence Tag logic based on Normalized Score
      let confidenceTag = 'Partial Match';
      if (normalizedScore >= 90) confidenceTag = 'Excellent Match';
      else if (normalizedScore >= 75) confidenceTag = 'Strong Match';
      else if (normalizedScore >= 60) confidenceTag = 'Good Match';

      const thumb = jobListingThumbnail(job);
      const portalBase = formatPortalJob(job, { thumbnail: thumb });
      const showClient = shouldShowClientNamePublicly(job);
      return {
        ...portalBase,
        jobId: job.id,
        jobTitle: portalBase.title || job.title,
        // Never re-attach client logo / company after formatPortalJob redacts them.
        companyLogo: showClient ? thumb || portalBase.companyLogo || '' : null,
        logo: showClient ? thumb || portalBase.companyLogo || '' : null,
        company: showClient ? portalBase.company : null,
        requiredSkills: Array.isArray(job.requirements) ? job.requirements : portalBase.skills,
        experienceRequired: portalBase.experienceLevel ?? null,
        assignedRecruiter: null,
        matchScore: Math.min(100, Math.round(job.rawScore)), // The actual blend
        normalizedScore: normalizedScore, // Relative rank
        confidenceTag,
        matchedSkills: job.matchedSkills,
        missingSkills: job.missingSkills,
        penaltiesApplied: job.penalties > 0,
        reasoning: job.insights?.reasoning || 'Experience and Skills analyzed',
        shortReason: job.shortReason || null,
        whyNotMatched: typeof job.whyNotMatched === 'string' ? job.whyNotMatched : null,
        totalJobsScanned: activeJobs.length,
        ruleScore: job.ruleScore,
        embeddingScore: job.embeddingScore,
        gptScore: job.gptScore,
        keywordScore: job.keywordScore,
        titleMatch: job.titleMatch,
        directSkillMatchCount: job.directSkillMatchCount || 0,
        domainMatch: job.domainMatch,
        candidateSummary: job.candidateSummary,
        jobSummary: job.jobSummary,
        insights: {
          shouldShow: job.insights?.shouldShow ?? true,
          domainAlignment: job.insights?.domainAlignment || null,
          reasoning: job.insights?.reasoning || 'Experience and Skills analyzed',
          strengths: job.insights?.strengths || job.matchedSkills,
          gaps: job.insights?.gaps || job.missingSkills,
          improvementSuggestions: job.insights?.improvementSuggestions || []
        },
        normalizedJobProfile: {
          normalizedTitle: job.jobSummary?.normalizedTitle || job.title,
          roleCategories: job.jobSummary?.roleCategories || [],
          requiredSkills: job.jobSummary?.structuredProfile?.requiredSkills || [],
          preferredSkills: job.jobSummary?.structuredProfile?.preferredSkills || [],
          requiredExperienceLevel: job.jobSummary?.structuredProfile?.requiredExperienceLevel || null,
          workMode: job.jobSummary?.structuredProfile?.workMode || null,
          location: job.jobSummary?.structuredProfile?.location || null,
          educationRequirement: job.jobSummary?.structuredProfile?.educationRequirement || null,
          salary: job.jobSummary?.salary || null,
          domainFamily: job.jobSummary?.domainFamily || null,
        },
        breakdown: {
          ruleScore: Math.round(job.ruleScore),
          embeddingScore: Math.round(job.embeddingScore),
          llmScore: Math.round(job.gptScore),
          keywordScore: Math.round(job.keywordScore || 0),
          preferenceScore: Math.round(job.preferenceScore || 0),
          locationScore: Math.round(job.locationScore || 0),
          experienceScore: Math.round(job.experienceScore || 0),
          behaviorBoost: Math.round(job.behaviorBoost || 0)
        },
        extractedJobSnapshot: job.jobSummary
      };
    });

    console.log(`\n----------------------------------------`);
    console.log(`🎯 PERSONALIZED AI MATCHES IDENTIFIED: ${normalized.length}`);
    console.log(`----------------------------------------`);
    const sortedNormalized = normalized.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      return (b.normalizedScore || 0) - (a.normalizedScore || 0);
    });
    const filteredMatches = sortedNormalized.filter((job) => matchingService.qualifiesForPersonalizedMatch(job));
    const qualifiedIdSet = new Set(filteredMatches.map((job) => String(job.id)));
    // Return every scored job so the candidate UI can show real AI scores + matched/missing skills
    // for newly created jobs too. The qualified subset is exposed via flags for any caller that
    // wants to highlight just the strongest matches.
    const responseMatches = sortedNormalized.map((job) => ({
      ...job,
      isQualifiedMatch: qualifiedIdSet.has(String(job.id)),
    }));
    const totalJobsScanned = activeJobs.length;
    const totalQualifiedMatches = filteredMatches.length;
    console.log(`TOTAL JOBS FOUND IN DATABASE: ${totalJobsScanned}`);
    console.log(`TOTAL MATCH JOBS FOUND FOR CANDIDATE: ${totalQualifiedMatches}`);
    console.log(`TOTAL SCORED JOBS RETURNED: ${responseMatches.length}`);

    responseMatches.slice(0, 20).forEach((job, i) => {
      console.log(
        `${i + 1}. ${job.jobTitle} | company=${job.company} | aiFitScore=${job.matchScore}% | normalized=${job.normalizedScore}% | confidence=${job.confidenceTag} | qualified=${job.isQualifiedMatch} | matchedSkills=${(job.matchedSkills || []).join(', ') || '-'} | missingSkills=${(job.missingSkills || []).join(', ') || '-'}`
      );
    });
    if (responseMatches.length > 0) {
      console.log('Top matched job extracted data:', JSON.stringify(responseMatches[0].extractedJobSnapshot, null, 2));
    } else {
      console.log('No scored jobs returned by the matching pipeline.');
    }
    console.log(`----------------------------------------\n`);
    console.log('='.repeat(90) + '\n');

    let localizedResponseMatches = responseMatches;
    if (locale === 'fr') {
      localizedResponseMatches = await localizePortalJobs(responseMatches, locale);
      localizedResponseMatches = localizedResponseMatches.map((job) => ({
        ...job,
        jobTitle: job.title || job.jobTitle,
      }));
    }

    res.json({
      success: true,
      totalMatches: totalQualifiedMatches,
      totalScored: localizedResponseMatches.length,
      totalJobsScanned,
      candidateProfile: {
        id: candidateSnapshot.id,
        name: candidateSnapshot.name,
        email: candidateSnapshot.email,
        currentTitle: candidateSnapshot.currentTitle,
        normalizedCurrentTitle: candidateSnapshot.normalizedCurrentTitle,
        currentLocation: candidateSnapshot.currentLocation,
        candidateExperience: candidateSnapshot.candidateExperience,
        experienceLevel: candidateSnapshot.experienceLevel,
        preferredRoles: candidateSnapshot.preferredRoles,
        preferredLocations: candidateSnapshot.preferredLocations,
        preferredIndustry: candidateSnapshot.preferredIndustry,
        preferredWorkMode: candidateSnapshot.preferredWorkMode,
        skills: candidateSnapshot.normalizedSkills,
        roleCategories: candidateSnapshot.roleCategories,
        educationLevel: candidateSnapshot.educationLevel,
        domainFamily: candidateSnapshot.domainFamily,
        dataQuality: candidateSnapshot.dataQuality,
        structuredProfile: candidateSnapshot.structuredProfile,
        summaryText: candidateSnapshot.summaryText,
      },
      data: localizedResponseMatches
    });

  } catch (error) {
    console.error('Tiered Matching Engine Failed:', error);
    res.status(500).json({ success: false, message: 'AI Orchestration Failure' });
  }
}

function logMatchingStep(stepNumber, title, details) {
  const label = `[JOB MATCHING][STEP ${stepNumber}] ${title}`;
  console.log(details ? `${label} :: ${details}` : label);
}

async function getPersonalizedJobs(req, res) {
  try {
    const { candidateId } = req.query;
    if (!candidateId) {
      return res.status(400).json({ success: false, message: 'Candidate ID is required' });
    }

    const candidate = await prisma.candidate.findUnique({
      where: { id: candidateId },
      include: {
        resume: true,
        summary: true,
        profile: true,
        skills: { include: { skill: true } },
        workExperiences: true,
        careerPreferences: true,
        educations: true,
        project: true,
        internship: true,
        certifications: true,
        gapExplanation: true,
        visaWorkAuthorization: true,
      },
    });

    if (!candidate) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }
    const cleanedResumeText =
      typeof candidate.resume?.resumeText === 'string'
        ? candidate.resume.resumeText
        : typeof candidate.resume?.cleanedText === 'string'
          ? candidate.resume.cleanedText
          : candidate.resume?.resumeJson
            ? JSON.stringify(candidate.resume.resumeJson)
            : '';

    const skipAi =
      String(req.query.skipAi || '').toLowerCase() === 'true' ||
      req.query.skipAi === '1' ||
      String(req.query.fast || '').toLowerCase() === 'true';

    const pipelineResult = await runJobMatchingPipelinePhase1({
      candidate,
      cleanedResumeText,
      limit: req.query.limit,
      skipAi,
    });

    return res.json({
      success: true,
      totalMatches: pipelineResult.data.length,
      totalJobsScanned: pipelineResult.totalJobsScanned,
      aiApplied: pipelineResult.aiApplied,
      candidateProfile: pipelineResult.candidateProfile,
      data: pipelineResult.data,
    });
  } catch (error) {
    const hint = prismaStaleWorkModeHint(error);
    if (hint) {
      console.error('Deterministic Matching Engine Failed (stale Prisma client suspected):', error?.message || error);
      console.error(hint);
    } else {
      console.error('Deterministic Matching Engine Failed:', error);
    }
    return res.status(500).json({
      success: false,
      message: hint || 'Job matching pipeline failure',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
      hint: hint || undefined,
    });
  }
}

async function deleteJob(req, res) {
  try {
    const { jobId } = req.params;

    if (!jobId) {
      return res.status(400).json({
        success: false,
        message: 'Job ID is required',
      });
    }

    const existingJob = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, title: true },
    });

    if (!existingJob) {
      return res.status(404).json({
        success: false,
        message: 'Job not found',
      });
    }

    const applicationIds = (
      await prisma.application.findMany({
        where: { jobId },
        select: { id: true },
      })
    ).map((application) => application.id);

    await prisma.$transaction(async (tx) => {
      if (applicationIds.length > 0) {
        await tx.applicationTimeline.deleteMany({
          where: { applicationId: { in: applicationIds } },
        });

        await tx.applicationCommunication.deleteMany({
          where: { applicationId: { in: applicationIds } },
        });
      }

      await tx.application.deleteMany({
        where: { jobId },
      });

      await tx.savedJob.deleteMany({
        where: { jobId },
      });

      await tx.aiJobMatch.deleteMany({
        where: { jobId },
      });

      await tx.jobSkill.deleteMany({
        where: { jobId },
      });

      await tx.job.delete({
        where: { id: jobId },
      });
    });

    recordAdminAudit({
      ...auditContextFromReq(req, { source: 'superadminpage' }),
      action: 'job.delete',
      entityType: 'job',
      entityId: jobId,
      status: 'success',
      metadata: {
        title: existingJob.title || null,
        applicationsRemoved: applicationIds.length,
      },
    });

    return res.json({
      success: true,
      message: 'Job deleted successfully',
      data: existingJob,
    });
  } catch (error) {
    console.error('Error deleting job:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete job',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
}

async function bulkDeleteJobs(req, res) {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];

    if (ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'At least one job ID is required',
      });
    }

    const existingJobs = await prisma.job.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true },
    });

    if (existingJobs.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No matching jobs found',
      });
    }

    const jobIds = existingJobs.map((job) => job.id);
    const applicationIds = (
      await prisma.application.findMany({
        where: { jobId: { in: jobIds } },
        select: { id: true },
      })
    ).map((application) => application.id);

    await prisma.$transaction(async (tx) => {
      if (applicationIds.length > 0) {
        await tx.applicationTimeline.deleteMany({
          where: { applicationId: { in: applicationIds } },
        });

        await tx.applicationCommunication.deleteMany({
          where: { applicationId: { in: applicationIds } },
        });
      }

      await tx.application.deleteMany({
        where: { jobId: { in: jobIds } },
      });

      await tx.savedJob.deleteMany({
        where: { jobId: { in: jobIds } },
      });

      await tx.aiJobMatch.deleteMany({
        where: { jobId: { in: jobIds } },
      });

      await tx.jobSkill.deleteMany({
        where: { jobId: { in: jobIds } },
      });

      await tx.job.deleteMany({
        where: { id: { in: jobIds } },
      });
    });

    recordAdminAudit({
      ...auditContextFromReq(req, { source: 'superadminpage' }),
      action: 'job.bulk_delete',
      entityType: 'job',
      entityId: jobIds.join(',').slice(0, 120),
      status: 'success',
      metadata: {
        count: jobIds.length,
        jobs: existingJobs,
      },
    });

    return res.json({
      success: true,
      message: `${jobIds.length} job(s) deleted successfully`,
      data: {
        count: jobIds.length,
        jobs: existingJobs,
      },
    });
  } catch (error) {
    console.error('Error bulk deleting jobs:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete jobs',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
}

/**
 * Clear in-memory jobs list cache (called by Phase 2 after CRM job edits).
 * POST /api/jobs/cache/invalidate
 */
async function invalidateJobsCache(req, res) {
  invalidateJobsListCache();
  res.json({
    success: true,
    message: 'Jobs list cache cleared',
  });
}

const PHASE2_API_BASE = String(process.env.PHASE2_API_URL || 'http://localhost:5001/api/v1').replace(
  /\/$/,
  '',
);

async function fetchPhase2JobAssessments(jobId, tenantDbName) {
  const tenant = String(tenantDbName || process.env.PHASE2_DEFAULT_TENANT_DB_NAME || '').trim();
  if (!tenant) return [];
  const url = `${PHASE2_API_BASE}/pre-screen-assessments/public/jobs/${encodeURIComponent(jobId)}?tenantDbName=${encodeURIComponent(tenant)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'x-tenant-db-name': tenant, 'Content-Type': 'application/json' },
  });
  if (!res.ok) return [];
  const json = await res.json().catch(() => ({}));
  return Array.isArray(json?.data) ? json.data : [];
}

/**
 * GET /api/jobs/:jobId/pre-screen-assessments
 * Returns assessments mirrored on the portal job, with Phase 2 fallback.
 */
async function getJobPreScreenAssessments(req, res) {
  try {
    const { jobId } = req.params;
    if (!jobId) {
      return res.status(400).json({ success: false, message: 'Job ID is required' });
    }

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, tenantDbName: true, preScreenAssessments: true },
    });

    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    let assessments = Array.isArray(job.preScreenAssessments) ? job.preScreenAssessments : [];
    if (!assessments.length) {
      try {
        assessments = await fetchPhase2JobAssessments(jobId, job.tenantDbName);
      } catch (phase2Err) {
        console.warn('[jobs] Phase2 assessment fallback failed:', phase2Err?.message || phase2Err);
      }
    }

    return res.json({
      success: true,
      data: assessments,
      tenantDbName: job.tenantDbName || null,
    });
  } catch (error) {
    console.error('Error fetching job pre-screen assessments:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch assessments' });
  }
}

module.exports = {
  getAdzunaFeed,
  getCareerjetFeed,
  getAdzunaStatus,
  getAllJobs,
  getJobById,
  getJobPreScreenAssessments,
  seedSampleJobs,
  recommendJobs,
  recommendLocations,
  getPersonalizedJobs,
  deleteJob,
  bulkDeleteJobs,
  invalidateJobsCache,
};
