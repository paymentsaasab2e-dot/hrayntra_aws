#!/usr/bin/env node
/**
 * TCD Phase 2 — backfill headquarters.tenant_candidate_directory.
 * Writes TCD only. Never writes tenant candidates, candidatecommon, or portal.
 *
 * ALWAYS run from LIVE backendphase2 (DNS mongodb → 27017):
 *   docker cp scripts/backfill-tenant-candidate-directory.mjs backendphase2:/tmp/
 *   docker exec -w /tmp backendphase2 node /tmp/backfill-tenant-candidate-directory.mjs --batch-size=800 --throttle-ms=50
 */
import { MongoClient, ObjectId } from 'mongodb';

function argValue(flag, fallback) {
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) ? n : fallback;
}

const BATCH_SIZE = Math.min(1000, Math.max(500, argValue('--batch-size', 800)));
const THROTTLE_MS = Math.max(0, argValue('--throttle-ms', 50));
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
function assertLiveMongoUrl(label, url) {
  const host = hostFromUrl(url);
  if (host !== 'mongodb') {
    throw new Error(`${label} host is '${host}', expected mongodb (live DNS)`);
  }
}
async function sleep(ms) {
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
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

function watermarkFilter(wm) {
  if (!wm?.id) return {};
  const oid = (() => {
    try {
      return new ObjectId(String(wm.id));
    } catch {
      return null;
    }
  })();
  if (!oid) return {};
  const ts = wm.ts ? new Date(wm.ts) : null;
  // Most live tenant candidates have no updatedAt (inf01: 23077 missing / 471 date).
  // A null watermark must keep reading remaining nulls by _id AND every dated row;
  // otherwise dated docs with a smaller _id than the last null row are skipped.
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
    $or: [{ updatedAt: { $gt: ts } }, { updatedAt: ts, _id: { $gt: oid } }],
  };
}

async function readBatch(col, wm, batchSize) {
  return col
    .find(watermarkFilter(wm))
    .sort({ updatedAt: 1, _id: 1 })
    .limit(batchSize)
    .toArray();
}

async function upsertTcdBatch(tcd, mapped) {
  if (!mapped.length) return { upserted: 0, modified: 0, matched: 0 };
  const ops = mapped.map((row) => ({
    updateOne: {
      filter: { tenantDbName: row.tenantDbName, dedupeKey: row.dedupeKey },
      update: {
        $set: row,
      },
      upsert: true,
    },
  }));
  const result = await tcd.bulkWrite(ops, { ordered: true });
  return {
    upserted: result.upsertedCount || 0,
    modified: result.modifiedCount || 0,
    matched: result.matchedCount || 0,
  };
}

async function jobTitleMap(jobsCol, jobIds) {
  const ids = [...new Set(jobIds.map(str).filter(Boolean))];
  if (!ids.length || !jobsCol) return new Map();
  const rows = await jobsCol
    .find({ $or: [{ id: { $in: ids } }, { _id: { $in: ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } }] })
    .project({ id: 1, title: 1 })
    .toArray();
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
    .project({ candidateId: 1, stage: 1, updatedAt: 1, createdAt: 1 })
    .sort({ updatedAt: -1 })
    .toArray();
  const map = new Map();
  for (const row of rows) {
    const id = str(row.candidateId);
    if (!id || map.has(id)) continue;
    const stage =
      str(row.stage?.name || row.stage?.Name || (typeof row.stage === 'string' ? row.stage : ''));
    if (stage) map.set(id, stage);
  }
  return map;
}

async function mapTenantBatch(tenantDb, docs, origin, extraBase) {
  const names = await tenantDb.listCollections().toArray();
  const hasJobs = names.some((c) => c.name === 'jobs');
  const hasPipe = names.some((c) => c.name === 'pipeline_entries');
  const jobIds = docs.flatMap((d) => (Array.isArray(d.assignedJobs) ? d.assignedJobs : []));
  const titles = hasJobs ? await jobTitleMap(tenantDb.collection('jobs'), jobIds) : new Map();
  const ids = docs.map((d) => str(d.id || d._id));
  const stages = hasPipe ? await stageMap(tenantDb.collection('pipeline_entries'), ids) : new Map();
  return docs.map((doc) => {
    const sourceId = str(doc.id || doc._id);
    const jobIdsRow = (Array.isArray(doc.assignedJobs) ? doc.assignedJobs : []).map(str).filter(Boolean);
    const assignedJobTitles = jobIdsRow.map((id) => titles.get(id)).filter(Boolean);
    return toTcdUpsert(doc, origin, {
      ...extraBase,
      sourceId,
      assignedJobTitles,
      stage: stages.get(sourceId) || doc.stage,
    });
  });
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const portalUrl = str(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL);
  const commonUrl = str(process.env.CANDIDATE_COMMON_DATABASE_URL);
  if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  assertLiveMongoUrl('HEADQUARTERS_DATABASE_URL', hqUrl);
  if (portalUrl) assertLiveMongoUrl('JOB_PORTAL_DATABASE_URL', portalUrl);
  if (commonUrl) assertLiveMongoUrl('CANDIDATE_COMMON_DATABASE_URL', commonUrl);
  if (str(process.env.TCD_ENABLED) === '1') {
    throw new Error('TCD_ENABLED is 1 — refusing Phase 2 (flag must stay off)');
  }

  const hqClient = new MongoClient(hqUrl);
  await hqClient.connect();
  const admin = hqClient.db().admin();
  const hq = hqClient.db('headquarters');
  if (hq.databaseName !== 'headquarters') throw new Error('refusing: not headquarters');
  const tcd = hq.collection('tenant_candidate_directory');
  const wmCol = hq.collection('tenant_candidate_directory_watermarks');

  const gciBefore = await hq.collection('global_candidate_index').countDocuments();
  const tcdBefore = await tcd.countDocuments();
  console.log('=== TCD Phase 2 backfill ===');
  console.log('batch', BATCH_SIZE, 'throttle_ms', THROTTLE_MS);
  console.log('hq_host', hostFromUrl(hqUrl));
  console.log('gci_before', gciBefore);
  console.log('tcd_before', tcdBefore);
  console.log('TCD_ENABLED', process.env.TCD_ENABLED || '(unset)');

  const FALLBACK_TENANTS = [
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
  let tenantDbs;
  try {
    const dbList = await admin.listDatabases();
    tenantDbs = dbList.databases
      .map((d) => d.name)
      .filter((n) => n && !SKIP_DBS.has(n) && !n.includes('|'))
      .sort();
  } catch (err) {
    console.warn('listDatabases_failed', String(err?.message || err));
    tenantDbs = FALLBACK_TENANTS;
  }
  try {
    const hqTenantNames = (
      await hq
        .collection('tenants')
        .find({}, { projection: { tenantDbName: 1, dbName: 1 } })
        .toArray()
    )
      .map((t) => str(t.tenantDbName || t.dbName))
      .filter((n) => n && !SKIP_DBS.has(n) && !n.includes('|'));
    tenantDbs = [...new Set([...tenantDbs, ...hqTenantNames])].sort();
  } catch (err) {
    console.warn('hq_tenants_list_failed', String(err?.message || err));
  }
  console.log('tenant_dbs', tenantDbs.join(','));

  const sourceCounts = {};
  const tenantVisible = {};
  const perTenantTcd = {};
  let batchNo = 0;
  let totalUpserts = 0;
  let totalModified = 0;
  let totalProcessed = 0;
  let totalSkipped = 0;

  async function runSource({ key, col, origin, tenantDbName, tenantDb, extraFilter = {} }) {
    const wmKey = `${origin}:${tenantDbName}`;
    let wmDoc = await wmCol.findOne({ _id: wmKey });
    let wm = wmDoc?.watermark || null;
    for (;;) {
      const docs = await readBatch(col, wm, BATCH_SIZE);
      if (!docs.length) break;
      batchNo += 1;
      let mapped;
      try {
        mapped = tenantDb
          ? await mapTenantBatch(tenantDb, docs, origin, { tenantDbName })
          : docs.map((doc) =>
              toTcdUpsert(doc, origin, {
                tenantDbName,
                sourceId: str(doc.candidateId || doc.id || doc._id),
              }),
            );
        let skipped = 0;
        if (extraFilter.skipSourceIds) {
          const before = mapped.length;
          mapped = mapped.filter((row) => !extraFilter.skipSourceIds.has(row.sourceId));
          skipped = before - mapped.length;
          totalSkipped += skipped;
        }
        const result = await upsertTcdBatch(tcd, mapped);
        totalUpserts += result.upserted;
        totalModified += result.modified;
        totalProcessed += docs.length;
        const last = docs[docs.length - 1];
        wm = { ts: last.updatedAt || null, id: String(last._id) };
        await wmCol.updateOne(
          { _id: wmKey },
          { $set: { watermark: wm, origin, tenantDbName, updatedAt: new Date(), batch: batchNo } },
          { upsert: true },
        );
        const running = await tcd.countDocuments({ tenantDbName });
        perTenantTcd[tenantDbName] = running;
        console.log(
          JSON.stringify({
            batch: batchNo,
            key,
            tenantDbName,
            origin,
            processed: docs.length,
            upserts: result.upserted,
            modified: result.modified,
            skips: skipped,
            errors: 0,
            tcd_tenant: running,
          }),
        );
      } catch (err) {
        console.error(
          JSON.stringify({
            batch: batchNo,
            key,
            tenantDbName,
            origin,
            errors: 1,
            error: String(err?.message || err),
          }),
        );
        throw err;
      }
      await sleep(THROTTLE_MS);
    }
  }

  const mongo = hqClient;
  for (const name of tenantDbs) {
    const tenantDb = mongo.db(name);
    const cols = await tenantDb.listCollections({ name: 'candidates' }).toArray();
    if (!cols.length) {
      console.log('skip_no_candidates', name);
      continue;
    }
    const cand = tenantDb.collection('candidates');
    const total = await cand.countDocuments();
    const visible = await cand.countDocuments({ isDeleted: { $ne: true } });
    sourceCounts[name] = total;
    tenantVisible[name] = visible;
    console.log('--- tenant', name, 'candidates', total, 'visible', visible, '---');
    await runSource({ key: `tenant:${name}`, col: cand, origin: 'tenant', tenantDbName: name, tenantDb });
    await catchUpMissingTenant(tenantDb, name, cand);
    await dropCommonShadowedByTenant(name);
  }

  async function catchUpMissingTenant(tenantDb, name, cand) {
    const have = new Set(await tcd.distinct('sourceId', { tenantDbName: name, origin: 'tenant' }));
    let missingDocs = [];
    const cursor = cand.find({}, { projection: { _id: 1, id: 1 } });
    for await (const d of cursor) {
      const sid = str(d.id || d._id);
      if (sid && !have.has(sid)) missingDocs.push(d._id);
    }
    if (!missingDocs.length) {
      console.log('catchup_none', name);
      return;
    }
    console.log('catchup_missing', name, missingDocs.length);
    for (let i = 0; i < missingDocs.length; i += BATCH_SIZE) {
      const slice = missingDocs.slice(i, i + BATCH_SIZE);
      const docs = await cand.find({ _id: { $in: slice } }).toArray();
      batchNo += 1;
      try {
        const mapped = await mapTenantBatch(tenantDb, docs, 'tenant', { tenantDbName: name });
        const result = await upsertTcdBatch(tcd, mapped);
        totalUpserts += result.upserted;
        totalModified += result.modified;
        totalProcessed += docs.length;
        const running = await tcd.countDocuments({ tenantDbName: name });
        perTenantTcd[name] = running;
        console.log(
          JSON.stringify({
            batch: batchNo,
            key: `catchup:${name}`,
            tenantDbName: name,
            origin: 'tenant',
            processed: docs.length,
            upserts: result.upserted,
            modified: result.modified,
            skips: 0,
            errors: 0,
            tcd_tenant: running,
          }),
        );
      } catch (err) {
        console.error(
          JSON.stringify({
            batch: batchNo,
            key: `catchup:${name}`,
            tenantDbName: name,
            origin: 'tenant',
            errors: 1,
            error: String(err?.message || err),
          }),
        );
        throw err;
      }
      await sleep(THROTTLE_MS);
    }
  }

  async function dropCommonShadowedByTenant(name) {
    const ids = await tcd.distinct('sourceId', { tenantDbName: name, origin: 'tenant' });
    if (!ids.length) return;
    const res = await tcd.deleteMany({ tenantDbName: name, origin: 'common', sourceId: { $in: ids } });
    if (res.deletedCount) {
      console.log('drop_common_shadowed', name, res.deletedCount);
    }
  }

  let commonCount = 0;
  let portalCount = 0;
  let commonExtras = 0;
  let portalExtras = 0;
  if (commonUrl) {
    const commonClient = new MongoClient(commonUrl);
    await commonClient.connect();
    const commonCol = commonClient.db(dbFromUrl(commonUrl, 'candidatecommon')).collection('candidate_commons');
    commonCount = await commonCol.countDocuments();
    console.log('--- origin=common extras, source', commonCount, '---');
    for (const name of Object.keys(sourceCounts)) {
      const existing = new Set(
        await tcd.distinct('sourceId', { tenantDbName: name, origin: 'tenant' }),
      );
      const skipBefore = totalSkipped;
      await runSource({
        key: `common:${name}`,
        col: commonCol,
        origin: 'common',
        tenantDbName: name,
        extraFilter: { skipSourceIds: existing },
      });
      const after = await tcd.countDocuments({ tenantDbName: name, origin: 'common' });
      commonExtras += after;
      console.log('common_extras_tenant', name, after, 'skipped_already_in_tenant', totalSkipped - skipBefore);
    }
    await commonClient.close();
  }

  if (portalUrl) {
    const portalClient = new MongoClient(portalUrl);
    await portalClient.connect();
    const portalCol = portalClient.db(dbFromUrl(portalUrl, 'jobportal_phase2')).collection('candidates');
    portalCount = await portalCol.countDocuments();
    console.log(
      '--- origin=portal extras SKIP (CANDIDATE_LIST_LIVE_PORTAL_MERGE off; portal not copied into tenant TCD) source',
      portalCount,
      '---',
    );
    await portalClient.close();
  }

  const [
    tcdAfter,
    distinctPairs,
    dups,
    gciAfter,
    inf01After,
    commonAfter,
    portalAfter,
    byOrigin,
    byTenant,
    sample,
  ] = await Promise.all([
    tcd.countDocuments(),
    tcd
      .aggregate([{ $group: { _id: { t: '$tenantDbName', d: '$dedupeKey' } } }, { $count: 'n' }])
      .toArray(),
    tcd
      .aggregate([
        { $group: { _id: { t: '$tenantDbName', d: '$dedupeKey' }, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
        { $count: 'dups' },
      ])
      .toArray(),
    hq.collection('global_candidate_index').countDocuments(),
    mongo.db('inf01').collection('candidates').countDocuments(),
    mongo.db('candidatecommon').collection('candidate_commons').countDocuments(),
    mongo.db('jobportal_phase2').collection('candidates').countDocuments(),
    tcd.aggregate([{ $group: { _id: '$origin', n: { $sum: 1 } } }]).toArray(),
    tcd.aggregate([{ $group: { _id: '$tenantDbName', n: { $sum: 1 } } }]).toArray(),
    tcd.aggregate([{ $match: { origin: 'tenant' } }, { $sample: { size: 25 } }]).toArray(),
  ]);

  const sampleResults = [];
  let sampleFail = 0;
  for (const row of sample) {
    const tenantDb = mongo.db(row.tenantDbName);
    let source = await tenantDb.collection('candidates').findOne({ id: row.sourceId });
    if (!source && ObjectId.isValid(row.sourceId)) {
      source = await tenantDb.collection('candidates').findOne({ _id: new ObjectId(row.sourceId) });
    }
    const srcName = source
      ? [str(source.firstName), str(source.lastName)].filter(Boolean).join(' ').trim() || str(source.email)
      : '';
    const nameMatch = str(row.name) === srcName || str(row.email).toLowerCase() === str(source?.email).toLowerCase();
    const emailMatch = str(row.email).toLowerCase() === str(source?.email).toLowerCase();
    const stageMatch = !row.stage || !source?.stage || str(row.stage) === str(source.stage);
    const ok = Boolean(source) && (nameMatch || emailMatch);
    if (!ok) sampleFail += 1;
    sampleResults.push({
      tenantDbName: row.tenantDbName,
      sourceId: row.sourceId,
      found: Boolean(source),
      nameMatch,
      emailMatch,
      stageMatch,
    });
  }

  const tenantVisibleSum = Object.values(tenantVisible).reduce((a, b) => a + b, 0);
  const tenantAllSum = Object.values(sourceCounts).reduce((a, b) => a + b, 0);
  const originMap = Object.fromEntries(byOrigin.map((r) => [r._id, r.n]));
  const tenantMap = Object.fromEntries(byTenant.map((r) => [r._id, r.n]));
  const dupCount = dups[0]?.dups || 0;
  const distinctN = distinctPairs[0]?.n || 0;

  console.log('=== result ===');
  console.log('processed', totalProcessed, 'upserts', totalUpserts, 'modified', totalModified, 'skips', totalSkipped);
  console.log('tcd_after', tcdAfter, 'distinct_tenant_dedupe', distinctN, 'dup_groups', dupCount);
  console.log('tcd_by_origin', originMap);
  console.log('tcd_by_tenant', tenantMap);
  console.log('tenant_source_all', sourceCounts, 'sum', tenantAllSum);
  console.log('tenant_source_visible', tenantVisible, 'sum', tenantVisibleSum);
  console.log('common_extras', originMap.common || 0, 'portal_extras', originMap.portal || 0);
  console.log('inf01_after', inf01After, 'commons_after', commonAfter, 'portal_after', portalAfter);
  console.log('gci_after', gciAfter);
  console.log('sample25_fail', sampleFail, JSON.stringify(sampleResults));

  const sourcesUntouched =
    inf01After === sourceCounts.inf01 &&
    commonAfter === commonCount &&
    portalAfter === portalCount;
  // Phase 0 drill baseline was inf01 23547 / commons 2806 / portal 2865.
  // Portal may already be 2866 from soak; we only fail if WE changed sources.
  const uniqueOk = dupCount === 0 && distinctN === tcdAfter;
  const tenantOk = (originMap.tenant || 0) === tenantAllSum;
  const sampleOk = sample.length === 25 && sampleFail === 0;
  const gciOk = gciAfter === gciBefore || Math.abs(gciAfter - gciBefore) <= 20;

  if (uniqueOk && tenantOk && sourcesUntouched && sampleOk && gciOk) {
    console.log('VERDICT: PASS');
  } else {
    console.log('VERDICT: FAIL', { uniqueOk, tenantOk, sourcesUntouched, sampleOk, gciOk });
    process.exitCode = 1;
  }

  await hqClient.close();
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
