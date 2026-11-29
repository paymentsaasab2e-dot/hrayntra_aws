// Idempotent GCI index check — HQ DB (`headquarters`) only.
//
// Phase 1 already created `global_candidate_index` + 5 named indexes via
// mongosh (scripts/gci-phase1-indexes.js). This script verifies/creates the
// same 5 indexes with the same names. `createIndex` is a no-op when the
// spec is identical; if a live index exists with the same name but a
// different spec this FAILS loudly — it never drops or recreates live
// indexes (that is a Cursor step after the human says "go").
//
// Usage:  node scripts/ensure-global-candidate-indexes.mjs
// Env:    HEADQUARTERS_DATABASE_URL  (required)

import { MongoClient } from 'mongodb';

const COLLECTION = 'global_candidate_index';

const SPECS = [
  {
    key: { visibility: 1, sortAt: -1, _id: -1 },
    name: 'gci_list_default',
    background: true,
  },
  {
    key: { visibility: 1, origin: 1, sortAt: -1, _id: -1 },
    name: 'gci_list_origin',
    background: true,
  },
  {
    key: { visibility: 1, tenantDbName: 1, sortAt: -1, _id: -1 },
    name: 'gci_list_tenant',
    background: true,
  },
  {
    key: { personId: 1 },
    name: 'gci_personId_unique',
    unique: true,
    sparse: true, // personId is optional — rows without it must not collide
    background: true,
  },
  {
    key: { emailNormalized: 1 },
    name: 'gci_emailNormalized',
    background: true,
  },
];

async function main() {
  const url = process.env.HEADQUARTERS_DATABASE_URL;
  if (!url) {
    console.error('HEADQUARTERS_DATABASE_URL is not configured');
    process.exit(1);
  }

  const client = new MongoClient(url);
  await client.connect();
  try {
    const db = client.db();
    if (db.databaseName !== 'headquarters') {
      console.error(`refusing: expected HQ db 'headquarters', got '${db.databaseName}'`);
      process.exit(1);
    }

    const names = await db.listCollections({ name: COLLECTION }).toArray();
    if (!names.length) {
      await db.createCollection(COLLECTION);
      console.log('collection_created', COLLECTION);
    } else {
      console.log('collection_exists', COLLECTION);
    }

    const collection = db.collection(COLLECTION);
    for (const spec of SPECS) {
      const { key, ...options } = spec;
      const result = await collection.createIndex(key, options);
      console.log('index_ok', spec.name, '->', result);
    }

    const indexes = await collection.indexes();
    console.log('index_count', indexes.length);
    console.log('indexes', indexes.map((i) => i.name).join(', '));

    const expected = new Set(['_id_', ...SPECS.map((s) => s.name)]);
    const missing = [...expected].filter((n) => !indexes.some((i) => i.name === n));
    if (missing.length) {
      console.error('missing_indexes', missing.join(', '));
      process.exit(1);
    }
    console.log('DONE');
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
