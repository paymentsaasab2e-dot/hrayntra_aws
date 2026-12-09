import { performance } from 'perf_hooks';
import { runWithTenantContext, prisma } from '../src/config/prisma.js';
import { env } from '../src/config/env.js';
import { pruneOrphanedCandidateLinks } from '../src/utils/pruneOrphanedCandidateLinks.js';
import { matchService } from '../src/modules/match/match.service.js';

const jobId = process.argv[2] || '6ab5297a3054c85a97f8fd7e';

await runWithTenantContext('inf01', async () => {
  const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
  const mk = (q) => ({
    user: { id: u.id, permissions: ['all'], isSuperAdmin: true, systemRole: { roleName: 'Super Admin' } },
    userWithPermissions: { permissions: ['all'], isSuperAdmin: true },
    query: { page: '1', limit: '500', jobId, ...q },
    headers: {},
  });

  console.log(JSON.stringify({
  PIPELINE_SLIM: env.PIPELINE_SLIM_ENABLED,
  DRAWER_FAST: env.JOB_DRAWER_CANDIDATES_FAST_ENABLED,
  jobId,
}));

  // Warm prisma
  await prisma.match.count({ where: { jobId: String(jobId) } });

  const mark = async (label, fn) => {
    const t0 = performance.now();
    const out = await fn();
    return { label, ms: Math.round(performance.now() - t0), out };
  };

  const results = [];
  for (let i = 0; i < 4; i += 1) {
    results.push(await mark('prune', () => pruneOrphanedCandidateLinks(prisma, { jobId: String(jobId) })));
    results.push(
      await mark('findMany+count', async () => {
        const where = { jobId: String(jobId) };
        const [rows, total] = await Promise.all([
          prisma.match.findMany({
            where,
            take: 500,
            include: {
              candidate: { select: { id: true, firstName: true, lastName: true, email: true } },
              job: { select: { id: true, title: true } },
              createdBy: { select: { id: true, name: true } },
            },
            orderBy: { score: 'desc' },
          }),
          prisma.match.count({ where }),
        ]);
        return { n: rows.length, total };
      }),
    );
    results.push(
      await mark('pipelineEntries', async () => {
        const rows = await prisma.pipelineEntry.findMany({
          where: { jobId: String(jobId) },
          include: { stage: { select: { name: true } } },
          orderBy: [{ movedAt: 'desc' }],
        });
        return { n: rows.length };
      }),
    );
    results.push(await mark('getAll_applied', () => matchService.getAll(mk({ source: 'applied' }))));
    results.push(await mark('getAll_ai', () => matchService.getAll(mk({ source: 'ai' }))));
  }

  const by = {};
  for (const r of results) {
    by[r.label] = by[r.label] || [];
    by[r.label].push(r.ms);
  }
  const summary = {};
  for (const [k, arr] of Object.entries(by)) {
    const s = [...arr].sort((a, b) => a - b);
    summary[k] = { med: s[Math.floor(s.length / 2)], max: s[s.length - 1], samples: s };
  }
  console.log(JSON.stringify({ summary }));
});
process.exit(0);
