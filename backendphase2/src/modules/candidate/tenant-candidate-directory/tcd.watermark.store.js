/**
 * TCD watermark store — Phase 3 stub.
 * Collection is created on first Phase 3 write, not in Phase 1.
 */
import { MongoClient } from 'mongodb';
import { env } from '../../../config/env.js';
import { TCD_WATERMARK_COLLECTION } from './tcd.types.js';

let cachedClient = null;

async function getCollection() {
  if (!env.HEADQUARTERS_DATABASE_URL) {
    throw new Error('HEADQUARTERS_DATABASE_URL is not configured');
  }
  if (!cachedClient) {
    cachedClient = new MongoClient(env.HEADQUARTERS_DATABASE_URL);
    await cachedClient.connect();
  }
  const db = cachedClient.db();
  if (db.databaseName !== 'headquarters') {
    throw new Error(`TCD watermarks refuse db '${db.databaseName}'`);
  }
  return db.collection(TCD_WATERMARK_COLLECTION);
}

export const tcdWatermarkStore = {
  async get(sourceKey) {
    const collection = await getCollection();
    return collection.findOne({ _id: String(sourceKey) });
  },

  async set(sourceKey, watermark) {
    const collection = await getCollection();
    return collection.updateOne(
      { _id: String(sourceKey) },
      { $set: { watermark, updatedAt: new Date() } },
      { upsert: true },
    );
  },
};
