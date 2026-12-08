import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma, getActiveTenantDbName } = await import(
  '../src/config/prisma.js'
);
const { env } = await import('../src/config/env.js');
const { getCrmOverview } = await import('../src/modules/dashboard/crmOverview.service.js');
const { getRecruitmentOverview } = await import(
  '../src/modules/dashboard/recruitmentOverview.service.js'
);
const {
  getOrLoadDashboardTile,
  invalidateTenantTiles,
  DASHBOARD_TILE_COLLECTION,
} = await import('../src/modules/dashboard/tile-cache/dashboardTileCache.js');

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

const mkReq = (userId) => ({
  user: { id: userId, permissions: ['view_dashboard', 'reports_read', 'all'], isSuperAdmin: true },
  userWithPermissions: {
    permissions: ['view_dashboard', 'reports_read', 'all', 'dash_crm_insights', 'dash_rec_insights'],
    isSuperAdmin: true,
  },
  query: { dateRange: 'last_30_days', section: 'insights' },
  headers: {},
});

function kpiSnapshot(overview, kind) {
  if (kind === 'crm') {
    return {
      totalLeads: overview?.kpis?.totalLeads ?? overview?.kpis?.openLeads ?? null,
      totalClients: overview?.kpis?.totalClients ?? overview?.kpis?.activeClients ?? null,
      pipeline0: overview?.pipeline?.[0]?.count ?? null,
      pipelineLen: Array.isArray(overview?.pipeline) ? overview.pipeline.length : 0,
    };
  }
  return {
    openJobs: overview?.kpis?.openJobs ?? overview?.kpis?.totalJobs ?? null,
    candidates: overview?.kpis?.totalCandidates ?? overview?.kpis?.candidates ?? null,
    interviews: overview?.kpis?.interviewsToday ?? overview?.kpis?.upcomingInterviews ?? null,
    pipelineLen: Array.isArray(overview?.pipeline) ? overview.pipeline.length : 0,
  };
}

console.log(
  JSON.stringify({
    DASHBOARD_CACHE_ENABLED: env.DASHBOARD_CACHE_ENABLED,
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
    const req = mkReq(u.id);
    await invalidateTenantTiles(ten);

    // Legacy rebuild baselines for tile match
    const legacyCrm = await getCrmOverview(req);
    const legacyRec = await getRecruitmentOverview(req);
    const legacyCrmSnap = kpiSnapshot(legacyCrm, 'crm');
    const legacyRecSnap = kpiSnapshot(legacyRec, 'rec');

    // Cold cache load
    await invalidateTenantTiles(ten);
    const tCold = performance.now();
    const coldCrm = await getOrLoadDashboardTile('crm', req, () => getCrmOverview(req));
    const coldRec = await getOrLoadDashboardTile('rec', req, () => getRecruitmentOverview(req));
    const coldMs = Math.round(performance.now() - tCold);

    // Warm timings
    const warm = [];
    for (let i = 0; i < 12; i += 1) {
      const t0 = performance.now();
      await getOrLoadDashboardTile('crm', req, () => getCrmOverview(req));
      await getOrLoadDashboardTile('rec', req, () => getRecruitmentOverview(req));
      warm.push(performance.now() - t0);
    }
    const warmStats = stats(warm);

    const cachedCrm = await getOrLoadDashboardTile('crm', req, () => getCrmOverview(req));
    const cachedRec = await getOrLoadDashboardTile('rec', req, () => getRecruitmentOverview(req));
    const crmSnap = kpiSnapshot(cachedCrm, 'crm');
    const recSnap = kpiSnapshot(cachedRec, 'rec');
    const crmMatch = JSON.stringify(crmSnap) === JSON.stringify(legacyCrmSnap);
    const recMatch = JSON.stringify(recSnap) === JSON.stringify(legacyRecSnap);

    results[ten] = {
      coldMs,
      warm: warmStats,
      coldCrmHit: coldCrm?._dashCache?.hit === false,
      warmHit: cachedCrm?._dashCache?.hit === true,
      crmMatch,
      recMatch,
      legacyCrmSnap,
      crmSnap,
      legacyRecSnap,
      recSnap,
      tenant: getActiveTenantDbName(),
    };
    console.log(JSON.stringify({ tenant: ten, ...results[ten] }));

    if (warmStats.p95 >= 200 || !crmMatch || !recMatch || !cachedCrm?._dashCache?.hit) {
      fail = true;
    }
  });
}

// HQ collection presence + TCD/GCI untouched
const client = new MongoClient(process.env.HEADQUARTERS_DATABASE_URL);
await client.connect();
const hq = client.db('headquarters');
const meta = {
  dashTiles: await hq.collection(DASHBOARD_TILE_COLLECTION).countDocuments().catch(() => -1),
  tcd: await hq.collection('tenant_candidate_directory').countDocuments(),
  gci: await hq.collection('global_candidate_index').countDocuments(),
  tjd: await hq.collection('tenant_job_directory').countDocuments(),
  indexes: await hq.collection(DASHBOARD_TILE_COLLECTION).indexes().catch(() => []),
};
await client.close();
console.log(JSON.stringify({ hq: meta }));

const pass =
  !fail &&
  env.DASHBOARD_CACHE_ENABLED === true &&
  results.inf01?.warm?.p95 < 200 &&
  results.tes01?.warm?.p95 < 200;

console.log(JSON.stringify({ VERDICT: pass ? 'PASS' : 'FAIL', results }));
process.exit(pass ? 0 : 2);
