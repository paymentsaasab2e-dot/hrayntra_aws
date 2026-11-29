#!/usr/bin/env node
/**
 * TCD Phase 3 live write test on tes01 (not inf01).
 * Creates / edits / soft-deletes one tenant candidate, waits for tcd-indexer,
 * then deletes the test source row and leftover TCD rows.
 */
import { MongoClient } from 'mongodb';

function str(v) {
  return String(v || '').trim();
}

const MARKER = 'tcd-phase3-test@hryantra.invalid';
const TENANT = 'tes01';
const POLL_MS = 200;
const MAX_WAIT_MS = 5000;

async function waitFor(fn, label) {
  const t0 = Date.now();
  let value = null;
  while (Date.now() - t0 <= MAX_WAIT_MS) {
    value = await fn();
    if (value) return { ok: true, ms: Date.now() - t0, value };
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  return { ok: false, ms: Date.now() - t0, value };
}

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  const host = new URL(hqUrl).hostname;
  if (host !== 'mongodb') throw new Error(`refusing host ${host}`);

  const client = new MongoClient(hqUrl);
  await client.connect();
  const tcd = client.db('headquarters').collection('tenant_candidate_directory');
  const cands = client.db(TENANT).collection('candidates');

  await cands.deleteMany({ email: MARKER });
  await tcd.deleteMany({ email: MARKER, tenantDbName: TENANT });

  const now = new Date();
  const insertResult = await cands.insertOne({
    firstName: 'TCD',
    lastName: 'Phase3Test',
    email: MARKER,
    status: 'NEW',
    stage: 'TCD_PHASE3_CREATE',
    source: 'tcd-phase3-test',
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  });
  const sourceId = String(insertResult.insertedId);

  const appear = await waitFor(
    () => tcd.findOne({ tenantDbName: TENANT, origin: 'tenant', sourceId }),
    'appear',
  );

  const editAt = new Date();
  await cands.updateOne(
    { _id: insertResult.insertedId },
    { $set: { stage: 'TCD_PHASE3_EDIT', updatedAt: editAt } },
  );
  const edited = await waitFor(async () => {
    const row = await tcd.findOne({ tenantDbName: TENANT, origin: 'tenant', sourceId });
    return row && str(row.stage) === 'TCD_PHASE3_EDIT' ? row : null;
  }, 'edit');

  const delAt = new Date();
  await cands.updateOne(
    { _id: insertResult.insertedId },
    { $set: { isDeleted: true, updatedAt: delAt } },
  );
  const removed = await waitFor(async () => {
    const row = await tcd.findOne({ tenantDbName: TENANT, origin: 'tenant', sourceId });
    return row ? null : { gone: true };
  }, 'delete');

  await cands.deleteMany({ email: MARKER });
  await tcd.deleteMany({
    $or: [
      { email: MARKER, tenantDbName: TENANT },
      { tenantDbName: TENANT, origin: 'tenant', sourceId },
    ],
  });

  const leftoverSrc = await cands.countDocuments({ email: MARKER });
  const leftoverTcd = await tcd.countDocuments({
    $or: [{ email: MARKER }, { tenantDbName: TENANT, sourceId }],
  });

  const out = {
    sourceId,
    appear_ok: appear.ok,
    appear_ms: appear.ms,
    appear_stage: appear.value?.stage || null,
    edit_ok: edited.ok,
    edit_ms: edited.ms,
    edit_stage: edited.value?.stage || null,
    delete_ok: removed.ok,
    delete_ms: removed.ms,
    leftover_source: leftoverSrc,
    leftover_tcd: leftoverTcd,
    slo_ok: appear.ok && edited.ok && removed.ok && appear.ms <= 5000 && edited.ms <= 5000 && removed.ms <= 5000,
  };
  console.log(JSON.stringify(out));
  await client.close();
  if (!out.slo_ok || leftoverSrc || leftoverTcd) process.exit(1);
}

main().catch((e) => {
  console.error(String(e?.stack || e));
  process.exit(1);
});
