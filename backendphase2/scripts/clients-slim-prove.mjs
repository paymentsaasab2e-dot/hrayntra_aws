import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { env } = await import('../src/config/env.js');
const { clientService } = await import('../src/modules/client/client.service.js');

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
    permissions: ['all', 'clients_read', 'view_clients', 'view_all_clients'],
    isSuperAdmin: true,
    systemRole: { roleName: 'Super Admin' },
  },
  userWithPermissions: {
    permissions: ['all', 'clients_read', 'view_clients', 'view_all_clients'],
    isSuperAdmin: true,
  },
  query: { page: '1', limit: '25', ...query },
  headers: {},
});

console.log(
  JSON.stringify({
    CLIENTS_SLIM_ENABLED: env.CLIENTS_SLIM_ENABLED,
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

    // Prefer recruitment list when it has rows (heavy path); else status=all / includeSystem
    const probeRec = await clientService.getAll(mkReq(u.id, { recruitmentEnabled: 'true', status: 'all' }));
    const useRec = Number(probeRec?.pagination?.total || 0) > 0;
    const listQuery = useRec
      ? { recruitmentEnabled: 'true', status: 'all' }
      : { status: 'all', includeSystem: 'true' };
    const req = mkReq(u.id, listQuery);

    const warm = [];
    let last = null;
    for (let i = 0; i < 12; i += 1) {
      const t0 = performance.now();
      last = await clientService.getAll(req);
      warm.push(performance.now() - t0);
    }
    const warmStats = stats(warm);

    // Spot 10: _count + status + companyName stable vs re-fetch by id
    const rows = (last?.data || []).slice(0, 10);
    let match = 0;
    const mismatches = [];
    for (const row of rows) {
      const fresh = await prisma.client.findUnique({
        where: { id: row.id },
        select: {
          id: true,
          companyName: true,
          status: true,
          _count: { select: { jobs: true, contacts: true, placements: true } },
        },
      });
      const ok =
        fresh &&
        String(fresh.companyName) === String(row.companyName) &&
        String(fresh.status) === String(row.status) &&
        Number(fresh._count?.jobs || 0) === Number(row._count?.jobs || 0) &&
        Number(fresh._count?.contacts || 0) === Number(row._count?.contacts || 0) &&
        Number(fresh._count?.placements || 0) === Number(row._count?.placements || 0);
      if (ok) match += 1;
      else mismatches.push({ id: row.id, row: row._count, fresh: fresh?._count });
    }

    // create-refresh
    const tCreate = performance.now();
    const created = await prisma.client.create({
      data: {
        companyName: `SLIM_CLIENT_${Date.now()}`,
        status: 'PROSPECT',
        assignedToId: u.id,
        createdById: u.id,
        isDeleted: false,
        recruitmentEnabled: true,
        recruitmentEnabledAt: new Date(),
        createdInRecruitment: true,
      },
      select: { id: true, companyName: true },
    });
    let seen = false;
    let createRefreshMs = 0;
    for (let i = 0; i < 30; i += 1) {
      const page = await clientService.getAll(
        mkReq(u.id, {
          recruitmentEnabled: 'true',
          status: 'all',
          search: created.companyName,
        }),
      );
      if ((page?.data || []).some((r) => r.id === created.id)) {
        seen = true;
        createRefreshMs = Math.round(performance.now() - tCreate);
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    await prisma.client.update({
      where: { id: created.id },
      data: { isDeleted: true, deletedAt: new Date() },
    });

    results[ten] = {
      listQuery,
      warm: warmStats,
      total: last?.pagination?.total,
      n: (last?.data || []).length,
      spot: { checked: rows.length, match, mismatchN: mismatches.length, mismatches: mismatches.slice(0, 3) },
      createRefreshMs,
      createSeen: seen,
    };
    console.log(JSON.stringify({ tenant: ten, ...results[ten] }));

    if (
      warmStats.p95 >= 200 ||
      mismatches.length ||
      rows.length < Math.min(10, Number(last?.pagination?.total || 0)) ||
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
  env.CLIENTS_SLIM_ENABLED === true &&
  results.inf01?.warm?.p95 < 200 &&
  results.tes01?.warm?.p95 < 200;

console.log(JSON.stringify({ VERDICT: pass ? 'PASS' : 'FAIL', results }));
process.exit(pass ? 0 : 2);
