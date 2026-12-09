import { performance } from 'perf_hooks';
const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');

function stats(a) {
  const s = [...a].sort((x, y) => x - y);
  const p = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return { med: Math.round(p(0.5)), p95: Math.round(p(0.95)), max: Math.round(s[s.length - 1]) };
}
const mk = (u, q = {}) => ({
  user: { id: u.id, permissions: ['all'], isSuperAdmin: true, systemRole: { roleName: 'Super Admin' } },
  userWithPermissions: { permissions: ['all'], isSuperAdmin: true },
  query: { page: '1', limit: '50', ...q },
  headers: {},
});

async function warm(label, fn, rounds = 5, { discardFirst = true } = {}) {
  if (discardFirst) {
    try {
      await fn();
    } catch {
      /* still measure */
    }
  }
  const times = [];
  for (let i = 0; i < rounds; i += 1) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  return { label, warm: stats(times) };
}

const tenant = process.argv[2] || 'inf01';
console.log(
  JSON.stringify({
    tenant,
    BILLING: env.BILLING_SLIM_ENABLED,
    CONTACTS: env.CONTACTS_SLIM_ENABLED,
    JOB_LEAN: env.JOB_DRAWER_LEAN_ENABLED,
    CAND_LEAN: env.CANDIDATE_DRAWER_LEAN_ENABLED,
    REPORTS: env.REPORTS_SLIM_ENABLED,
    TCD: env.TCD_ENABLED,
    TJD: env.TJD_ENABLED,
    DASH: env.DASHBOARD_CACHE_ENABLED,
    DRAWER: env.JOB_DRAWER_CANDIDATES_FAST_ENABLED,
    GCI: env.HQ_GCI_ENABLED,
  }),
);

await runWithTenantContext(tenant, async () => {
  const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
  const { billingService } = await import('../src/modules/billing/billing.service.js');
  const { contactService } = await import('../src/modules/contact/contact.service.js');
  const { jobService } = await import('../src/modules/job/job.service.js');
  const { candidateService } = await import('../src/modules/candidate/candidate.service.js');
  const { reportService } = await import('../src/modules/report/report.service.js');

  const job = await prisma.job.findFirst({
    where: { isDeleted: { not: true } },
    select: { id: true },
    orderBy: { updatedAt: 'desc' },
  });
  const cand = await prisma.candidate.findFirst({
    where: { isDeleted: { not: true } },
    select: { id: true },
  });

  const results = [];
  // Unique filters so each sample misses the short TTL cache (measures rebuild cost).
  results.push(
    await warm(
      'billing_summary_rebuild',
      () => billingService.getSummary({ search: `probe-${Date.now()}-${Math.random()}` }, u),
      4,
      { discardFirst: false },
    ),
  );
  // Same key → cache hits
  const billKey = { dateRange: 'last_30_days', search: '' };
  await billingService.getSummary(billKey, u);
  results.push(await warm('billing_summary_cached', () => billingService.getSummary(billKey, u), 4, { discardFirst: false }));

  results.push(await warm('contacts_list', () => contactService.getAll({ page: 1, limit: 50 })));
  if (job?.id) {
    results.push(await warm('job_getById', () => jobService.getById(job.id, mk(u))));
  }
  if (cand?.id) {
    results.push(await warm('candidate_getById', () => candidateService.getById(cand.id, mk(u))));
  }
  results.push(
    await warm(
      'reports_summary_rebuild',
      () => reportService.getSummary({ recruiterId: String(Date.now() + Math.random()) }, u),
      3,
      { discardFirst: false },
    ),
  );
  const repKey = { dateRange: 'last_30_days' };
  await reportService.getSummary(repKey, u);
  results.push(await warm('reports_summary_cached', () => reportService.getSummary(repKey, u), 4, { discardFirst: false }));

  for (const r of results) console.log(JSON.stringify(r));
  console.log('HEU16_PROVE_DONE');
});
process.exit(0);
