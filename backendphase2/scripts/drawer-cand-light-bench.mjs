import { performance } from 'perf_hooks';
const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');
const { matchService } = await import('../src/modules/match/match.service.js');
const { pipelineService } = await import('../src/modules/pipeline/pipeline.service.js');

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const p = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return { n: s.length, min: Math.round(s[0]), med: Math.round(p(0.5)), p95: Math.round(p(0.95)), max: Math.round(s[s.length - 1]) };
}

const jobId = process.argv[2] || '6ab5297a3054c85a97f8fd7e';
console.log(JSON.stringify({
  DRAWER_FAST: env.JOB_DRAWER_CANDIDATES_FAST_ENABLED,
  PIPELINE_SLIM: env.PIPELINE_SLIM_ENABLED,
  jobId,
}));

await runWithTenantContext('inf01', async () => {
  const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
  const mk = (q) => ({
    user: { id: u.id, permissions: ['all'], isSuperAdmin: true, systemRole: { roleName: 'Super Admin' } },
    userWithPermissions: { permissions: ['all'], isSuperAdmin: true },
    query: { page: '1', limit: '500', jobId, ...q },
    headers: {},
  });

  const times = [];
  let last = null;
  // warm
  await prisma.job.findFirst({
    where: { id: String(jobId) },
    select: { id: true, title: true, status: true, client: { select: { companyName: true } } },
  });
  for (let i = 0; i < 8; i += 1) {
    const t0 = performance.now();
    const tJob = performance.now();
    await prisma.job.findFirst({
      where: { id: String(jobId) },
      select: { id: true, title: true, status: true, client: { select: { companyName: true } } },
    });
    const jobMs = performance.now() - tJob;
    const tPipe = performance.now();
    const stages = await pipelineService.getStagesByJob(jobId);
    const pipeMs = performance.now() - tPipe;
    const tApplied = performance.now();
    const applied = await matchService.getAll(mk({ source: 'applied' }));
    const appliedMs = performance.now() - tApplied;
    last = {
      jobMs: Math.round(jobMs),
      pipeMs: Math.round(pipeMs),
      appliedMs: Math.round(appliedMs),
      sumMs: Math.round(jobMs + pipeMs + appliedMs),
      stages: stages?.length,
      appliedN: (applied?.data || applied || []).length,
    };
    times.push(performance.now() - t0);
  }
  // drop first
  const warm = times.slice(1);
  console.log(JSON.stringify({ lightDrawer: last, warm: stats(warm) }));
});
process.exit(0);
