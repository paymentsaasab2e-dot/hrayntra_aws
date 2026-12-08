import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { getCrmOverview } = await import('../src/modules/dashboard/crmOverview.service.js');
const { getRecruitmentOverview } = await import(
  '../src/modules/dashboard/recruitmentOverview.service.js'
);
const { getMyWorkStats } = await import('../src/modules/dashboard/dashboardAccess.service.js');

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
  user: { id: userId, permissions: ['view_dashboard', 'reports_read', 'all'], isSuperAdmin: true },
  userWithPermissions: {
    permissions: [
      'view_dashboard',
      'reports_read',
      'all',
      'dash_crm_insights',
      'dash_rec_insights',
    ],
    isSuperAdmin: true,
  },
  query: { dateRange: 'last_30_days', section: 'insights', ...query },
  headers: {},
});

const out = {};
for (const ten of ['tes01', 'inf01']) {
  await runWithTenantContext(ten, async () => {
    const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
    const req = mkReq(u.id);
    await getCrmOverview(req);
    await getRecruitmentOverview(req);
    await getMyWorkStats(u.id);

    const crm = [];
    const rec = [];
    const both = [];
    for (let i = 0; i < 8; i += 1) {
      let t0 = performance.now();
      await getCrmOverview(req);
      crm.push(performance.now() - t0);
      t0 = performance.now();
      await getRecruitmentOverview(req);
      rec.push(performance.now() - t0);
      t0 = performance.now();
      await Promise.all([getCrmOverview(req), getRecruitmentOverview(req), getMyWorkStats(u.id)]);
      both.push(performance.now() - t0);
    }

    const [jobs, cands, leads, clients, interviews, placements, activities] = await Promise.all([
      prisma.job.count({ where: { isDeleted: { not: true } } }),
      prisma.candidate.count({ where: { isDeleted: { not: true } } }),
      prisma.lead.count().catch(() => -1),
      prisma.client.count({ where: { isDeleted: { not: true } } }).catch(() => -1),
      prisma.interview.count().catch(() => -1),
      prisma.placement.count({ where: { deletedAt: null } }).catch(() => -1),
      prisma.activity.count().catch(() => -1),
    ]);

    out[ten] = {
      sizes: { jobs, cands, leads, clients, interviews, placements, activities },
      crm: stats(crm),
      rec: stats(rec),
      both: stats(both),
    };
    console.log(JSON.stringify({ tenant: ten, ...out[ten] }));
  });
}

const url = process.env.DATABASE_URL;
const client = new MongoClient(url);
await client.connect();
const db = client.db('inf01');
const explains = {};

async function explainFind(label, coll, filter) {
  try {
    const ex = await db.collection(coll).find(filter).limit(1).explain('executionStats');
    explains[label] = {
      nReturned: ex.executionStats?.nReturned,
      totalDocsExamined: ex.executionStats?.totalDocsExamined,
      totalKeysExamined: ex.executionStats?.totalKeysExamined,
      execMs: ex.executionStats?.executionTimeMillis,
      stage: ex.queryPlanner?.winningPlan?.stage || ex.queryPlanner?.winningPlan?.inputStage?.stage,
      indexName:
        ex.queryPlanner?.winningPlan?.inputStage?.indexName ||
        ex.queryPlanner?.winningPlan?.indexName ||
        null,
    };
  } catch (e) {
    explains[label] = { error: String(e.message || e) };
  }
}

await explainFind('jobs_open', 'jobs', { isDeleted: { $ne: true }, status: 'OPEN' });
await explainFind('candidates_base', 'candidates', { isDeleted: { $ne: true } });
await explainFind('leads_all', 'leads', {});
await explainFind('clients_base', 'clients', { isDeleted: { $ne: true } });
await explainFind('interviews_all', 'interviews', {});
await explainFind('pipeline_entries_all', 'pipeline_entries', {});

try {
  const plan = await db
    .collection('jobs')
    .aggregate([{ $match: { isDeleted: { $ne: true } } }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    .explain('executionStats');
  const cursorStats = plan.stages?.[0]?.$cursor?.executionStats || plan.executionStats;
  explains.jobs_groupby_status = {
    execMs: cursorStats?.executionTimeMillis,
    totalDocsExamined: cursorStats?.totalDocsExamined,
    stage: plan.stages?.[0] ? Object.keys(plan.stages[0])[0] : plan.queryPlanner?.winningPlan?.stage,
  };
} catch (e) {
  explains.jobs_groupby_status = { error: String(e.message || e) };
}

try {
  const plan = await db
    .collection('candidates')
    .aggregate([{ $match: { isDeleted: { $ne: true } } }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    .explain('executionStats');
  const cursorStats = plan.stages?.[0]?.$cursor?.executionStats || plan.executionStats;
  explains.candidates_groupby_status = {
    execMs: cursorStats?.executionTimeMillis,
    totalDocsExamined: cursorStats?.totalDocsExamined,
    stage: plan.stages?.[0] ? Object.keys(plan.stages[0])[0] : plan.queryPlanner?.winningPlan?.stage,
  };
} catch (e) {
  explains.candidates_groupby_status = { error: String(e.message || e) };
}

try {
  const plan = await db
    .collection('leads')
    .aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }])
    .explain('executionStats');
  const cursorStats = plan.stages?.[0]?.$cursor?.executionStats || plan.executionStats;
  explains.leads_groupby_status = {
    execMs: cursorStats?.executionTimeMillis,
    totalDocsExamined: cursorStats?.totalDocsExamined,
    stage: plan.stages?.[0] ? Object.keys(plan.stages[0])[0] : plan.queryPlanner?.winningPlan?.stage,
  };
} catch (e) {
  explains.leads_groupby_status = { error: String(e.message || e) };
}

console.log(JSON.stringify({ explains }));
await client.close();
console.log(JSON.stringify({ MEASURE_DONE: true, summary: out }));
