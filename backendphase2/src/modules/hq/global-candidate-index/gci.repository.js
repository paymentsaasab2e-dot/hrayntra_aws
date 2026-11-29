import { MongoClient, ObjectId } from 'mongodb';
import { env } from '../../../config/env.js';
import { GCI_COLLECTION } from './gci.types.js';

let cachedClient = null;

async function getCollection() {
  if (!env.HEADQUARTERS_DATABASE_URL) {
    throw new Error('HEADQUARTERS_DATABASE_URL is not configured');
  }
  if (!cachedClient) {
    cachedClient = new MongoClient(env.HEADQUARTERS_DATABASE_URL);
    await cachedClient.connect();
  }
  return cachedClient.db().collection(GCI_COLLECTION);
}

const LIST_SORT = { sortAt: -1, _id: -1 };

function toObjectId(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

export const gciRepository = {
  /** Keyset page over { visibility: 1, ...filter } sorted { sortAt:-1, _id:-1 }. */
  async list({ filter = {}, cursor = null, limit = 50 }) {
    const collection = await getCollection();
    const where = { visibility: 1, ...filter };
    if (cursor?.sortAt && cursor?.id) {
      const oid = toObjectId(cursor.id);
      if (!oid) return [];
      where.$or = [
        { sortAt: { $lt: cursor.sortAt } },
        { sortAt: cursor.sortAt, _id: { $lt: oid } },
      ];
    }
    return collection
      .find(where)
      .sort(LIST_SORT)
      .limit(Math.max(1, Math.min(500, Number(limit) || 50)))
      .toArray();
  },

  /** Visibility-scoped count; extra filter shares the gci_list_* index prefix. */
  async count(filter = {}) {
    const collection = await getCollection();
    return collection.countDocuments({ visibility: 1, ...filter });
  },

  /** Upsert a mapped GCI document keyed on dedupeKey. Never writes to sources. */
  async upsertByDedupeKey(gciDoc) {
    if (!gciDoc?.dedupeKey) {
      throw new Error('gci upsert requires dedupeKey');
    }
    const collection = await getCollection();
    const { dedupeKey, ...rest } = gciDoc;
    return collection.updateOne(
      { dedupeKey },
      { $set: rest, $setOnInsert: { dedupeKey } },
      { upsert: true },
    );
  },

  /** Distinct tenantDbName values on visible GCI rows (stats.tenantCount). */
  async distinctTenantDbNames() {
    const collection = await getCollection();
    return collection.distinct('tenantDbName', {
      visibility: 1,
      tenantDbName: { $exists: true, $nin: ['', null] },
    });
  },

  /** Remove one GCI row by dedupeKey (Phase 3 worker use). */
  async deleteByDedupeKey(dedupeKey) {
    const key = String(dedupeKey || '').trim();
    if (!key) return { deletedCount: 0 };
    const collection = await getCollection();
    return collection.deleteOne({ dedupeKey: key });
  },
};
