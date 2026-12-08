import { performance } from 'perf_hooks';
import { MongoClient } from 'mongodb';

const { runWithTenantContext, prisma } = await import('../src/config/prisma.js');
const { placementService } = await import('../src/modules/placement/placement.service.js');
const { interviewService } = await import('../src/services/interview.service.js');
const { pipelineService } = await import('../src/modules/pipeline/pipeline.service.js');
const { matchService } = await import('../src/modules/match/match.service.js');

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
    permissions: ['all', 'placements_read', 'interviews_read', 'pipeline_read', 'matches_read'],
    isSuperAdmin: true,
    systemRole: { roleName: 'Super Admin' },
  },
  userWithPermissions: {
    permissions: ['all', 'placements_read', 'interviews_read', 'pipeline_read', 'matches_read'],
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

    const sizes = {
      placements: await prisma.placement.count({ where: { deletedAt: null } }).catch(() => -1),
      interviews: await prisma.interview.count().catch(() => -1),
      matches: await prisma.match.count().catch(() => -1),
      pipelineEntries: await prisma.pipelineEntry.count().catch(() => -1),
      activities: await prisma.activity.count().catch(() => -1),
    };

    // Heaviest job by pipeline entries
    const topJob = await prisma.pipelineEntry
      .groupBy({ by: ['jobId'], _count: { _all: true }, orderBy: { _count: { jobId: 'desc' } }, take: 1 })
      .catch(() => []);
    const jobId = topJob[0]?.jobId || (await prisma.job.findFirst({ where: { isDeleted: { not: true } }, select: { id: true } }))?.id;

    async function bench(label, fn) {
      await fn();
      const times = [];
      let last = null;
      for (let i = 0; i < 8; i += 1) {
        const t0 = performance.now();
        last = await fn();
        times.push(performance.now() - t0);
      }
      return { label, warm: stats(times), lastMeta: last };
    }

    const placement = await bench('placements', async () => {
      const r = await placementService.getAll(req);
      return { total: r?.pagination?.total, n: r?.data?.length };
    });

    const interviews = await bench('interviews', async () => {
      const r = await interviewService.list(req.query, req);
      return { total: r?.total, n: r?.data?.length };
    });

    let pipeline = { label: 'pipeline', warm: null, lastMeta: null };
    if (jobId) {
      pipeline = await bench('pipeline', async () => {
        const stages = await pipelineService.getStagesByJob(jobId);
        const entryN = (stages || []).reduce((s, st) => s + (st.entries?.length || 0), 0);
        return { stages: stages?.length, entries: entryN, jobId };
      });
    }

    let matches = { label: 'matches', warm: null, lastMeta: null };
    if (jobId) {
      const mreq = mkReq(u.id, { jobId, page: '1', limit: '25' });
      matches = await bench('matches', async () => {
        const r = await matchService.getAll(mreq);
        return { total: r?.pagination?.total ?? r?.total, n: (r?.data || r)?.length };
      });
    }

    out[ten] = { sizes, jobId, placement, interviews, pipeline, matches };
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

await explainFind('placements_list', 'placements', { deletedAt: null }, { updatedAt: -1 });
await explainFind('interviews_list', 'interviews', {}, { updatedAt: -1 });
await explainFind('pipeline_entries', 'pipeline_entries', {});
await explainFind('matches_list', 'matches', {});
await explainFind('activities_cand', 'activities', { entityType: 'CANDIDATE' });

console.log(JSON.stringify({ explains }));
await client.close();
console.log(JSON.stringify({ MEASURE_DONE: true, summary: out }));
