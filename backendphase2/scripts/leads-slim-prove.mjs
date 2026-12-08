import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');
const { leadService } = await import('../src/modules/lead/lead.service.js');

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const p = (q) => s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  return {
    n: s.length,
    min: Math.round(s[0]),
    med: Math.round(p(0.5)),
    p95: Math.round(p(0.95)),
    max: Math.round(s[s.length - 1]),
  };
}

const mkReq = (userId, query = {}) => ({
  user: {
    id: userId,
    permissions: ['all', 'leads_read', 'view_leads', 'view_all_leads'],
    isSuperAdmin: true,
    systemRole: { roleName: 'Super Admin' },
  },
  userWithPermissions: {
    permissions: ['all', 'leads_read', 'view_leads', 'view_all_leads'],
    isSuperAdmin: true,
  },
  query: { page: '1', limit: '25', ...query },
  headers: {},
});

console.log(
  JSON.stringify({
    LEADS_SLIM_ENABLED: env.LEADS_SLIM_ENABLED,
    CLIENTS_SLIM: env.CLIENTS_SLIM_ENABLED,
    DASH: env.DASHBOARD_CACHE_ENABLED,
    TJD: env.TJD_ENABLED,
    TCD: env.TCD_ENABLED,
    GCI: env.HQ_GCI_ENABLED,
  }),
);

const results = {};
let fail = false;

for (const ten of ['tes01', 'inf01']) {
  await runWithTenantContext(ten, async () => {
    const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
    const nLeads = await prisma.lead.count({ where: { isDeleted: { not: true } } });
    if (nLeads === 0 && ten === 'tes01') {
      // seed one lead so create-refresh / spot still meaningful
      await prisma.lead.create({
        data: {
          companyName: `SEED_LEAD_${Date.now()}`,
          status: 'New',
          priority: 'Medium',
          type: 'Company',
          assignedToId: u.id,
          createdBy: u.id,
          isDeleted: false,
        },
      });
    }

    const req = mkReq(u.id);
    await leadService.getAll(req);
    const warm = [];
    let last = null;
    for (let i = 0; i < 12; i += 1) {
      const t0 = performance.now();
      last = await leadService.getAll(req);
      warm.push(performance.now() - t0);
    }
    const warmStats = stats(warm);

    // Also warm default limit=100 (API default) — must stay under 200 after slim
    const req100 = mkReq(u.id, { limit: '100' });
    await leadService.getAll(req100);
    const warm100 = [];
    for (let i = 0; i < 8; i += 1) {
      const t0 = performance.now();
      await leadService.getAll(req100);
      warm100.push(performance.now() - t0);
    }
    const warm100Stats = stats(warm100);

    const rows = (last?.data || []).slice(0, 10);
    let match = 0;
    const mismatches = [];
    for (const row of rows) {
      const fresh = await prisma.lead.findUnique({
        where: { id: row.id },
        select: {
          id: true,
          companyName: true,
          status: true,
          priority: true,
          assignedToId: true,
        },
      });
      const ok =
        fresh &&
        String(fresh.companyName) === String(row.companyName) &&
        String(fresh.status) === String(row.status) &&
        String(fresh.priority || '') === String(row.priority || '') &&
        String(fresh.assignedToId || '') === String(row.assignedToId || '');
      if (ok) match += 1;
      else mismatches.push({ id: row.id, rowStatus: row.status, freshStatus: fresh?.status });
    }

    const tCreate = performance.now();
    const created = await prisma.lead.create({
      data: {
        companyName: `SLIM_LEAD_${Date.now()}`,
        status: 'New',
        priority: 'Medium',
        type: 'Company',
        assignedToId: u.id,
        createdBy: u.id,
        isDeleted: false,
      },
      select: { id: true, companyName: true },
    });
    let seen = false;
    let createRefreshMs = 0;
    for (let i = 0; i < 30; i += 1) {
      const page = await leadService.getAll(mkReq(u.id, { search: created.companyName }));
      if ((page?.data || []).some((r) => r.id === created.id)) {
        seen = true;
        createRefreshMs = Math.round(performance.now() - tCreate);
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    await prisma.lead.update({
      where: { id: created.id },
      data: { isDeleted: true, deletedAt: new Date() },
    });

    results[ten] = {
      warm25: warmStats,
      warm100: warm100Stats,
      total: last?.pagination?.total,
      n: (last?.data || []).length,
      spot: { checked: rows.length, match, mismatchN: mismatches.length, mismatches: mismatches.slice(0, 3) },
      createRefreshMs,
      createSeen: seen,
    };
    console.log(JSON.stringify({ tenant: ten, ...results[ten] }));

    if (
      warmStats.p95 >= 200 ||
      warm100Stats.p95 >= 200 ||
      mismatches.length ||
      !seen ||
      createRefreshMs > 5000
    ) {
      fail = true;
    }
  });
}

const client = new MongoClient(process.env.HEADQUARTERS_DATABASE_URL);
await client.connect();
const hq = client.db('headquarters');
const meta = {
  tcd: await hq.collection('tenant_candidate_directory').countDocuments(),
  gci: await hq.collection('global_candidate_index').countDocuments(),
  tjd: await hq.collection('tenant_job_directory').countDocuments(),
  dash: await hq.collection('dashboard_tile_cache').countDocuments().catch(() => -1),
};
await client.close();
console.log(JSON.stringify({ hq: meta }));

const pass =
  !fail &&
  env.LEADS_SLIM_ENABLED === true &&
  results.inf01?.warm25?.p95 < 200 &&
  results.inf01?.warm100?.p95 < 200;

console.log(JSON.stringify({ VERDICT: pass ? 'PASS' : 'FAIL', results }));
process.exit(pass ? 0 : 2);
