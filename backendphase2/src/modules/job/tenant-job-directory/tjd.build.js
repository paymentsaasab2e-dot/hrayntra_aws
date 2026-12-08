import { prisma } from '../../../config/prisma.js';
import { toTjdUpsert } from './tjd.mapper.js';

const JOB_ASSIGNEE_SELECT = {
  id: true,
  name: true,
  firstName: true,
  lastName: true,
  email: true,
  avatar: true,
};

/**
 * Load one job + list counts and return a TJD upsert document.
 * Used by write-through and backfill. Fail soft callers wrap this.
 */
export async function buildTjdDocForJobId(jobId, tenantDbName) {
  const id = String(jobId || '').trim();
  const tenant = String(tenantDbName || '').trim();
  if (!id || !tenant) return null;

  const job = await prisma.job.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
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
      workMode: true,
      priority: true,
      nationality: true,
      country: true,
      state: true,
      city: true,
      forecastRevenue: true,
      salary: true,
      supportingRecruiters: true,
      createdAt: true,
      updatedAt: true,
      isDeleted: true,
      client: {
        select: {
          id: true,
          companyName: true,
          logo: true,
          emails: true,
          teamMemberEmail: true,
        },
      },
      assignedTo: { select: JOB_ASSIGNEE_SELECT },
      manager: { select: { id: true, name: true, email: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      pipelineStages: {
        select: { id: true, name: true, order: true, color: true, systemRole: true },
        orderBy: { order: 'asc' },
      },
    },
  });
  if (!job) return null;

  const stageIds = (job.pipelineStages || []).map((s) => s.id).filter(Boolean);
  const [interviewGroups, placementGroups, matchGroups, entryGroups, applications, matches] =
    await Promise.all([
      prisma.interview.groupBy({
        by: ['jobId'],
        where: { jobId: id },
        _count: { _all: true },
      }),
      prisma.placement.groupBy({
        by: ['jobId'],
        where: { jobId: id },
        _count: { _all: true },
      }),
      prisma.match.groupBy({
        by: ['jobId'],
        where: { jobId: id },
        _count: { _all: true },
      }),
      stageIds.length
        ? prisma.pipelineEntry.groupBy({
            by: ['stageId'],
            where: { stageId: { in: stageIds } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      prisma.application.findMany({
        where: { jobId: id },
        select: { candidateId: true },
      }),
      prisma.match.findMany({
        where: { jobId: id },
        select: { candidateId: true, createdById: true, evaluation: true },
      }),
    ]);

  const entryByStage = new Map(
    (entryGroups || []).map((row) => [row.stageId, Number(row?._count?._all || 0)]),
  );
  job.pipelineStages = (job.pipelineStages || []).map((stage) => {
    const entries = Number(entryByStage.get(stage.id) || 0);
    return { ...stage, entriesCount: entries, _count: { entries } };
  });

  const appliedPairs = new Set();
  for (const app of applications || []) {
    const c = String(app.candidateId || '').trim();
    if (c) appliedPairs.add(c);
  }
  for (const match of matches || []) {
    const evaluation = match?.evaluation;
    const origin =
      evaluation && typeof evaluation === 'object' && evaluation.origin != null
        ? String(evaluation.origin)
        : '';
    const jobLinked =
      origin === 'applied' || (!['ai', 'tenant', 'phase1'].includes(origin) && Boolean(match?.createdById));
    if (!jobLinked) continue;
    const c = String(match.candidateId || '').trim();
    if (c) appliedPairs.add(c);
  }

  const appliedCount = appliedPairs.size;
  job.appliedCount = appliedCount;
  job._count = {
    matches: Number(matchGroups?.[0]?._count?._all || 0),
    interviews: Number(interviewGroups?.[0]?._count?._all || 0),
    placements: Number(placementGroups?.[0]?._count?._all || 0),
    applications: appliedCount,
  };

  return toTjdUpsert(job, { tenantDbName: tenant });
}
