#!/usr/bin/env node
/**
 * TCD Phase 3 — tcd-indexer. Writes headquarters.tenant_candidate_directory only.
 * Never writes tenant candidates, candidatecommon, portal, or GCI.
 * Never flips TCD_ENABLED. Never restarts gci-indexer.
 *
 * 57688cf1 put the null-updatedAt watermark fix in the backfill script only —
 * tcd-indexer did not exist in that commit. This worker copies the same
 * watermarkFilter (null wm keeps dated rows; never collapses to _id > lastNull).
 *
 * Run as Docker sidecar on the LIVE backendphase2 network (mongodb → 27017).
 * Poll ≤1s so create/edit/delete hits TCD in ≤5s. Batch 500–1000.
 *
 * Portal extras are not copied (live CANDIDATE_LIST_LIVE_PORTAL_MERGE off;
 * same documented skip as Phase 2).
 */
import fs from 'fs';
import { MongoClient, ObjectId } from 'mongodb';

const BATCH_SIZE = Math.min(1000, Math.max(500, Number(process.env.TCD_INDEXER_BATCH || 800)));
const POLL_MS = Math.min(60000, Math.max(500, Number(process.env.TCD_INDEXER_POLL_MS || 1000)));
const LOG_PATH = process.env.TCD_INDEXER_LOG || '/var/log/tcd/tcd-indexer.log';
const TCD_COLLECTION = 'tenant_candidate_directory';
const WM_COLLECTION = 'tenant_candidate_directory_indexer_watermarks';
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
function normalizeEmail(email) {
  const value = str(email).toLowerCase();
  return value || null;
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
function dbFromUrl(url, fallbackName) {
  try {
    return new URL(url).pathname.replace(/^\//, '') || fallbackName;
  } catch {
    return fallbackName;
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

function searchKeysOf({ name, email, phone, emailNormalized }) {
  const keys = new Set();
  const add = (value) => {
    const v = str(value).toLowerCase();
    if (v) keys.add(v);
  };
  add(name);
  str(name)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .forEach(add);
  add(email);
  add(emailNormalized);
  add(str(phone).replace(/\s+/g, ''));
  return [...keys];
}

function photoOf(doc) {
  const extra = doc.extraData && typeof doc.extraData === 'object' ? doc.extraData : {};
  return str(
    doc.photoUrl ||
      doc.profilePhotoUrl ||
      doc.avatar ||
      extra.profilePhotoUrl ||
      extra.photoUrl ||
      extra.avatar,
  );
}

function toTcdUpsert(doc, origin, extra = {}) {
  const tenantDbName = str(extra.tenantDbName || doc.tenantDbName);
  if (!tenantDbName) throw new Error('TCD upsert requires tenantDbName');
  const sourceId = str(extra.sourceId || doc.candidateId || doc.id || doc._id);
  if (!sourceId) throw new Error('TCD upsert requires sourceId');
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  const sortAt = updatedAt || createdAt || new Date(0);
  const email = str(doc.email || extra.profileEmail);
  const firstName = str(doc.firstName);
  const lastName = str(doc.lastName);
  const name = [firstName, lastName].filter(Boolean).join(' ').trim() || email || '—';
  const emailNormalized = normalizeEmail(email);
  const phone = str(doc.phone || doc.phoneNumber);
  const isDeleted = Boolean(doc.isDeleted);
  const assignedToId = str(doc.assignedToId) || null;
  const createdById = str(doc.createdById) || null;
  const orgUnitId = str(doc.orgUnitId) || null;
  const extraJobs = Array.isArray(extra.jobIds) ? extra.jobIds : [];
  const jobIds = [
    ...new Set(
      [
        ...(Array.isArray(doc.assignedJobs) ? doc.assignedJobs : []),
        ...extraJobs,
      ]
        .map((id) => str(id))
        .filter(Boolean),
    ),
  ];
  const visibilityKeys = [...new Set([
    'all',
    assignedToId,
    assignedToId ? `mine:${assignedToId}` : null,
    createdById,
    ...(Array.isArray(doc.participantIds) ? doc.participantIds.map(str) : []),
    orgUnitId ? `org:${orgUnitId}` : null,
    ...jobIds.map((id) => `job:${id}`),
    origin === 'common' ? 'common' : 'crm',
  ].filter(Boolean))];
  const out = {
    dedupeKey: `${origin}:${tenantDbName}:${sourceId}`,
    tenantDbName,
    sourceId,
    origin,
    emailNormalized,
    searchKeys: searchKeysOf({ name, email, phone, emailNormalized }),
    firstName,
    lastName,
    name,
    email,
    phone,
    title: str(doc.currentTitle || doc.designation || doc.title),
    location: str(doc.location || doc.city),
    status: str(doc.status || doc.recruiterStatus) || 'NEW',
    source: str(doc.source) || origin,
    stage: (() => {
      const raw = str(extra.stage || doc.stage);
      if (!raw) return str(doc.status || doc.recruiterStatus);
      return raw.toLowerCase() === 'new' ? 'NEW' : raw;
    })(),
    assignedToId,
    createdById,
    jobIds,
    assignedJobTitles: Array.isArray(extra.assignedJobTitles) ? extra.assignedJobTitles.map(str).filter(Boolean) : [],
    photoUrl: photoOf(doc) || str(extra.photoUrl),
    experience: extra.experience ?? doc.experience ?? doc.experienceYears ?? null,
    isDeleted,
    visibility: isDeleted ? 0 : 1,
    visibilityKeys,
    sortAt,
    updatedAt,
    createdAt,
    tcdUpdatedAt: new Date(),
  };
  const personId = str(doc.personId);
  if (personId) out.personId = personId;
  if (!out.emailNormalized) delete out.emailNormalized;
  return out;
}

/**
 * Same filter as backfill-tenant-candidate-directory.mjs (57688cf1 + catch-up fix).
 * Null/missing updatedAt must NOT collapse to `{ _id: { $gt: lastNull } }` —
 * that skipped 438 dated inf01 rows in Phase 2 pass 1.
 */
function watermarkFilter(wm) {
  if (!wm?.id) return {};
  const oid = toOid(wm.id);
  if (!oid) return {};
  const ts = wm.ts ? new Date(wm.ts) : null;
  if (!ts || Number.isNaN(ts.getTime())) {
    return {
      $or: [
        { updatedAt: { $exists: false }, _id: { $gt: oid } },
        { updatedAt: null, _id: { $gt: oid } },
        { updatedAt: { $exists: true, $ne: null } },
      ],
    };
  }
  return {
    $or: [
      { updatedAt: { $gt: ts } },
      { updatedAt: ts, _id: { $gt: oid } },
      { createdAt: { $gt: ts } },
      { createdAt: ts, _id: { $gt: oid } },
    ],
  };
}

function docTs(doc) {
  return asDate(doc.updatedAt) || asDate(doc.createdAt) || new Date(0);
}

async function loadWatermark(wmCol, sourceKey) {
  const row = await wmCol.findOne({ _id: sourceKey });
  if (!row?.watermark) return null;
  return {
    ts: asDate(row.watermark.ts),
    id: str(row.watermark.id || row.lastEventId),
  };
}

async function saveWatermark(wmCol, sourceKey, watermark) {
  await wmCol.updateOne(
    { _id: sourceKey },
    {
      $set: {
        watermark: { ts: watermark.ts, id: watermark.id },
        lastEventId: watermark.id,
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}

async function initWatermark(wmCol, sourceCol, sourceKey) {
  const existing = await loadWatermark(wmCol, sourceKey);
  if (existing?.id) {
    log('watermark_resume', {
      origin: sourceKey,
      ts: existing.ts ? existing.ts.toISOString() : null,
      id: existing.id,
    });
    return existing;
  }
  const latest = await sourceCol
    .find({})
    .sort({ updatedAt: -1, _id: -1 })
    .project({ updatedAt: 1, createdAt: 1 })
    .limit(1)
    .toArray();
  const wm = latest[0]
    ? { ts: docTs(latest[0]), id: String(latest[0]._id) }
    : { ts: new Date(), id: '0'.repeat(24) };
  await saveWatermark(wmCol, sourceKey, wm);
  log('watermark_init', { origin: sourceKey, ts: wm.ts.toISOString(), id: wm.id });
  return wm;
}

async function upsertTcd(tcd, row) {
  const result = await tcd.updateOne(
    { tenantDbName: row.tenantDbName, dedupeKey: row.dedupeKey },
    { $set: row },
    { upsert: true },
  );
  if (result.upsertedCount) return 'upserted';
  if (result.modifiedCount) return 'modified';
  return 'skipped';
}

async function removeTcd(tcd, { tenantDbName, origin, sourceId }) {
  const res = await tcd.deleteMany({ tenantDbName, origin, sourceId });
  return res.deletedCount || 0;
}

async function jobTitleMap(jobsCol, jobIds) {
  const ids = [...new Set(jobIds.map(str).filter(Boolean))];
  if (!ids.length || !jobsCol) return new Map();
  const oids = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const query = oids.length
    ? { $or: [{ id: { $in: ids } }, { _id: { $in: oids } }] }
    : { id: { $in: ids } };
  const rows = await jobsCol.find(query).project({ id: 1, title: 1 }).toArray();
  const map = new Map();
  for (const row of rows) {
    const key = str(row.id || row._id);
    if (key) map.set(key, str(row.title));
  }
  return map;
}

async function stageMap(pipeCol, candidateIds) {
  const ids = [...new Set(candidateIds.map(str).filter(Boolean))];
  if (!ids.length || !pipeCol) return new Map();
  const rows = await pipeCol
    .find({ candidateId: { $in: ids } })
    .project({ candidateId: 1, stage: 1, updatedAt: 1 })
    .sort({ updatedAt: -1 })
    .toArray();
  const map = new Map();
  for (const row of rows) {
    const id = str(row.candidateId);
    if (!id || map.has(id)) continue;
    const stage = str(row.stage?.name || row.stage?.Name || (typeof row.stage === 'string' ? row.stage : ''));
    if (stage) map.set(id, stage);
  }
  return map;
}

const tenantMeta = new Map();
async function metaFor(tenantDb, name) {
  if (tenantMeta.has(name)) return tenantMeta.get(name);
  const names = await tenantDb.listCollections().toArray();
  const meta = {
    hasJobs: names.some((c) => c.name === 'jobs'),
    hasPipe: names.some((c) => c.name === 'pipeline_entries'),
    hasApps: names.some((c) => c.name === 'applications'),
  };
  tenantMeta.set(name, meta);
  return meta;
}

async function extraJobIdsByCandidate(tenantDb, meta, docs) {
  const ids = docs.map((d) => str(d.id || d._id)).filter(Boolean);
  const map = new Map();
  const add = (candidateId, jobId) => {
    const cid = str(candidateId);
    const jid = str(jobId);
    if (!cid || !jid) return;
    const cur = map.get(cid) || [];
    cur.push(jid);
    map.set(cid, cur);
  };
  if (meta.hasPipe && ids.length) {
    const rows = await tenantDb
      .collection('pipeline_entries')
      .find({ candidateId: { $in: ids } })
      .project({ candidateId: 1, jobId: 1 })
      .toArray();
    for (const row of rows) add(row.candidateId, row.jobId);
  }
  if (meta.hasApps && ids.length) {
    const rows = await tenantDb
      .collection('applications')
      .find({ candidateId: { $in: ids } })
      .project({ candidateId: 1, jobId: 1 })
      .toArray();
    for (const row of rows) add(row.candidateId, row.jobId);
  }
  return map;
}

async function enrichTenantDocs(tenantDb, name, docs) {
  const meta = await metaFor(tenantDb, name);
  const jobIds = docs.flatMap((d) => (Array.isArray(d.assignedJobs) ? d.assignedJobs : []));
  const titles = meta.hasJobs ? await jobTitleMap(tenantDb.collection('jobs'), jobIds) : new Map();
  const ids = docs.map((d) => str(d.id || d._id));
  const stages = meta.hasPipe ? await stageMap(tenantDb.collection('pipeline_entries'), ids) : new Map();
  const extraJobs = await extraJobIdsByCandidate(tenantDb, meta, docs);
  return { titles, stages, extraJobs };
}

async function listTenantDbs(hqClient, hq) {
  const FALLBACK = [
    'adm03',
    'ass02',
    'ass03',
    'ass04',
    'dev02',
    'gho01',
    'inf01',
    'kau01',
    'saa01',
    'sac01',
    'sdu01',
    'sof01',
    'tes01',
  ];
  let names = FALLBACK.slice();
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
  const withCandidates = [];
  for (const name of names.sort()) {
    const cols = await hqClient.db(name).listCollections({ name: 'candidates' }).toArray();
    if (cols.length) withCandidates.push(name);
  }
  return withCandidates;
}

async function processTenant({ tcd, wmCol, tenantDb, tenantDbName, watermark }) {
  const col = tenantDb.collection('candidates');
  const docs = await col.find(watermarkFilter(watermark)).sort({ updatedAt: 1, _id: 1 }).limit(BATCH_SIZE).toArray();
  let upserted = 0;
  let modified = 0;
  let skipped = 0;
  let removed = 0;
  let errors = 0;
  let nextWm = watermark;
  const ids = [];
  if (!docs.length) {
    return { processed: 0, upserted, modified, skipped, removed, errors, watermark: nextWm, ids };
  }
  const { titles, stages, extraJobs } = await enrichTenantDocs(tenantDb, tenantDbName, docs);
  for (const doc of docs) {
    try {
      const sourceId = str(doc.id || doc._id);
      ids.push(sourceId);
      nextWm = { ts: docTs(doc), id: String(doc._id) };
      if (doc.isDeleted) {
        removed += await removeTcd(tcd, { tenantDbName, origin: 'tenant', sourceId });
        continue;
      }
      const jobIdsRow = (Array.isArray(doc.assignedJobs) ? doc.assignedJobs : []).map(str).filter(Boolean);
      const mapped = toTcdUpsert(doc, 'tenant', {
        tenantDbName,
        sourceId,
        jobIds: extraJobs.get(sourceId) || [],
        assignedJobTitles: jobIdsRow.map((id) => titles.get(id)).filter(Boolean),
        stage: stages.get(sourceId) || doc.stage,
      });
      const outcome = await upsertTcd(tcd, mapped);
      if (outcome === 'upserted') upserted += 1;
      else if (outcome === 'modified') modified += 1;
      else skipped += 1;
      const shadowed = await tcd.deleteMany({ tenantDbName, origin: 'common', sourceId });
      removed += shadowed.deletedCount || 0;
    } catch (error) {
      errors += 1;
      log('row_error', {
        origin: `tenant:${tenantDbName}`,
        id: String(doc._id),
        message: String(error?.message || error),
      });
    }
  }
  await saveWatermark(wmCol, `tenant:${tenantDbName}`, nextWm);
  return { processed: docs.length, upserted, modified, skipped, removed, errors, watermark: nextWm, ids };
}

async function processCommon({ tcd, wmCol, commonCol, tenantNames, watermark }) {
  const docs = await commonCol.find(watermarkFilter(watermark)).sort({ updatedAt: 1, _id: 1 }).limit(BATCH_SIZE).toArray();
  let upserted = 0;
  let modified = 0;
  let skipped = 0;
  let removed = 0;
  let errors = 0;
  let nextWm = watermark;
  for (const doc of docs) {
    try {
      const sourceId = str(doc.candidateId || doc.id || doc._id);
      nextWm = { ts: docTs(doc), id: String(doc._id) };
      for (const tenantDbName of tenantNames) {
        if (doc.isDeleted) {
          removed += await removeTcd(tcd, { tenantDbName, origin: 'common', sourceId });
          continue;
        }
        const hasTenant = await tcd.findOne(
          { tenantDbName, origin: 'tenant', sourceId },
          { projection: { _id: 1 } },
        );
        if (hasTenant) {
          skipped += 1;
          continue;
        }
        const mapped = toTcdUpsert(doc, 'common', { tenantDbName, sourceId });
        const outcome = await upsertTcd(tcd, mapped);
        if (outcome === 'upserted') upserted += 1;
        else if (outcome === 'modified') modified += 1;
        else skipped += 1;
      }
    } catch (error) {
      errors += 1;
      log('row_error', { origin: 'common', id: String(doc._id), message: String(error?.message || error) });
    }
  }
  if (docs.length) await saveWatermark(wmCol, 'common', nextWm);
  return { processed: docs.length, upserted, modified, skipped, removed, errors, watermark: nextWm };
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const commonUrl = str(process.env.CANDIDATE_COMMON_DATABASE_URL);
  if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  assertLive('HEADQUARTERS_DATABASE_URL', hqUrl);
  if (commonUrl) assertLive('CANDIDATE_COMMON_DATABASE_URL', commonUrl);
  if (dbFromUrl(hqUrl, 'headquarters') !== 'headquarters') {
    throw new Error('HQ db must be headquarters');
  }

  const hqClient = new MongoClient(hqUrl);
  await hqClient.connect();
  const hq = hqClient.db('headquarters');
  const tcd = hq.collection(TCD_COLLECTION);
  const wmCol = hq.collection(WM_COLLECTION);

  let commonClient = null;
  let commonCol = null;
  if (commonUrl) {
    commonClient = new MongoClient(commonUrl);
    await commonClient.connect();
    commonCol = commonClient.db(dbFromUrl(commonUrl, 'candidatecommon')).collection('candidate_commons');
  }

  const tenantNames = await listTenantDbs(hqClient, hq);
  const [tcdCount, gciCount, commons] = await Promise.all([
    tcd.countDocuments(),
    hq.collection('global_candidate_index').countDocuments(),
    commonCol ? commonCol.countDocuments() : Promise.resolve(0),
  ]);
  if (tcdCount < 1000) {
    throw new Error(`refusing: TCD count ${tcdCount} looks empty/un-backfilled`);
  }
  if (commons && commons < 2000) {
    throw new Error(`refusing: candidate_commons=${commons} looks like testing dump`);
  }

  log('start', {
    poll_ms: POLL_MS,
    batch: BATCH_SIZE,
    tenants: tenantNames,
    tcd: tcdCount,
    gci: gciCount,
    commons,
    TCD_ENABLED: process.env.TCD_ENABLED || '(unset)',
    hq_host: hostFromUrl(hqUrl),
  });

  const tenantWm = {};
  for (const name of tenantNames) {
    tenantWm[name] = await initWatermark(wmCol, hqClient.db(name).collection('candidates'), `tenant:${name}`);
  }
  let commonWm = commonCol ? await initWatermark(wmCol, commonCol, 'common') : null;

  let batch = 0;
  const shutdown = async () => {
    log('stop', { batch });
    await hqClient.close();
    if (commonClient) await commonClient.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  while (true) {
    batch += 1;
    let processed = 0;
    let upserted = 0;
    let modified = 0;
    let skipped = 0;
    let removed = 0;
    let errors = 0;
    const perTenant = {};
    for (const name of tenantNames) {
      const result = await processTenant({
        tcd,
        wmCol,
        tenantDb: hqClient.db(name),
        tenantDbName: name,
        watermark: tenantWm[name],
      });
      tenantWm[name] = result.watermark;
      processed += result.processed;
      upserted += result.upserted;
      modified += result.modified;
      skipped += result.skipped;
      removed += result.removed;
      errors += result.errors;
      if (result.processed) {
        perTenant[name] = {
          n: result.processed,
          ids: (result.ids || []).slice(0, 20),
        };
      }
    }
    if (commonCol && commonWm) {
      const commonResult = await processCommon({
        tcd,
        wmCol,
        commonCol,
        tenantNames,
        watermark: commonWm,
      });
      commonWm = commonResult.watermark;
      processed += commonResult.processed;
      upserted += commonResult.upserted;
      modified += commonResult.modified;
      skipped += commonResult.skipped;
      removed += commonResult.removed;
      errors += commonResult.errors;
      if (commonResult.processed) perTenant.common = commonResult.processed;
    }
    if (processed || errors) {
      log('batch', {
        batch,
        processed,
        upserts: upserted,
        modified,
        skips: skipped,
        removed,
        errors,
        perTenant,
      });
    } else if (batch === 1 || batch % 30 === 0) {
      log('idle', { batch, tenants: tenantNames.length });
    }
    if (errors) log('batch_errors', { batch, errors });
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((error) => {
  log('fatal', { message: String(error?.stack || error?.message || error) });
  process.exit(1);
});
