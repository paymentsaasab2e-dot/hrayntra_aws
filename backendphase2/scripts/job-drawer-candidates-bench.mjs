import { performance } from 'perf_hooks';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');
const { matchService } = await import('../src/modules/match/match.service.js');
const { pipelineService } = await import('../src/modules/pipeline/pipeline.service.js');
const { jobService } = await import('../src/modules/job/job.service.js');

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const p = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return { n: s.length, min: Math.round(s[0]), med: Math.round(p(0.5)), p95: Math.round(p(0.95)), max: Math.round(s[s.length - 1]) };
}

const mkReq = (userId, query = {}) => ({
  user: {
    id: userId,
    permissions: ['all', 'matches_read', 'pipeline_read', 'jobs_read'],
    isSuperAdmin: true,
    systemRole: { roleName: 'Super Admin' },
  },
  userWithPermissions: { permissions: ['all'], isSuperAdmin: true },
  query: { page: '1', limit: '500', ...query },
  headers: {},
});

console.log(JSON.stringify({
  PIPELINE_SLIM: env.PIPELINE_SLIM_ENABLED,
  DRAWER_FAST: env.JOB_DRAWER_CANDIDATES_FAST_ENABLED,
  TJD: env.TJD_ENABLED,
  TCD: env.TCD_ENABLED,
  DASH: env.DASHBOARD_CACHE_ENABLED,
  GCI: env.HQ_GCI_ENABLED,
}));

for (const ten of ['inf01', 'tes01']) {
  await runWithTenantContext(ten, async () => {
    const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
    const top = await prisma.pipelineEntry
      .groupBy({ by: ['jobId'], _count: { _all: true }, orderBy: { _count: { jobId: 'desc' } }, take: 1 })
      .catch(() => []);
    const jobId = top[0]?.jobId || (await prisma.job.findFirst({ select: { id: true } }))?.id;
    if (!jobId) {
      console.log(JSON.stringify({ tenant: ten, skip: true }));
      return;
    }
    const matchN = await prisma.match.count({ where: { jobId: String(jobId) } });
    const entryN = await prisma.pipelineEntry.count({ where: { jobId: String(jobId) } });

    async function warm(label, fn) {
      await fn();
      const times = [];
      let last = null;
      for (let i = 0; i < 6; i += 1) {
        const t0 = performance.now();
        last = await fn();
        times.push(performance.now() - t0);
      }
      return { label, warm: stats(times), meta: last };
    }

    // Simulate drawer Candidates first paint: job + pipeline stages + applied matches
    // (FE no longer waits on source=ai for this tab).
    const drawer = await warm('drawer_bundle', async () => {
      const tJob = performance.now();
      let jobMs = 0;
      try {
        // Prefer service getById if present
        if (jobService.getById) await jobService.getById(jobId, mkReq(u.id));
        else await prisma.job.findUnique({ where: { id: jobId } });
      } catch {
        await prisma.job.findUnique({ where: { id: jobId } });
      }
      jobMs = performance.now() - tJob;

      const tPipe = performance.now();
      const stages = await pipelineService.getStagesByJob(jobId);
      const pipeMs = performance.now() - tPipe;

      const tApplied = performance.now();
      const applied = await matchService.getAll(mkReq(u.id, { jobId, source: 'applied', limit: '500' }));
      const appliedMs = performance.now() - tApplied;

      const appliedN = (applied?.data || applied || []).length;
      return {
        jobMs: Math.round(jobMs),
        pipeMs: Math.round(pipeMs),
        appliedMs: Math.round(appliedMs),
        sumMs: Math.round(jobMs + pipeMs + appliedMs),
        stages: stages?.length,
        appliedN,
      };
    });

    console.log(JSON.stringify({
      tenant: ten,
      jobId,
      matchN,
      entryN,
      drawerWarmP95: drawer.warm.p95,
      drawer: drawer.meta,
      warm: drawer.warm,
    }));
  });
}
console.log('BENCH_DONE');
