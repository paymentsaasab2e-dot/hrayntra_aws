#!/usr/bin/env node
/**
 * Re-stamp TCD visibilityKeys + jobIds from live sources. TCD writes only.
 * Does not touch GCI, tenant candidates, watermarks, live API, or mongodb.
 */
import { MongoClient, ObjectId } from 'mongodb';

const TCD = 'tenant_candidate_directory';
const BATCH = 500;

function str(value) {
  return String(value || '').trim();
}

function visKeys(doc, extraJobs = [], origin = 'tenant') {
  const assignedToId = str(doc.assignedToId) || null;
  const createdById = str(doc.createdById) || null;
  const orgUnitId = str(doc.orgUnitId) || null;
  const jobIds = [
    ...new Set(
      [
        ...(Array.isArray(doc.assignedJobs) ? doc.assignedJobs : []),
        ...extraJobs,
      ]
        .map(str)
        .filter(Boolean),
    ),
  ];
  return {
    jobIds,
    visibilityKeys: [
      ...new Set(
        [
          'all',
          assignedToId,
          assignedToId ? `mine:${assignedToId}` : null,
          createdById,
          ...(Array.isArray(doc.participantIds) ? doc.participantIds.map(str) : []),
          orgUnitId ? `org:${orgUnitId}` : null,
          ...jobIds.map((id) => `job:${id}`),
          str(origin).toLowerCase() === 'common' ? 'common' : 'crm',
        ].filter(Boolean),
      ),
    ],
  };
}

async function extraJobsFor(tenantDb, candidateIds) {
  const ids = candidateIds.map(str).filter(Boolean);
  const map = new Map();
  if (!ids.length) return map;
  const add = (cid, jid) => {
    const c = str(cid);
    const j = str(jid);
    if (!c || !j) return;
    const cur = map.get(c) || [];
    cur.push(j);
    map.set(c, cur);
  };
  const names = await tenantDb.listCollections().toArray();
  const has = (n) => names.some((c) => c.name === n);
  if (has('pipeline_entries')) {
    const rows = await tenantDb
      .collection('pipeline_entries')
      .find({ candidateId: { $in: ids } })
      .project({ candidateId: 1, jobId: 1 })
      .toArray();
    for (const row of rows) add(row.candidateId, row.jobId);
  }
  if (has('applications')) {
    const rows = await tenantDb
      .collection('applications')
      .find({ candidateId: { $in: ids } })
      .project({ candidateId: 1, jobId: 1 })
      .toArray();
    for (const row of rows) add(row.candidateId, row.jobId);
  }
  return map;
}

async function main() {
  const url = process.env.HEADQUARTERS_DATABASE_URL;
  if (!url) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  const host = new URL(url).hostname;
  if (host !== 'mongodb') throw new Error(`refusing host ${host}`);
  const client = new MongoClient(url);
  await client.connect();
  const hq = client.db('headquarters');
  const tcd = hq.collection(TCD);
  const gciBefore = await hq.collection('global_candidate_index').countDocuments();
  const tenants = await tcd.distinct('tenantDbName', { origin: 'tenant' });
  let updated = 0;
  let missing = 0;
  let scanned = 0;
  for (const tenant of tenants.sort()) {
    const tenantDb = client.db(tenant);
    const candCol = tenantDb.collection('candidates');
    const cursor = tcd.find({ tenantDbName: tenant, origin: 'tenant' }).project({
      _id: 1,
      sourceId: 1,
      visibilityKeys: 1,
      jobIds: 1,
    });
    let batch = [];
    const flush = async () => {
      if (!batch.length) return;
      const ids = batch.map((row) => str(row.sourceId));
      const oids = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
      const sources = await candCol
        .find({ $or: [{ id: { $in: ids } }, { _id: { $in: oids } }] })
        .toArray();
      const byId = new Map();
      for (const doc of sources) {
        byId.set(str(doc.id || doc._id), doc);
      }
      const extra = await extraJobsFor(tenantDb, ids);
      const ops = [];
      for (const row of batch) {
        scanned += 1;
        const src = byId.get(str(row.sourceId));
        if (!src) {
          missing += 1;
          continue;
        }
        const next = visKeys(src, extra.get(str(row.sourceId)) || []);
        ops.push({
          updateOne: {
            filter: { _id: row._id },
            update: { $set: { visibilityKeys: next.visibilityKeys, jobIds: next.jobIds, tcdUpdatedAt: new Date() } },
          },
        });
      }
      if (ops.length) {
        const res = await tcd.bulkWrite(ops, { ordered: false });
        updated += res.modifiedCount || 0;
      }
      batch = [];
    };
    for await (const row of cursor) {
      batch.push(row);
      if (batch.length >= BATCH) await flush();
    }
    await flush();
    console.log(JSON.stringify({ tenant, scanned, updated, missing }));
  }
  await tcd.createIndex(
    { tenantDbName: 1, visibility: 1, visibilityKeys: 1, sortAt: -1, _id: -1 },
    { name: 'tcd_list_visibility_keys', background: true },
  );
  const gciAfter = await hq.collection('global_candidate_index').countDocuments();
  const sample = await tcd.find({ tenantDbName: 'tes01', origin: 'tenant' }).project({
    sourceId: 1,
    visibilityKeys: 1,
    jobIds: 1,
  }).limit(8).toArray();
  console.log(JSON.stringify({
    scanned,
    updated,
    missing,
    gciBefore,
    gciAfter,
    tes01_sample: sample.map((r) => ({ id: r.sourceId, keys: r.visibilityKeys, jobs: r.jobIds })),
  }));
  if (gciAfter !== gciBefore) throw new Error('GCI count changed');
  await client.close();
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
