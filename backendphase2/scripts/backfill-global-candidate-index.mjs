#!/usr/bin/env node
/**
 * Phase 2 — backfill GCI from portal + candidatecommon only.
 * Writes headquarters.global_candidate_index. Never writes source DBs.
 *
 *   node scripts/backfill-global-candidate-index.mjs --batch-size=200 --throttle-ms=50
 *
 * Env: HEADQUARTERS_DATABASE_URL, JOB_PORTAL_DATABASE_URL or DATABASE_URL,
 *      CANDIDATE_COMMON_DATABASE_URL (optional; derived from DATABASE_URL).
 */
import { MongoClient } from 'mongodb';

function argValue(flag, fallback) {
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) ? n : fallback;
}

const BATCH_SIZE = Math.max(1, argValue('--batch-size', 200));
const THROTTLE_MS = Math.max(0, argValue('--throttle-ms', 50));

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

function toGciUpsert(doc, origin, extra = {}) {
  const tenantDbName = str(extra.tenantDbName || doc.tenantDbName);
  const sourceId = str(extra.sourceId || doc.candidateId || doc.id || doc._id);
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  const syncedAt = asDate(doc.syncedAt);
  const sortAt = updatedAt || createdAt || syncedAt || new Date(0);
  const email = str(doc.email || extra.profileEmail);
  const firstName = str(doc.firstName);
  const lastName = str(doc.lastName);
  const out = {
    dedupeKey: `${origin}:${tenantDbName}:${sourceId}`,
    emailNormalized: normalizeEmail(email),
    firstName,
    lastName,
    name: [firstName, lastName].filter(Boolean).join(' ').trim() || email || '—',
    email,
    phone: str(doc.phone || doc.phoneNumber),
    title: str(doc.currentTitle || doc.designation),
    location: str(doc.location || doc.city),
    status: str(doc.status || doc.recruiterStatus || doc.stage) || 'NEW',
    source: str(doc.source) || origin,
    stage: str(doc.stage),
    origin,
    sourceId,
    tenantDbName,
    kycVerified: Boolean(extra.kycVerified ?? doc.kycVerified),
    isInterviewer: Boolean(extra.isInterviewer ?? doc.isInterviewer),
    visibility: 1,
    sortAt,
    updatedAt,
    createdAt,
    syncedAt,
    gciUpdatedAt: new Date(),
  };
  const personId = str(doc.personId);
  if (personId) out.personId = personId;
  if (!out.emailNormalized) delete out.emailNormalized;
  return out;
}

function dbFromUrl(url, fallbackName) {
  try {
    const parsed = new URL(url);
    return parsed.pathname.replace(/^\//, '') || fallbackName;
  } catch {
    return fallbackName;
  }
}

async function* batchedCursor(collection, filter, batchSize) {
  const cursor = collection.find(filter).batchSize(batchSize);
  let batch = [];
  // eslint-disable-next-line no-restricted-syntax
  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length >= batchSize) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

async function sleep(ms) {
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
}

async function upsertBatch(gci, docs, origin) {
  if (!docs.length) return { upserted: 0, modified: 0, skipped: 0 };
  const ops = [];
  let skipped = 0;
  for (const doc of docs) {
    const mapped = toGciUpsert(doc, origin);
    if (!mapped.sourceId) {
      skipped += 1;
      continue;
    }
    const { dedupeKey, ...rest } = mapped;
    ops.push({
      updateOne: {
        filter: { dedupeKey },
        update: { $set: rest, $setOnInsert: { dedupeKey } },
        upsert: true,
      },
    });
  }
  if (!ops.length) return { upserted: 0, modified: 0, skipped };
  const result = await gci.bulkWrite(ops, { ordered: false });
  return {
    upserted: result.upsertedCount || 0,
    modified: result.modifiedCount || 0,
    skipped,
  };
}

async function main() {
  const hqUrl = String(process.env.HEADQUARTERS_DATABASE_URL || '').trim();
  const portalUrl = String(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  const commonUrl = String(process.env.CANDIDATE_COMMON_DATABASE_URL || '').trim() || (() => {
    try {
      const u = new URL(portalUrl);
      u.pathname = '/candidatecommon';
      return u.toString();
    } catch {
      return '';
    }
  })();

  if (!hqUrl || !portalUrl || !commonUrl) {
    console.error('Need HEADQUARTERS_DATABASE_URL + JOB_PORTAL_DATABASE_URL/DATABASE_URL + CANDIDATE_COMMON_DATABASE_URL');
    process.exit(1);
  }

  const hqName = dbFromUrl(hqUrl, 'headquarters');
  if (hqName !== 'headquarters') {
    console.error(`refusing: HQ db is '${hqName}', expected headquarters`);
    process.exit(1);
  }

  const hqClient = new MongoClient(hqUrl);
  const portalClient = new MongoClient(portalUrl);
  const commonClient = new MongoClient(commonUrl);

  await Promise.all([hqClient.connect(), portalClient.connect(), commonClient.connect()]);

  const gci = hqClient.db(hqName).collection('global_candidate_index');
  const portalDb = portalClient.db(dbFromUrl(portalUrl, 'jobportal_phase2'));
  const commonDb = commonClient.db(dbFromUrl(commonUrl, 'candidatecommon'));
  const portalCol = portalDb.collection('candidates');
  const commonCol = commonDb.collection('candidate_commons');

  const portalFilter = { isDeleted: { $ne: true } };

  const [gciBefore, portalCount, commonCount] = await Promise.all([
    gci.countDocuments(),
    portalCol.countDocuments(portalFilter),
    commonCol.countDocuments({}),
  ]);

  console.log('=== GCI Phase 2 backfill ===');
  console.log('batch', BATCH_SIZE, 'throttle_ms', THROTTLE_MS);
  console.log('gci_before', gciBefore);
  console.log('portal_candidates_not_deleted', portalCount);
  console.log('candidate_commons', commonCount);

  let portalUpserted = 0;
  let portalModified = 0;
  let commonUpserted = 0;
  let commonModified = 0;

  console.log('--- origin=portal ---');
  for await (const batch of batchedCursor(portalCol, portalFilter, BATCH_SIZE)) {
    const r = await upsertBatch(gci, batch, 'portal');
    portalUpserted += r.upserted;
    portalModified += r.modified;
    console.log('portal_batch', batch.length, 'upserted', r.upserted, 'modified', r.modified, 'skipped', r.skipped);
    await sleep(THROTTLE_MS);
  }

  console.log('--- origin=common ---');
  for await (const batch of batchedCursor(commonCol, {}, BATCH_SIZE)) {
    const r = await upsertBatch(gci, batch, 'common');
    commonUpserted += r.upserted;
    commonModified += r.modified;
    console.log('common_batch', batch.length, 'upserted', r.upserted, 'modified', r.modified, 'skipped', r.skipped);
    await sleep(THROTTLE_MS);
  }

  const [gciAfter, portalAfter, commonAfter, byOrigin] = await Promise.all([
    gci.countDocuments(),
    portalCol.countDocuments(portalFilter),
    commonCol.countDocuments({}),
    gci.aggregate([{ $group: { _id: '$origin', n: { $sum: 1 } } }]).toArray(),
  ]);

  console.log('=== result ===');
  console.log('gci_after', gciAfter);
  console.log('gci_by_origin', Object.fromEntries(byOrigin.map((r) => [r._id, r.n])));
  console.log('portal_upserted', portalUpserted, 'portal_modified', portalModified);
  console.log('common_upserted', commonUpserted, 'common_modified', commonModified);
  console.log('portal_count_after', portalAfter, 'delta', portalAfter - portalCount);
  console.log('common_count_after', commonAfter, 'delta', commonAfter - commonCount);

  const sourcesUnchanged = portalAfter === portalCount && commonAfter === commonCount;
  const gciGrew = gciAfter > 0;
  if (gciGrew && sourcesUnchanged) {
    console.log('VERDICT: PASS');
  } else {
    console.log('VERDICT: FAIL');
    process.exitCode = 1;
  }

  await Promise.all([hqClient.close(), portalClient.close(), commonClient.close()]);
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
