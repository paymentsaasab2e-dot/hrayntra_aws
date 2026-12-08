#!/usr/bin/env node
/**
 * TJD Phase 3 — tjd-indexer. Writes headquarters.tenant_job_directory only.
 * Never writes tenant jobs, candidates, TCD, or GCI.
 * Never flips TJD_ENABLED / TCD_ENABLED / HQ_GCI_ENABLED.
 *
 * Run as Docker sidecar on the LIVE backendphase2 network (mongodb → 27017).
 * Poll ≤1s so create/edit/delete hits TJD in ≤5s.
 */
import fs from 'fs';
import { MongoClient, ObjectId } from 'mongodb';

const BATCH_SIZE = Math.min(500, Math.max(50, Number(process.env.TJD_INDEXER_BATCH || 100)));
const POLL_MS = Math.min(60000, Math.max(500, Number(process.env.TJD_INDEXER_POLL_MS || 1000)));
const LOG_PATH = process.env.TJD_INDEXER_LOG || '/var/log/tjd/tjd-indexer.log';
const TJD_COLLECTION = 'tenant_job_directory';
const WM_COLLECTION = 'tenant_job_directory_indexer_watermarks';
const SKIP_DBS = new Set([
  'admin',
  'config',
  'local',
  'headquarters',
  'candidatecommon',
  'jobportal',
  'jobportal_phase2',
]);

function str(value) {
  return String(value || '').trim();
}
function asDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function hostFromUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
function assertLive(label, url) {
  const host = hostFromUrl(url);
  if (host !== 'mongodb') {
    throw new Error(`${label} host is '${host}', expected mongodb (live DNS)`);
  }
}
function toOid(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}
function requirePathDir(filePath) {
  const i = filePath.lastIndexOf('/');
  return i > 0 ? filePath.slice(0, i) : '/tmp';
}
function log(event, extra = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...extra });
  console.log(line);
  try {
    fs.mkdirSync(requirePathDir(LOG_PATH), { recursive: true });
    fs.appendFileSync(LOG_PATH, `${line}\n`);
  } catch {
    /* stdout is enough if volume is missing */
  }
}

function searchKeysOf(parts = []) {
  const keys = new Set();
  for (const part of parts) {
    const raw = str(part).toLowerCase();
    if (!raw) continue;
    keys.add(raw);
    raw
      .split(/[\s,/|_-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .forEach((t) => keys.add(t));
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

function docTs(doc) {
  return asDate(doc.updatedAt) || asDate(doc.createdAt) || new Date(0);
}

function watermarkFilter(watermark) {
  if (!watermark?.ts) return {};
  const oid = toOid(watermark.id);
  if (!oid) return { updatedAt: { $gt: watermark.ts } };
  return {
    $or: [
      { updatedAt: { $gt: watermark.ts } },
      { updatedAt: watermark.ts, _id: { $gt: oid } },
      { updatedAt: null, _id: { $gt: oid } },
    ],
  };
}

async function loadWatermark(wmCol, key) {
  const row = await wmCol.findOne({ _id: key });
  if (!row?.ts) return null;
  return { ts: asDate(row.ts) || new Date(0), id: str(row.id) };
}

async function saveWatermark(wmCol, key, wm) {
  if (!wm?.ts) return;
  await wmCol.updateOne(
    { _id: key },
    { $set: { ts: wm.ts, id: str(wm.id), updatedAt: new Date() } },
    { upsert: true },
  );
}

async function initWatermark(wmCol, jobsCol, key) {
  const existing = await loadWatermark(wmCol, key);
  if (existing) return existing;
  const newest = await jobsCol.find({}).sort({ updatedAt: -1, _id: -1 }).limit(1).toArray();
  if (!newest.length) return { ts: new Date(0), id: '000000000000000000000000' };
  const wm = { ts: docTs(newest[0]), id: String(newest[0]._id) };
  await saveWatermark(wmCol, key, wm);
  return wm;
}

async function listTenantDbs(hqClient, hq) {
  let names = [];
  try {
    const dbList = await hqClient.db().admin().listDatabases();
    names = dbList.databases
      .map((d) => d.name)
      .filter((n) => n && !SKIP_DBS.has(n) && !n.includes('|'));
  } catch (err) {
    log('listDatabases_failed', { message: String(err?.message || err) });
  }
  try {
    const hqTenants = await hq
      .collection('tenants')
      .find({}, { projection: { tenantDbName: 1, dbName: 1 } })
      .toArray();
    names = [
      ...new Set([
        ...names,
        ...hqTenants.map((t) => str(t.tenantDbName || t.dbName)).filter((n) => n && !SKIP_DBS.has(n)),
      ]),
    ];
  } catch (err) {
    log('hq_tenants_list_failed', { message: String(err?.message || err) });
  }
  const withJobs = [];
  for (const name of names.sort()) {
    const cols = await hqClient.db(name).listCollections({ name: 'jobs' }).toArray();
    if (cols.length) withJobs.push(name);
  }
  return withJobs;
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
    tenantDb
      .collection('applications')
      .find({ $or: jobIdOr }, { projection: { candidateId: 1 } })
      .toArray(),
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
    supportingRecruiters: Array.isArray(job.supportingRecruiters)
      ? job.supportingRecruiters.map(String)
      : [],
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
    searchKeys: searchKeysOf([
      job.title,
      clientName,
      job.location,
      job.city,
      job.country,
      job.department,
      job.jobCategory,
      assigneeName,
    ]),
    tjdUpdatedAt: new Date(),
  };
}

async function processTenant({ tjd, wmCol, tenantDb, tenantDbName, watermark }) {
  const col = tenantDb.collection('jobs');
  const docs = await col.find(watermarkFilter(watermark)).sort({ updatedAt: 1, _id: 1 }).limit(BATCH_SIZE).toArray();
  let upserted = 0;
  let removed = 0;
  let errors = 0;
  let nextWm = watermark;
  if (!docs.length) {
    return { processed: 0, upserted, removed, errors, watermark: nextWm };
  }
  for (const job of docs) {
    try {
      const sourceId = str(job.id || job._id);
      nextWm = { ts: docTs(job), id: String(job._id) };
      if (job.isDeleted) {
        const del = await tjd.deleteOne({
          tenantDbName,
          dedupeKey: `tenant:${tenantDbName}:${sourceId}`,
        });
        removed += del.deletedCount || 0;
        // Keep soft-deleted row with visibility 0 for consistency with write-through.
        const enrich = await enrichJob(tenantDb, job);
        const mapped = toTjdDoc(job, tenantDbName, enrich);
        const { dedupeKey, ...rest } = mapped;
        await tjd.updateOne(
          { tenantDbName, dedupeKey },
          { $set: { ...rest, tenantDbName }, $setOnInsert: { dedupeKey } },
          { upsert: true },
        );
        upserted += 1;
        continue;
      }
      const enrich = await enrichJob(tenantDb, job);
      const mapped = toTjdDoc(job, tenantDbName, enrich);
      const { dedupeKey, ...rest } = mapped;
      await tjd.updateOne(
        { tenantDbName, dedupeKey },
        { $set: { ...rest, tenantDbName }, $setOnInsert: { dedupeKey } },
        { upsert: true },
      );
      upserted += 1;
    } catch (error) {
      errors += 1;
      log('row_error', {
        tenant: tenantDbName,
        id: String(job._id),
        message: String(error?.message || error),
      });
    }
  }
  await saveWatermark(wmCol, `tenant:${tenantDbName}`, nextWm);
  return { processed: docs.length, upserted, removed, errors, watermark: nextWm };
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  assertLive('HEADQUARTERS_DATABASE_URL', hqUrl);
  if (!hqUrl.includes('headquarters')) {
    // pathname check
    try {
      const dbName = new URL(hqUrl).pathname.replace(/^\//, '') || 'headquarters';
      if (dbName !== 'headquarters') throw new Error(`HQ db must be headquarters, got ${dbName}`);
    } catch (e) {
      if (String(e.message || '').includes('HQ db')) throw e;
    }
  }

  const hqClient = new MongoClient(hqUrl);
  await hqClient.connect();
  const hq = hqClient.db('headquarters');
  const tjd = hq.collection(TJD_COLLECTION);
  const wmCol = hq.collection(WM_COLLECTION);

  const tenantNames = await listTenantDbs(hqClient, hq);
  const [tjdCount, tcdCount, gciCount] = await Promise.all([
    tjd.countDocuments(),
    hq.collection('tenant_candidate_directory').countDocuments(),
    hq.collection('global_candidate_index').countDocuments(),
  ]);
  if (tcdCount < 1000) {
    throw new Error(`refusing: TCD count ${tcdCount} looks empty — wrong HQ?`);
  }
  if (gciCount < 1000) {
    throw new Error(`refusing: GCI count ${gciCount} looks empty — wrong HQ?`);
  }

  log('start', {
    poll_ms: POLL_MS,
    batch: BATCH_SIZE,
    tenants: tenantNames,
    tjd: tjdCount,
    tcd: tcdCount,
    gci: gciCount,
    TJD_ENABLED: process.env.TJD_ENABLED || '(unset)',
    hq_host: hostFromUrl(hqUrl),
  });

  const tenantWm = {};
  for (const name of tenantNames) {
    tenantWm[name] = await initWatermark(wmCol, hqClient.db(name).collection('jobs'), `tenant:${name}`);
  }

  let batch = 0;
  const shutdown = async () => {
    log('stop', { batch });
    await hqClient.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  while (true) {
    batch += 1;
    let processed = 0;
    let upserted = 0;
    let removed = 0;
    let errors = 0;
    for (const name of tenantNames) {
      const result = await processTenant({
        tjd,
        wmCol,
        tenantDb: hqClient.db(name),
        tenantDbName: name,
        watermark: tenantWm[name],
      });
      tenantWm[name] = result.watermark;
      processed += result.processed;
      upserted += result.upserted;
      removed += result.removed;
      errors += result.errors;
    }
    if (processed || errors) {
      log('batch', { batch, processed, upserted, removed, errors });
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((err) => {
  log('fatal', { message: String(err?.message || err) });
  process.exit(1);
});
