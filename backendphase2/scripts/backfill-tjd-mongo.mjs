/**
 * One-shot TJD backfill using raw Mongo (no Prisma). Writes headquarters.tenant_job_directory only.
 * Must run on live network (HEADQUARTERS_DATABASE_URL host = mongodb).
 *
 *   node scripts/backfill-tjd-mongo.mjs [--tenants=inf01,tes01] [--batch-size=40]
 */
import { MongoClient, ObjectId } from 'mongodb';

function argValue(name, fallback = '') {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function str(value) {
  return String(value || '').trim();
}
function hostFromUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
function toOid(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

// Import enrich/toTjd by inlining via dynamic eval of indexer helpers is brittle —
// re-run indexer logic by spawning a tiny inline worker copied from indexer patterns.
// For maintainability we duplicate the minimal build path here.

function asDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function searchKeysOf(parts = []) {
  const keys = new Set();
  for (const part of parts) {
    const raw = str(part).toLowerCase();
    if (!raw) continue;
    keys.add(raw);
    raw.split(/[\s,/|_-]+/).map((t) => t.trim()).filter((t) => t.length >= 2).forEach((t) => keys.add(t));
  }
  return [...keys];
}

function buildVisibilityKeys(job = {}) {
  const keys = new Set(['all']);
  const addUser = (id) => {
    const uid = str(id);
    if (uid) {
      keys.add(uid);
      keys.add(`mine:${uid}`);
    }
  };
  addUser(job.assignedToId);
  addUser(job.createdById);
  addUser(job.managerId);
  for (const id of job.participantIds || []) addUser(id);
  for (const id of job.supportingRecruiters || []) addUser(id);
  if (str(job.orgUnitId)) keys.add(`org:${str(job.orgUnitId)}`);
  if (str(job.clientId)) keys.add(`client:${str(job.clientId)}`);
  return [...keys];
}

async function enrichJob(tenantDb, job) {
  const sourceId = str(job.id || job._id);
  const clientId = str(job.clientId);
  const assignedToId = str(job.assignedToId);
  const createdById = str(job.createdById);
  const managerId = str(job.managerId);
  const [client, assignedTo, createdBy, manager, stages] = await Promise.all([
    clientId
      ? tenantDb.collection('clients').findOne(
          { $or: [{ _id: toOid(clientId) }, { id: clientId }] },
          { projection: { companyName: 1, logo: 1, emails: 1, teamMemberEmail: 1 } },
        )
      : null,
    assignedToId
      ? tenantDb.collection('users').findOne(
          { $or: [{ _id: toOid(assignedToId) }, { id: assignedToId }] },
          { projection: { name: 1, firstName: 1, lastName: 1, email: 1, avatar: 1 } },
        )
      : null,
    createdById
      ? tenantDb.collection('users').findOne(
          { $or: [{ _id: toOid(createdById) }, { id: createdById }] },
          { projection: { name: 1, email: 1 } },
        )
      : null,
    managerId
      ? tenantDb.collection('users').findOne(
          { $or: [{ _id: toOid(managerId) }, { id: managerId }] },
          { projection: { name: 1, email: 1 } },
        )
      : null,
    tenantDb
      .collection('pipeline_stages')
      .find({ $or: [{ jobId: sourceId }, ...(toOid(sourceId) ? [{ jobId: toOid(sourceId) }] : [])] })
      .sort({ order: 1 })
      .project({ name: 1, order: 1, color: 1, systemRole: 1 })
      .toArray(),
  ]);
  const stageIds = (stages || []).map((s) => String(s._id));
  const stageOids = stageIds.map(toOid).filter(Boolean);
  const jobIdOr = [{ jobId: sourceId }, ...(toOid(sourceId) ? [{ jobId: toOid(sourceId) }] : [])];
  const [entryGroups, interviewN, placementN, matchN, applications, matches] = await Promise.all([
    stageIds.length
      ? tenantDb
          .collection('pipeline_entries')
          .aggregate([
            {
              $match: {
                $or: [{ stageId: { $in: stageIds } }, ...(stageOids.length ? [{ stageId: { $in: stageOids } }] : [])],
              },
            },
            { $group: { _id: '$stageId', n: { $sum: 1 } } },
          ])
          .toArray()
      : [],
    tenantDb.collection('interviews').countDocuments({ $or: jobIdOr }),
    tenantDb.collection('placements').countDocuments({ $or: jobIdOr }),
    tenantDb.collection('matches').countDocuments({ $or: jobIdOr }),
    tenantDb.collection('applications').find({ $or: jobIdOr }, { projection: { candidateId: 1 } }).toArray(),
    tenantDb
      .collection('matches')
      .find({ $or: jobIdOr }, { projection: { candidateId: 1, createdById: 1, evaluation: 1 } })
      .toArray(),
  ]);
  const entryByStage = new Map((entryGroups || []).map((r) => [String(r._id), Number(r.n || 0)]));
  const pipelineStages = (stages || []).map((stage, index) => {
    const id = String(stage._id);
    const entries = Number(entryByStage.get(id) || 0);
    return {
      id,
      name: str(stage.name) || `Stage ${index + 1}`,
      order: Number.isFinite(Number(stage.order)) ? Number(stage.order) : index + 1,
      color: typeof stage.color === 'string' ? stage.color : null,
      systemRole: stage.systemRole != null ? str(stage.systemRole) || null : null,
      entriesCount: entries,
      _count: { entries },
    };
  });
  const appliedPairs = new Set();
  for (const app of applications || []) {
    const c = str(app.candidateId);
    if (c) appliedPairs.add(c);
  }
  for (const match of matches || []) {
    const evaluation = match?.evaluation;
    const origin =
      evaluation && typeof evaluation === 'object' && evaluation.origin != null
        ? String(evaluation.origin)
        : '';
    const jobLinked =
      origin === 'applied' ||
      (!['ai', 'tenant', 'phase1'].includes(origin) && Boolean(match?.createdById));
    if (!jobLinked) continue;
    const c = str(match.candidateId);
    if (c) appliedPairs.add(c);
  }
  const appliedCount = appliedPairs.size;
  return {
    sourceId,
    client,
    assignedTo,
    createdBy,
    manager,
    pipelineStages,
    appliedCount,
    _count: {
      matches: Number(matchN || 0),
      interviews: Number(interviewN || 0),
      placements: Number(placementN || 0),
      applications: appliedCount,
    },
  };
}

function toTjdDoc(job, tenantDbName, enrich) {
  const sourceId = enrich.sourceId;
  const updatedAt = asDate(job.updatedAt);
  const createdAt = asDate(job.createdAt);
  const sortAt = updatedAt || createdAt || new Date(0);
  const isDeleted = Boolean(job.isDeleted);
  const clientName = str(enrich.client?.companyName);
  const assigneeName =
    str(enrich.assignedTo?.name) ||
    [enrich.assignedTo?.firstName, enrich.assignedTo?.lastName].filter(Boolean).map(str).join(' ');
  return {
    dedupeKey: `tenant:${tenantDbName}:${sourceId}`,
    tenantDbName,
    sourceId,
    visibility: isDeleted ? 0 : 1,
    isDeleted,
    sortAt,
    updatedAt,
    createdAt,
    title: str(job.title),
    status: str(job.status) || 'DRAFT',
    statusLabel: job.statusLabel != null ? str(job.statusLabel) || null : null,
    location: job.location != null ? str(job.location) || null : null,
    city: job.city != null ? str(job.city) || null : null,
    country: job.country != null ? str(job.country) || null : null,
    state: job.state != null ? str(job.state) || null : null,
    type: job.type || null,
    openings: Number.isFinite(Number(job.openings)) ? Number(job.openings) : 1,
    hot: Boolean(job.hot),
    aiMatch: Boolean(job.aiMatch),
    noCandidates: enrich.appliedCount === 0 ? Boolean(job.noCandidates) : false,
    slaRisk: Boolean(job.slaRisk),
    priority: job.priority != null ? str(job.priority) || null : null,
    workMode: job.workMode != null ? str(job.workMode) || null : null,
    nationality: job.nationality != null ? str(job.nationality) || null : null,
    department: job.department != null ? str(job.department) || null : null,
    jobCategory: job.jobCategory != null ? str(job.jobCategory) || null : null,
    jobLocationType: job.jobLocationType != null ? str(job.jobLocationType) || null : null,
    experienceRequired: job.experienceRequired != null ? str(job.experienceRequired) || null : null,
    education: job.education != null ? str(job.education) || null : null,
    hiringManager: job.hiringManager != null ? str(job.hiringManager) || null : null,
    hiringManagerId: job.hiringManagerId != null ? str(job.hiringManagerId) || null : null,
    forecastRevenue: job.forecastRevenue != null ? str(job.forecastRevenue) || null : null,
    salary: job.salary ?? null,
    supportingRecruiters: Array.isArray(job.supportingRecruiters) ? job.supportingRecruiters.map(String) : [],
    participantIds: Array.isArray(job.participantIds) ? job.participantIds.map(String) : [],
    orgUnitId: job.orgUnitId != null ? str(job.orgUnitId) || null : null,
    clientId: job.clientId != null ? str(job.clientId) || null : null,
    client: enrich.client
      ? {
          id: str(enrich.client._id || enrich.client.id || job.clientId),
          companyName: clientName,
          logo: enrich.client.logo ?? null,
          emails: enrich.client.emails ?? null,
          teamMemberEmail: enrich.client.teamMemberEmail ?? null,
        }
      : null,
    assignedToId: job.assignedToId != null ? str(job.assignedToId) || null : null,
    assignedTo: enrich.assignedTo
      ? {
          id: str(enrich.assignedTo._id || enrich.assignedTo.id || job.assignedToId),
          name: assigneeName || null,
          firstName: enrich.assignedTo.firstName ?? null,
          lastName: enrich.assignedTo.lastName ?? null,
          email: enrich.assignedTo.email ?? null,
          avatar: enrich.assignedTo.avatar ?? null,
        }
      : null,
    managerId: job.managerId != null ? str(job.managerId) || null : null,
    manager: enrich.manager
      ? {
          id: str(enrich.manager._id || enrich.manager.id || job.managerId),
          name: enrich.manager.name ?? null,
          email: enrich.manager.email ?? null,
        }
      : null,
    createdById: job.createdById != null ? str(job.createdById) || null : null,
    createdBy: enrich.createdBy
      ? {
          id: str(enrich.createdBy._id || enrich.createdBy.id || job.createdById),
          name: enrich.createdBy.name ?? null,
          email: enrich.createdBy.email ?? null,
        }
      : null,
    visibilityKeys: buildVisibilityKeys(job),
    pipelineStages: enrich.pipelineStages,
    _count: enrich._count,
    appliedCount: enrich.appliedCount,
    searchKeys: searchKeysOf([job.title, clientName, job.location, job.city, job.country, job.department, job.jobCategory, assigneeName]),
    tjdUpdatedAt: new Date(),
  };
}

const SKIP = new Set(['admin', 'config', 'local', 'headquarters', 'candidatecommon', 'jobportal', 'jobportal_phase2']);
const batchSize = Math.max(1, Math.min(200, Number(argValue('batch-size', '40')) || 40));
const tenantFilter = String(argValue('tenants', ''))
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);

const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
if (hostFromUrl(hqUrl) !== 'mongodb') {
  throw new Error(`refusing: HQ host ${hostFromUrl(hqUrl)} (expected mongodb live DNS)`);
}

const client = new MongoClient(hqUrl);
await client.connect();
const hq = client.db('headquarters');
const tjd = hq.collection('tenant_job_directory');
const tcdN = await hq.collection('tenant_candidate_directory').countDocuments();
const gciN = await hq.collection('global_candidate_index').countDocuments();
if (tcdN < 1000 || gciN < 1000) {
  throw new Error(`refusing wrong HQ tcd=${tcdN} gci=${gciN}`);
}

let tenants = tenantFilter;
if (!tenants.length) {
  const dbs = await client.db().admin().listDatabases();
  tenants = [];
  for (const d of dbs.databases.map((x) => x.name).filter((n) => n && !SKIP.has(n))) {
    const cols = await client.db(d).listCollections({ name: 'jobs' }).toArray();
    if (cols.length) tenants.push(d);
  }
  tenants.sort();
}

console.log(JSON.stringify({ event: 'start', tenants, batchSize, tcdN, gciN, tjdBefore: await tjd.countDocuments() }));

for (const tenant of tenants) {
  const jobsCol = client.db(tenant).collection('jobs');
  const total = await jobsCol.countDocuments();
  console.log(`[tjd-backfill] ${tenant} jobs=${total}`);
  let skip = 0;
  let upserted = 0;
  let failed = 0;
  while (skip < total) {
    const rows = await jobsCol.find({}).sort({ _id: 1 }).skip(skip).limit(batchSize).toArray();
    if (!rows.length) break;
    for (const job of rows) {
      try {
        const enrich = await enrichJob(client.db(tenant), job);
        const doc = toTjdDoc(job, tenant, enrich);
        const { dedupeKey, ...rest } = doc;
        await tjd.updateOne(
          { tenantDbName: tenant, dedupeKey },
          { $set: { ...rest, tenantDbName: tenant }, $setOnInsert: { dedupeKey } },
          { upsert: true },
        );
        upserted += 1;
      } catch (err) {
        failed += 1;
        console.warn(`[tjd-backfill] ${tenant} ${job._id} fail`, err?.message || err);
      }
    }
    skip += rows.length;
    console.log(`[tjd-backfill] ${tenant} ${Math.min(skip, total)}/${total} upserted=${upserted} failed=${failed}`);
  }
  console.log(`[tjd-backfill] ${tenant} DONE upserted=${upserted} failed=${failed}`);
}

console.log(JSON.stringify({ event: 'ALL_DONE', tjdAfter: await tjd.countDocuments() }));
await client.close();
process.exit(0);
