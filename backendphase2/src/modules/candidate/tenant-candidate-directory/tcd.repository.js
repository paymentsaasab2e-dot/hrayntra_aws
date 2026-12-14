import { MongoClient, ObjectId } from 'mongodb';
import { env } from '../../../config/env.js';
import { TCD_COLLECTION } from './tcd.types.js';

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
    throw new Error(`TCD refuses db '${db.databaseName}' (expected headquarters)`);
  }
  return db.collection(TCD_COLLECTION);
}

const LIST_SORT = { sortAt: -1, _id: -1 };

function requireTenant(tenantDbName) {
  const tenant = String(tenantDbName || '').trim();
  if (!tenant) {
    const err = new Error('TCD requires tenantDbName');
    err.statusCode = 403;
    throw err;
  }
  return tenant;
}

function toObjectId(id) {
  try {
    return new ObjectId(String(id));
  } catch {
    return null;
  }
}

export const tcdRepository = {
  /**
   * Keyset or offset page. tenantDbName is mandatory — never list across tenants.
   * Prefer `cursor` for infinite-scroll; numbered UI pages pass `skip` (no cursor).
   */
  async list({ tenantDbName, filter = {}, cursor = null, skip = 0, limit = 25 }) {
    const tenant = requireTenant(tenantDbName);
    const collection = await getCollection();
    const { $and: extraAnd, $or: extraOr, ...rest } = filter;
    const where = { visibility: 1, ...rest, tenantDbName: tenant };
    const andParts = Array.isArray(extraAnd) ? [...extraAnd] : [];
    if (extraOr) andParts.push({ $or: extraOr });
    if (cursor?.sortAt && cursor?.id) {
      const oid = toObjectId(cursor.id);
      if (!oid) return [];
      andParts.push({
        $or: [
          { sortAt: { $lt: cursor.sortAt } },
          { sortAt: cursor.sortAt, _id: { $lt: oid } },
        ],
      });
    }
    if (andParts.length) where.$and = andParts;
    const take = Math.max(1, Math.min(200, Number(limit) || 25));
    const offset =
      cursor?.sortAt && cursor?.id
        ? 0
        : Math.max(0, Math.min(50_000, Number(skip) || 0));
    let query = collection.find(where).sort(LIST_SORT);
    if (offset > 0) query = query.skip(offset);
    return query.limit(take).toArray();
  },

  async count({ tenantDbName, filter = {} }) {
    const tenant = requireTenant(tenantDbName);
    const collection = await getCollection();
    const { $and: extraAnd, $or: extraOr, ...rest } = filter;
    const where = { visibility: 1, ...rest, tenantDbName: tenant };
    const andParts = Array.isArray(extraAnd) ? [...extraAnd] : [];
    if (extraOr) andParts.push({ $or: extraOr });
    if (andParts.length) where.$and = andParts;
    return collection.countDocuments(where);
  },

  /** Unique people after tenant+common merge (personId, else sourceId). */
  async countDistinctPeople({ tenantDbName, filter = {} }) {
    const tenant = requireTenant(tenantDbName);
    const collection = await getCollection();
    const { $and: extraAnd, $or: extraOr, ...rest } = filter;
    const where = { visibility: 1, ...rest, tenantDbName: tenant };
    const andParts = Array.isArray(extraAnd) ? [...extraAnd] : [];
    if (extraOr) andParts.push({ $or: extraOr });
    if (andParts.length) where.$and = andParts;
    const rows = await collection
      .aggregate([
        { $match: where },
        { $group: { _id: { $ifNull: ['$personId', '$sourceId'] } } },
        { $count: 'n' },
      ])
      .toArray();
    return rows[0]?.n || 0;
  },

  async upsertByDedupeKey(tcdDoc) {
    requireTenant(tcdDoc?.tenantDbName);
    if (!tcdDoc?.dedupeKey) {
      throw new Error('TCD upsert requires dedupeKey');
    }
    const collection = await getCollection();
    const { dedupeKey, tenantDbName, ...rest } = tcdDoc;
    return collection.updateOne(
      { tenantDbName, dedupeKey },
      { $set: { ...rest, tenantDbName }, $setOnInsert: { dedupeKey } },
      { upsert: true },
    );
  },

  async deleteByDedupeKey(tenantDbName, dedupeKey) {
    const tenant = requireTenant(tenantDbName);
    const key = String(dedupeKey || '').trim();
    if (!key) return { deletedCount: 0 };
    const collection = await getCollection();
    return collection.deleteOne({ tenantDbName: tenant, dedupeKey: key });
  },
};
