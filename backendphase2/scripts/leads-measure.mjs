import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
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

const out = {};
for (const ten of ['tes01', 'inf01']) {
  await runWithTenantContext(ten, async () => {
    const u = await prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
    const req = mkReq(u.id);

    const tCold = performance.now();
    const cold = await leadService.getAll(req);
    const coldMs = Math.round(performance.now() - tCold);

    const warm = [];
    let last = null;
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now();
      last = await leadService.getAll(req);
      warm.push(performance.now() - t0);
    }

    // Also measure default limit=100 (API default)
    const req100 = mkReq(u.id, { limit: '100' });
    await leadService.getAll(req100);
    const warm100 = [];
    for (let i = 0; i < 8; i += 1) {
      const t0 = performance.now();
      await leadService.getAll(req100);
      warm100.push(performance.now() - t0);
    }

    const [nLeads, nActivities, nClients] = await Promise.all([
      prisma.lead.count({ where: { isDeleted: { not: true } } }),
      prisma.activity.count().catch(() => -1),
      prisma.client.count({ where: { isDeleted: { not: true } } }).catch(() => -1),
    ]);

    const row0 = (last?.data || [])[0];
    out[ten] = {
      coldMs,
      warm25: stats(warm),
      warm100: stats(warm100),
      total: last?.pagination?.total ?? cold?.pagination?.total,
      n: (last?.data || []).length,
      sample: row0
        ? { id: row0.id, name: row0.companyName, status: row0.status, hasAudit: Boolean(row0.auditMeta) }
        : null,
      sizes: { nLeads, nActivities, nClients },
    };
    console.log(JSON.stringify({ tenant: ten, ...out[ten] }));
  });
}

const url = process.env.DATABASE_URL;
const client = new MongoClient(url);
await client.connect();
const db = client.db('inf01');
const explains = {};

async function explainFind(label, coll, filter, sort) {
  try {
    let cursor = db.collection(coll).find(filter).limit(25);
    if (sort) cursor = cursor.sort(sort);
    const ex = await cursor.explain('executionStats');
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

await explainFind('leads_list_sort', 'leads', { isDeleted: { $ne: true } }, { updatedAt: -1 });
await explainFind('leads_all', 'leads', {});
try {
  const plan = await db
    .collection('leads')
    .aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: '$companyName', n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ])
    .explain('executionStats');
  const cursorStats = plan.stages?.[0]?.$cursor?.executionStats || plan.executionStats;
  explains.leads_dup_groupby_name = {
    execMs: cursorStats?.executionTimeMillis,
    totalDocsExamined: cursorStats?.totalDocsExamined,
  };
} catch (e) {
  explains.leads_dup_groupby_name = { error: String(e.message || e) };
}

console.log(JSON.stringify({ explains }));
await client.close();
console.log(JSON.stringify({ MEASURE_DONE: true, summary: out }));
