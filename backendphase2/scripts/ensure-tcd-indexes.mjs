// Idempotent TCD index check — HQ DB (`headquarters`) only.
// Creates empty tenant_candidate_directory + TCD indexes. Never touches
// global_candidate_index or tenant `candidates` collections.
//
// Usage:  node scripts/ensure-tcd-indexes.mjs
// Env:    HEADQUARTERS_DATABASE_URL  (required, must be headquarters)

import { MongoClient } from 'mongodb';
import { TCD_COLLECTION, TCD_INDEX_SPECS } from '../src/modules/candidate/tenant-candidate-directory/tcd.types.js';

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

    const gci = await db.listCollections({ name: 'global_candidate_index' }).toArray();
    if (!gci.length) {
      console.error('refusing: GCI collection missing — abort TCD Phase 1');
      process.exit(1);
    }

    const names = await db.listCollections({ name: TCD_COLLECTION }).toArray();
    if (!names.length) {
      await db.createCollection(TCD_COLLECTION);
      console.log('collection_created', TCD_COLLECTION);
    } else {
      console.log('collection_exists', TCD_COLLECTION);
    }

    const collection = db.collection(TCD_COLLECTION);
    const count = await collection.countDocuments();
    console.log('tcd_count', count);

    for (const spec of TCD_INDEX_SPECS) {
      const { key, ...options } = spec;
      const result = await collection.createIndex(key, options);
      console.log('index_ok', spec.name, '->', result);
    }

    const indexes = await collection.indexes();
    console.log('index_count', indexes.length);
    console.log('indexes', indexes.map((i) => i.name).join(', '));

    const expected = new Set(['_id_', ...TCD_INDEX_SPECS.map((s) => s.name)]);
    const missing = [...expected].filter((n) => !indexes.some((i) => i.name === n));
    if (missing.length) {
      console.error('missing_indexes', missing.join(', '));
      process.exit(1);
    }

    const gciCount = await db.collection('global_candidate_index').countDocuments();
    console.log('gci_untouched_count', gciCount);
    console.log('DONE');
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
