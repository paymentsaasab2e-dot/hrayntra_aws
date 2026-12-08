#!/usr/bin/env node
/**
 * Phase 2 — backfill GCI from portal + candidatecommon only.
 * Writes headquarters.global_candidate_index. Never writes source DBs.
 *
 * ALWAYS run from the LIVE backendphase2 container (not backendphase2-testing).
 * Testing Compose names its Mongo service `mongodb` (container mongodb-testing).
 * That hostname shadows live 27017. Live container DNS is the safe resolver.
 *
 *   docker cp scripts/backfill-global-candidate-index.mjs backendphase2:/app/scripts/
 *   docker exec -w /app backendphase2 node scripts/backfill-global-candidate-index.mjs --batch-size=200 --throttle-ms=50
 *
 * Env: HEADQUARTERS_DATABASE_URL, JOB_PORTAL_DATABASE_URL or DATABASE_URL,
 *      CANDIDATE_COMMON_DATABASE_URL.
 *
 * Rows with personId upsert on { personId } so gci_personId_unique holds.
 * Common first, then portal (portal wins on the same person).
 */
import { MongoClient, ObjectId } from 'mongodb';

function argValue(flag, fallback) {
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) ? n : fallback;
}

const BATCH_SIZE = Math.max(1, argValue('--batch-size', 200));
const THROTTLE_MS = Math.max(0, argValue('--throttle-ms', 50));
const EXPECT_COMMON = 2795;
const EXPECT_PORTAL = 2853;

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

function hostFromUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function assertLiveMongoUrl(label, url) {
  const host = hostFromUrl(url);
  if (host !== 'mongodb') {
    throw new Error(`${label} host is '${host}', expected mongodb (live DNS)`);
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

function collapseBatch(docs, origin) {
  const byPerson = new Map();
  const noPerson = [];
  for (const doc of docs) {
    const mapped = toGciUpsert(doc, origin);
    if (!mapped.sourceId) continue;
    if (mapped.personId) {
      byPerson.set(mapped.personId, mapped);
    } else {
      noPerson.push(mapped);
    }
  }
  return [...byPerson.values(), ...noPerson];
}

async function upsertBatch(gci, docs, origin) {
  const mapped = collapseBatch(docs, origin);
  if (!mapped.length) return { upserted: 0, modified: 0, skipped: docs.length };
  const skipped = docs.length - mapped.length;
  const ops = mapped.map((row) => {
    const filter = row.personId ? { personId: row.personId } : { dedupeKey: row.dedupeKey };
    return {
      updateOne: {
        filter,
        update: { $set: row },
        upsert: true,
      },
    };
  });
  const result = await gci.bulkWrite(ops, { ordered: false });
  return {
    upserted: result.upsertedCount || 0,
    modified: result.modifiedCount || 0,
    skipped,
  };
}

async function hydrateSample(gci, portalCol, commonCol) {
  const samples = await gci.aggregate([{ $sample: { size: 5 } }]).toArray();
  const results = [];
  for (const row of samples) {
    let source = null;
    let how = '';
    if (row.origin === 'portal') {
      try {
        source = await portalCol.findOne({ _id: new ObjectId(row.sourceId) });
        how = 'candidates._id';
      } catch {
        source = null;
      }
    } else if (row.origin === 'common') {
      try {
        source = await commonCol.findOne({ candidateId: new ObjectId(row.sourceId) });
        how = 'candidate_commons.candidateId';
      } catch {
        source = null;
      }
      if (!source) {
        try {
          source = await commonCol.findOne({ _id: new ObjectId(row.sourceId) });
          how = 'candidate_commons._id';
        } catch {
          source = null;
        }
      }
    }
    const emailMatch = source
      ? str(source.email).toLowerCase() === str(row.email).toLowerCase()
      : false;
    const nameMatch = source
      ? [str(source.firstName), str(source.lastName)].filter(Boolean).join(' ').trim() === str(row.name)
        || str(source.email) === str(row.email)
      : false;
    results.push({
      origin: row.origin,
      sourceId: row.sourceId,
      personId: row.personId || '',
      found: Boolean(source),
      how,
      emailMatch,
      nameMatch,
    });
  }
  return results;
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const portalUrl = str(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL);
  const commonUrl = str(process.env.CANDIDATE_COMMON_DATABASE_URL) || (() => {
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

  assertLiveMongoUrl('HEADQUARTERS_DATABASE_URL', hqUrl);
  assertLiveMongoUrl('JOB_PORTAL_DATABASE_URL', portalUrl);
  assertLiveMongoUrl('CANDIDATE_COMMON_DATABASE_URL', commonUrl);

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

  console.log('=== GCI Phase 2 backfill (live) ===');
  console.log('batch', BATCH_SIZE, 'throttle_ms', THROTTLE_MS);
  console.log('gci_before', gciBefore);
  console.log('portal_candidates_not_deleted', portalCount);
  console.log('candidate_commons', commonCount);

  if (gciBefore !== 0) {
    console.error('refusing: GCI is not empty; expected 0');
    process.exit(1);
  }
  if (commonCount !== EXPECT_COMMON || portalCount !== EXPECT_PORTAL) {
    console.error(
      `refusing: source counts ${commonCount}/${portalCount} are not live ${EXPECT_COMMON}/${EXPECT_PORTAL}`,
    );
    process.exit(1);
  }

  let portalUpserted = 0;
  let portalModified = 0;
  let commonUpserted = 0;
  let commonModified = 0;

  console.log('--- origin=common (first) ---');
  for await (const batch of batchedCursor(commonCol, {}, BATCH_SIZE)) {
    const r = await upsertBatch(gci, batch, 'common');
    commonUpserted += r.upserted;
    commonModified += r.modified;
    console.log('common_batch', batch.length, 'upserted', r.upserted, 'modified', r.modified, 'skipped', r.skipped);
    await sleep(THROTTLE_MS);
  }

  console.log('--- origin=portal (wins on personId) ---');
  for await (const batch of batchedCursor(portalCol, portalFilter, BATCH_SIZE)) {
    const r = await upsertBatch(gci, batch, 'portal');
    portalUpserted += r.upserted;
    portalModified += r.modified;
    console.log('portal_batch', batch.length, 'upserted', r.upserted, 'modified', r.modified, 'skipped', r.skipped);
    await sleep(THROTTLE_MS);
  }

  const [
    gciAfter,
    portalAfter,
    commonAfter,
    byOrigin,
    dupPerson,
    personPresent,
    sample,
  ] = await Promise.all([
    gci.countDocuments(),
    portalCol.countDocuments(portalFilter),
    commonCol.countDocuments({}),
    gci.aggregate([{ $group: { _id: '$origin', n: { $sum: 1 } } }]).toArray(),
    gci.aggregate([
      { $match: { personId: { $exists: true, $nin: [null, ''] } } },
      { $group: { _id: '$personId', n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: 'dups' },
    ]).toArray(),
    gci.countDocuments({ personId: { $exists: true, $nin: [null, ''] } }),
    hydrateSample(gci, portalCol, commonCol),
  ]);

  const dupCount = dupPerson[0]?.dups || 0;
  console.log('=== result ===');
  console.log('gci_after', gciAfter);
  console.log('gci_by_origin', Object.fromEntries(byOrigin.map((r) => [r._id, r.n])));
  console.log('gci_with_personId', personPresent);
  console.log('gci_duplicate_personId_groups', dupCount);
  console.log('portal_upserted', portalUpserted, 'portal_modified', portalModified);
  console.log('common_upserted', commonUpserted, 'common_modified', commonModified);
  console.log('portal_count_after', portalAfter, 'delta', portalAfter - portalCount);
  console.log('common_count_after', commonAfter, 'delta', commonAfter - commonCount);
  console.log('hydrate_sample', JSON.stringify(sample));

  const sourcesUnchanged = portalAfter === EXPECT_PORTAL && commonAfter === EXPECT_COMMON;
  const hydrateOk = sample.length === 5 && sample.every((s) => s.found && (s.emailMatch || s.nameMatch));
  const uniqueOk = dupCount === 0;
  const gciOk = gciAfter > 0;
  if (gciOk && sourcesUnchanged && uniqueOk && hydrateOk) {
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
