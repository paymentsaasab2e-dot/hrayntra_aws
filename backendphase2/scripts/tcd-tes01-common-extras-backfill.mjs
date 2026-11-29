#!/usr/bin/env node
/**
 * TCD-only tes01 common-extras catchup + visibility restamp.
 * Never writes tenant candidates, candidatecommon, portal, or GCI.
 *
 * tes01 All=20 is the tenant-visible set (12 of those were only origin=common).
 * Global pool copies (~2787 tes01 origin=common not in tes01.candidates) are
 * dropped so All does not become ~2807.
 *
 * Run from LIVE backendphase2 (DNS mongodb → 27017):
 *   docker cp scripts/tcd-tes01-common-extras-backfill.mjs backendphase2:/tmp/
 *   docker exec -w /tmp backendphase2 node /tmp/tcd-tes01-common-extras-backfill.mjs
 */
import { MongoClient, ObjectId } from 'mongodb';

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
function normalizeTcdStage(stage, status) {
  const raw = str(stage);
  if (!raw) return str(status) || '';
  return raw.toLowerCase() === 'new' ? 'NEW' : raw;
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
  const visibilityKeys = [
    ...new Set(
      [
        'all',
        assignedToId,
        assignedToId ? `mine:${assignedToId}` : null,
        createdById,
        ...(Array.isArray(doc.participantIds) ? doc.participantIds.map(str) : []),
        orgUnitId ? `org:${orgUnitId}` : null,
        ...jobIds.map((id) => `job:${id}`),
        origin === 'common' ? 'common' : 'crm',
      ].filter(Boolean),
    ),
  ];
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
    stage: normalizeTcdStage(extra.stage || doc.stage, doc.status || doc.recruiterStatus),
    assignedToId,
    createdById,
    jobIds,
    assignedJobTitles: Array.isArray(extra.assignedJobTitles)
      ? extra.assignedJobTitles.map(str).filter(Boolean)
      : [],
    photoUrl: str(doc.photoUrl || extra.photoUrl),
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

async function main() {
  const hqUrl = str(process.env.HEADQUARTERS_DATABASE_URL);
  if (!hqUrl) throw new Error('HEADQUARTERS_DATABASE_URL missing');
  const host = hostFromUrl(hqUrl);
  if (host !== 'mongodb') throw new Error(`refusing host ${host} (expected mongodb → 27017)`);

  const tenantName = str(process.argv.find((a) => a.startsWith('--tenant='))?.slice(9) || 'tes01');
  const client = new MongoClient(hqUrl);
  await client.connect();
  const hq = client.db('headquarters');
  if (hq.databaseName !== 'headquarters') throw new Error('refusing: not headquarters');
  const tcd = hq.collection('tenant_candidate_directory');
  const gciBefore = await hq.collection('global_candidate_index').countDocuments();

  const tes = client.db(tenantName);
  const cand = tes.collection('candidates');
  const vis = await cand.find({ isDeleted: { $ne: true } }).toArray();
  const visIds = vis.map((d) => str(d.id || d._id)).filter(Boolean);
  const visSet = new Set(visIds);

  console.log('=== TCD tes01 common-extras backfill ===');
  console.log('tenant', tenantName, 'vis', vis.length, 'gci_before', gciBefore);

  let upserted = 0;
  let modified = 0;
  if (vis.length) {
    const mapped = vis.map((doc) =>
      toTcdUpsert(doc, 'tenant', {
        tenantDbName: tenantName,
        sourceId: str(doc.id || doc._id),
      }),
    );
    const ops = mapped.map((row) => ({
      updateOne: {
        filter: { tenantDbName: row.tenantDbName, dedupeKey: row.dedupeKey },
        update: { $set: row },
        upsert: true,
      },
    }));
    const result = await tcd.bulkWrite(ops, { ordered: false });
    upserted = result.upsertedCount || 0;
    modified = result.modifiedCount || 0;
  }
  console.log('tenant_upsert', { upserted, modified, vis: vis.length });

  const shadow = await tcd.deleteMany({
    tenantDbName: tenantName,
    origin: 'common',
    sourceId: { $in: visIds },
  });
  console.log('drop_common_shadowed', shadow.deletedCount || 0);

  const flood = await tcd.deleteMany({
    tenantDbName: tenantName,
    origin: 'common',
    sourceId: { $nin: visIds },
  });
  console.log('drop_unassociated_common', flood.deletedCount || 0);

  const tenantCrm = await tcd.updateMany(
    { origin: 'tenant' },
    { $addToSet: { visibilityKeys: 'crm' } },
  );
  const tenantPullCommon = await tcd.updateMany(
    { origin: 'tenant', visibilityKeys: 'common' },
    { $pull: { visibilityKeys: 'common' } },
  );
  const commonKey = await tcd.updateMany(
    { origin: 'common' },
    { $addToSet: { visibilityKeys: 'common' } },
  );
  const commonPullCrm = await tcd.updateMany(
    { origin: 'common', visibilityKeys: 'crm' },
    { $pull: { visibilityKeys: 'crm' } },
  );
  const stageNew = await tcd.updateMany({ stage: 'New' }, { $set: { stage: 'NEW' } });
  console.log('restamp', {
    tenant_crm_matched: tenantCrm.matchedCount,
    tenant_crm_modified: tenantCrm.modifiedCount,
    tenant_pull_common: tenantPullCommon.modifiedCount,
    common_key_matched: commonKey.matchedCount,
    common_key_modified: commonKey.modifiedCount,
    common_pull_crm: commonPullCrm.modifiedCount,
    stage_new_modified: stageNew.modifiedCount,
  });

  const tesTenant = await tcd.countDocuments({
    tenantDbName: tenantName,
    origin: 'tenant',
    visibility: 1,
  });
  const tesCommon = await tcd.countDocuments({
    tenantDbName: tenantName,
    origin: 'common',
    visibility: 1,
  });
  const tesCrm = await tcd.countDocuments({
    tenantDbName: tenantName,
    visibility: 1,
    visibilityKeys: 'crm',
  });
  const tesCommonKey = await tcd.countDocuments({
    tenantDbName: tenantName,
    visibility: 1,
    visibilityKeys: 'common',
  });
  const tesNew = await tcd.countDocuments({
    tenantDbName: tenantName,
    visibility: 1,
    stage: 'NEW',
  });
  const tesAllKeys = await tcd.countDocuments({
    tenantDbName: tenantName,
    visibility: 1,
    visibilityKeys: { $in: ['crm', 'common'] },
  });
  const gciAfter = await hq.collection('global_candidate_index').countDocuments();
  const tesVisAfter = await cand.countDocuments({ isDeleted: { $ne: true } });

  const out = {
    tenant: tenantName,
    tes01_vis: tesVisAfter,
    tcd_tenant_vis: tesTenant,
    tcd_common_vis: tesCommon,
    tcd_crm: tesCrm,
    tcd_common_key: tesCommonKey,
    tcd_stage_NEW: tesNew,
    tcd_all_keys: tesAllKeys,
    gci_before: gciBefore,
    gci_after: gciAfter,
  };
  console.log(JSON.stringify(out));
  if (gciAfter !== gciBefore) throw new Error('GCI count changed');
  if (tesTenant !== visSet.size) {
    console.warn('WARN tenant TCD vis != tes vis', tesTenant, visSet.size);
  }
  await client.close();
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
