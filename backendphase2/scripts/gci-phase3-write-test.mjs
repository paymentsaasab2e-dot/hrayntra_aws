#!/usr/bin/env node
/**
 * Phase 3 live write test. Inserts one portal candidate, waits for GCI, deletes both.
 * Writes GCI + that one test source row only. Cleans up.
 */
import { MongoClient, ObjectId } from 'mongodb';
import { randomUUID } from 'crypto';

function str(v) {
  return String(v || '').trim();
}
function dbFromUrl(url, fallback) {
  try {
    return new URL(url).pathname.replace(/^\//, '') || fallback;
  } catch {
    return fallback;
  }
}

const MARKER = 'gci-phase3-test@hryantra.invalid';
const PERSON = `gci-phase3-${randomUUID()}`;

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  const portalUrl = str(process.env.JOB_PORTAL_DATABASE_URL || process.env.DATABASE_URL);
  const hq = new MongoClient(hqUrl);
  const portal = new MongoClient(portalUrl);
  await Promise.all([hq.connect(), portal.connect()]);
  const gci = hq.db('headquarters').collection('global_candidate_index');
  const cands = portal.db(dbFromUrl(portalUrl, 'jobportal_phase2')).collection('candidates');

  await cands.deleteMany({ email: MARKER });
  await gci.deleteMany({ email: MARKER });

  const now = new Date();
  const insertResult = await cands.insertOne({
    firstName: 'GCI',
    lastName: 'Phase3Test',
    email: MARKER,
    personId: PERSON,
    status: 'NEW',
    source: 'gci-phase3-test',
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  });
  const sourceId = String(insertResult.insertedId);
  const t0 = Date.now();
  let found = null;
  for (let i = 0; i < 50; i += 1) {
    found = await gci.findOne({ $or: [{ email: MARKER }, { personId: PERSON }, { sourceId }] });
    if (found) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const ms = Date.now() - t0;

  await cands.deleteOne({ _id: insertResult.insertedId });
  await gci.deleteMany({ $or: [{ email: MARKER }, { personId: PERSON }, { sourceId }] });

  const leftoverSrc = await cands.countDocuments({ email: MARKER });
  const leftoverGci = await gci.countDocuments({ $or: [{ email: MARKER }, { personId: PERSON }] });

  console.log(JSON.stringify({
    found: Boolean(found),
    appear_ms: ms,
    sourceId,
    personId: PERSON,
    gciId: found ? String(found._id) : null,
    origin: found?.origin || null,
    leftover_source: leftoverSrc,
    leftover_gci: leftoverGci,
    slo_ok: Boolean(found) && ms <= 5000,
  }));

  await Promise.all([hq.close(), portal.close()]);
  if (!found || leftoverSrc || leftoverGci) process.exit(1);
}

main().catch((e) => {
  console.error(String(e?.stack || e));
  process.exit(1);
});
