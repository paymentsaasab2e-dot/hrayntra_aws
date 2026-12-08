import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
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
  user: { id: userId, permissions: ['all', 'clients_read', 'view_clients'], isSuperAdmin: true },
  userWithPermissions: {
    permissions: ['all', 'clients_read', 'view_clients'],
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

    // Cold (includes first-call duplicate merge + legacy unmark)
    const tCold = performance.now();
    const cold = await clientService.getAll(req);
    const coldMs = Math.round(performance.now() - tCold);

    const warm = [];
    let last = null;
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now();
      last = await clientService.getAll(req);
      warm.push(performance.now() - t0);
    }

    const [nClients, nJobs, nContacts, nPlacements, nActivities] = await Promise.all([
      prisma.client.count({ where: { isDeleted: { not: true } } }),
      prisma.job.count({ where: { isDeleted: { not: true } } }),
      prisma.contact.count().catch(() => -1),
      prisma.placement.count({ where: { deletedAt: null } }).catch(() => -1),
      prisma.activity.count().catch(() => -1),
    ]);

    const row0 = (last?.data || [])[0];
    out[ten] = {
      coldMs,
      warm: stats(warm),
      total: last?.pagination?.total ?? cold?.pagination?.total,
      n: (last?.data || []).length,
      sample: row0
        ? {
            id: row0.id,
            name: row0.companyName,
            counts: row0._count,
          }
        : null,
      sizes: { nClients, nJobs, nContacts, nPlacements, nActivities },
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
    const ex = await db.collection(coll).find(filter).limit(25).sort({ updatedAt: -1 }).explain('executionStats');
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

await explainFind('clients_list_sort', 'clients', { isDeleted: { $ne: true } });
await explainFind('clients_all', 'clients', {});
try {
  const plan = await db
    .collection('clients')
    .aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: '$companyName', n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ])
    .explain('executionStats');
  const cursorStats = plan.stages?.[0]?.$cursor?.executionStats || plan.executionStats;
  explains.clients_dup_groupby_name = {
    execMs: cursorStats?.executionTimeMillis,
    totalDocsExamined: cursorStats?.totalDocsExamined,
  };
} catch (e) {
  explains.clients_dup_groupby_name = { error: String(e.message || e) };
}

console.log(JSON.stringify({ explains }));
await client.close();
console.log(JSON.stringify({ MEASURE_DONE: true, summary: out }));
