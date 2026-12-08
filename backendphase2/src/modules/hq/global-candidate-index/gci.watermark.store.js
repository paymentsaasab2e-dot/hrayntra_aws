/**
 * GCI watermark store — Phase 3 stub.
 *
 * The Phase 3 worker (gci-indexer) tracks "how far has each source been
 * scanned" here so it can resume incrementally. Phase 3 PASS criterion is
 * "watermark advances 15m". Storage lives next to the GCI in the HQ DB.
 */
import { MongoClient } from 'mongodb';
import { env } from '../../../config/env.js';

const WATERMARK_COLLECTION = 'global_candidate_index_watermarks';

let cachedClient = null;

async function getCollection() {
  if (!env.HEADQUARTERS_DATABASE_URL) {
    throw new Error('HEADQUARTERS_DATABASE_URL is not configured');
  }
  if (!cachedClient) {
    cachedClient = new MongoClient(env.HEADQUARTERS_DATABASE_URL);
    await cachedClient.connect();
  }
  return cachedClient.db().collection(WATERMARK_COLLECTION);
}

export const gciWatermarkStore = {
  /** Read the watermark for one source key ('portal' | 'common' | tenantDbName). */
  async get(sourceKey) {
    const collection = await getCollection();
    return collection.findOne({ _id: String(sourceKey) });
  },

  /** Advance the watermark for a source key. */
  async set(sourceKey, watermark) {
    const collection = await getCollection();
    return collection.updateOne(
      { _id: String(sourceKey) },
      { $set: { watermark, updatedAt: new Date() } },
      { upsert: true },
    );
  },
};
