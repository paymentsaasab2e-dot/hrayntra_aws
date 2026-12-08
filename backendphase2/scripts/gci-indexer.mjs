#!/usr/bin/env node
/**
 * Phase 3 — gci-indexer. Writes headquarters.global_candidate_index only.
 * Never writes portal / candidatecommon / tenant DBs. Never flips HQ_GCI_ENABLED.
 *
 * Run from LIVE backendphase2 image on live compose network (mongodb → 27017).
 * Do NOT run in backendphase2-testing (hostname mongodb was mongodb-testing).
 *
 * Polls portal + common on updatedAt watermark, ≤2s interval (SLO: GCI ≤5s).
 * Upsert by personId when present (same as Phase 2 backfill). Portal wins.
 */
import fs from 'fs';
import { MongoClient, ObjectId } from 'mongodb';

const BATCH_SIZE = Math.max(1, Number(process.env.GCI_INDEXER_BATCH || 500));
const POLL_MS = Math.max(500, Number(process.env.GCI_INDEXER_POLL_MS || 2000));
const LOG_PATH = process.env.GCI_INDEXER_LOG || '/var/log/gci/gci-indexer.log';
const WATERMARK_COLLECTION = 'global_candidate_index_watermarks';
const GCI_COLLECTION = 'global_candidate_index';

function str(value) {
  return String(value || '').trim();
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

function requirePathDir(filePath) {
  const i = filePath.lastIndexOf('/');
  return i > 0 ? filePath.slice(0, i) : '/tmp';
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

function toGciUpsert(doc, origin) {
  const sourceId = str(doc.candidateId || doc.id || doc._id);
  const updatedAt = asDate(doc.updatedAt);
  const createdAt = asDate(doc.createdAt);
  const syncedAt = asDate(doc.syncedAt);
  const sortAt = updatedAt || createdAt || syncedAt || new Date(0);
  const email = str(doc.email);
  const firstName = str(doc.firstName);
  const lastName = str(doc.lastName);
  const out = {
    dedupeKey: `${origin}::${sourceId}`,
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
    tenantDbName: '',
    kycVerified: Boolean(doc.kycVerified),
    isInterviewer: Boolean(doc.isInterviewer),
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
    return new URL(url).pathname.replace(/^\//, '') || fallbackName;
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

function assertLive(label, url) {
  const host = hostFromUrl(url);
  if (host !== 'mongodb') {
    throw new Error(`${label} host is '${host}', expected mongodb`);
  }
}

function toOid(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

function docTs(doc) {
  return asDate(doc.updatedAt) || asDate(doc.createdAt) || asDate(doc.syncedAt) || new Date(0);
}

async function loadWatermark(wmCol, sourceKey) {
  const row = await wmCol.findOne({ _id: sourceKey });
  if (!row?.watermark?.ts) return null;
  return {
    ts: asDate(row.watermark.ts) || new Date(0),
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

async function initWatermark(wmCol, sourceCol, sourceKey, extraFilter) {
  const existing = await loadWatermark(wmCol, sourceKey);
  if (existing) {
    log('watermark_resume', { origin: sourceKey, ts: existing.ts.toISOString(), id: existing.id });
    return existing;
  }
  const latest = await sourceCol
    .find(extraFilter)
    .sort({ updatedAt: -1, _id: -1 })
    .project({ updatedAt: 1, createdAt: 1, syncedAt: 1 })
    .limit(1)
    .toArray();
  const wm = latest[0]
    ? { ts: docTs(latest[0]), id: String(latest[0]._id) }
    : { ts: new Date(), id: '0'.repeat(24) };
  await saveWatermark(wmCol, sourceKey, wm);
  log('watermark_init', { origin: sourceKey, ts: wm.ts.toISOString(), id: wm.id });
  return wm;
}

async function upsertMapped(gci, mapped, origin) {
  if (!mapped.sourceId) return 'skipped';
  if (mapped.personId) {
    if (origin === 'common') {
      const existing = await gci.findOne({ personId: mapped.personId }, { projection: { origin: 1 } });
      if (existing?.origin === 'portal') return 'skipped';
    }
    const result = await gci.updateOne(
      { personId: mapped.personId },
      { $set: mapped },
      { upsert: true },
    );
    if (result.upsertedCount) return 'upserted';
    if (result.modifiedCount) return 'modified';
    return 'skipped';
  }
  const result = await gci.updateOne(
    { dedupeKey: mapped.dedupeKey },
    { $set: mapped },
    { upsert: true },
  );
  if (result.upsertedCount) return 'upserted';
  if (result.modifiedCount) return 'modified';
  return 'skipped';
}

async function processOrigin({ gci, wmCol, sourceCol, origin, extraFilter, watermark }) {
  const lastOid = toOid(watermark.id);
  const filter = {
    ...extraFilter,
    $or: [
      { updatedAt: { $gt: watermark.ts } },
      ...(lastOid ? [{ updatedAt: watermark.ts, _id: { $gt: lastOid } }] : []),
    ],
  };
  const docs = await sourceCol.find(filter).sort({ updatedAt: 1, _id: 1 }).limit(BATCH_SIZE).toArray();
  let upserted = 0;
  let modified = 0;
  let skipped = 0;
  let errors = 0;
  let nextWm = watermark;
  for (const doc of docs) {
    try {
      const mapped = toGciUpsert(doc, origin);
      const outcome = await upsertMapped(gci, mapped, origin);
      if (outcome === 'upserted') upserted += 1;
      else if (outcome === 'modified') modified += 1;
      else skipped += 1;
      nextWm = { ts: docTs(doc), id: String(doc._id) };
    } catch (error) {
      errors += 1;
      log('row_error', { origin, id: String(doc._id), message: String(error?.message || error) });
    }
  }
  if (docs.length) {
    await saveWatermark(wmCol, origin, nextWm);
  }
  return {
    processed: docs.length,
    upserted,
    modified,
    skipped,
    errors,
    watermark: nextWm,
  };
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const portalUrl = str(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL);
  const commonUrl = str(process.env.CANDIDATE_COMMON_DATABASE_URL);
  if (!hqUrl || !portalUrl || !commonUrl) {
    throw new Error('Need HEADQUARTERS_DATABASE_URL, JOB_PORTAL_DATABASE_URL/DATABASE_URL, CANDIDATE_COMMON_DATABASE_URL');
  }
  assertLive('HEADQUARTERS_DATABASE_URL', hqUrl);
  assertLive('JOB_PORTAL', portalUrl);
  assertLive('CANDIDATE_COMMON', commonUrl);
  if (dbFromUrl(hqUrl, 'headquarters') !== 'headquarters') {
    throw new Error('HQ db must be headquarters');
  }

  const hqClient = new MongoClient(hqUrl);
  const portalClient = new MongoClient(portalUrl);
  const commonClient = new MongoClient(commonUrl);
  await Promise.all([hqClient.connect(), portalClient.connect(), commonClient.connect()]);

  const gci = hqClient.db('headquarters').collection(GCI_COLLECTION);
  const wmCol = hqClient.db('headquarters').collection(WATERMARK_COLLECTION);
  const portalCol = portalClient.db(dbFromUrl(portalUrl, 'jobportal_phase2')).collection('candidates');
  const commonCol = commonClient.db(dbFromUrl(commonUrl, 'candidatecommon')).collection('candidate_commons');

  const [commons, portal, gciCount] = await Promise.all([
    commonCol.countDocuments({}),
    portalCol.countDocuments({ isDeleted: { $ne: true } }),
    gci.countDocuments(),
  ]);
  if (commons < 2000) {
    throw new Error(`refusing: candidate_commons=${commons} looks like testing dump`);
  }

  log('start', {
    poll_ms: POLL_MS,
    batch: BATCH_SIZE,
    commons,
    portal,
    gci: gciCount,
    HQ_GCI_ENABLED: process.env.HQ_GCI_ENABLED || '0',
  });

  const portalFilter = { isDeleted: { $ne: true } };
  let portalWm = await initWatermark(wmCol, portalCol, 'portal', portalFilter);
  let commonWm = await initWatermark(wmCol, commonCol, 'common', {});

  let batch = 0;
  const shutdown = async () => {
    log('stop', { batch });
    await Promise.all([hqClient.close(), portalClient.close(), commonClient.close()]);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  while (true) {
    batch += 1;
    const commonResult = await processOrigin({
      gci,
      wmCol,
      sourceCol: commonCol,
      origin: 'common',
      extraFilter: {},
      watermark: commonWm,
    });
    commonWm = commonResult.watermark;
    const portalResult = await processOrigin({
      gci,
      wmCol,
      sourceCol: portalCol,
      origin: 'portal',
      extraFilter: portalFilter,
      watermark: portalWm,
    });
    portalWm = portalResult.watermark;
    const errors = commonResult.errors + portalResult.errors;
    const processed = commonResult.processed + portalResult.processed;
    if (processed || errors) {
      log('batch', {
        batch,
        processed,
        upserts: commonResult.upserted + portalResult.upserted,
        modified: commonResult.modified + portalResult.modified,
        skips: commonResult.skipped + portalResult.skipped,
        errors,
        common_wm: { ts: commonWm.ts.toISOString(), id: commonWm.id },
        portal_wm: { ts: portalWm.ts.toISOString(), id: portalWm.id },
      });
    } else if (batch === 1 || batch % 30 === 0) {
      log('idle', {
        batch,
        common_wm: { ts: commonWm.ts.toISOString(), id: commonWm.id },
        portal_wm: { ts: portalWm.ts.toISOString(), id: portalWm.id },
      });
    }
    if (errors) log('batch_errors', { batch, errors });
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

main().catch((error) => {
  log('fatal', { message: String(error?.stack || error?.message || error) });
  process.exit(1);
});
