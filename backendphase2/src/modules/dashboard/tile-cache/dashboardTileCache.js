import { MongoClient } from 'mongodb';
import { env } from '../../../config/env.js';
import { getActiveTenantDbName } from '../../../config/prisma.js';

export const DASHBOARD_TILE_COLLECTION = 'dashboard_tile_cache';

/** Models whose writes should drop tenant dashboard tiles. */
export const DASHBOARD_TILE_INVALIDATE_MODELS = new Set([
  'Lead',
  'Client',
  'Task',
  'Activity',
  'Job',
  'Candidate',
  'Interview',
  'Placement',
  'Match',
  'PipelineEntry',
  'PipelineStage',
]);

const memory = new Map();
const DEFAULT_TTL_MS = Math.max(5_000, Number(process.env.DASHBOARD_CACHE_TTL_MS || 45_000));
const MAX_MEMORY_ENTRIES = 400;

let cachedClient = null;
let indexesEnsured = false;

function str(value) {
  return String(value || '').trim();
}

function dayBucket() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Stable tile key from overview query (excludes user-specific myWork).
 */
export function buildDashboardTileKey(kind, req) {
  const q = req?.query || {};
  const org =
    q.orgUnitIds ||
    q.orgUnitId ||
    q.companyOrgUnitIds ||
    q.companyScopeIds ||
    q.unitIds ||
    '';
  return [
    str(kind),
    dayBucket(),
    str(q.dateRange || 'last_30_days'),
    str(q.section || q.category || 'insights'),
    str(q.assignedToId || q.assigneeId || ''),
    str(q.scope || ''),
    str(q.mineOnly || ''),
    str(org),
    str(q.search || ''),
    str(q.startDate || ''),
    str(q.endDate || ''),
  ].join('|');
}

async function getCollection() {
  if (!env.HEADQUARTERS_DATABASE_URL) return null;
  if (!cachedClient) {
    cachedClient = new MongoClient(env.HEADQUARTERS_DATABASE_URL);
    await cachedClient.connect();
  }
  const db = cachedClient.db();
  if (db.databaseName !== 'headquarters') {
    throw new Error(`Dashboard tile cache refuses db '${db.databaseName}' (expected headquarters)`);
  }
  const col = db.collection(DASHBOARD_TILE_COLLECTION);
  if (!indexesEnsured) {
    await col.createIndex(
      { tenantDbName: 1, kind: 1, cacheKey: 1 },
      { unique: true, name: 'dash_tile_tenant_kind_key' },
    );
    await col.createIndex({ tenantDbName: 1, updatedAt: -1 }, { name: 'dash_tile_tenant_updated' });
    indexesEnsured = true;
  }
  return col;
}

function memoryGet(memKey) {
  const hit = memory.get(memKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memory.delete(memKey);
    return null;
  }
  return hit.payload;
}

function memorySet(memKey, payload, ttlMs = DEFAULT_TTL_MS) {
  if (memory.size >= MAX_MEMORY_ENTRIES) {
    const first = memory.keys().next().value;
    if (first) memory.delete(first);
  }
  memory.set(memKey, { payload, expiresAt: Date.now() + ttlMs });
}

function memoryInvalidateTenant(tenantDbName) {
  const prefix = `${tenantDbName}|`;
  for (const key of [...memory.keys()]) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
}

/**
 * Read tile from memory, then HQ Mongo. Returns null on miss.
 */
export async function getDashboardTile(kind, req) {
  const tenantDbName = str(getActiveTenantDbName());
  if (!tenantDbName) return null;
  const cacheKey = buildDashboardTileKey(kind, req);
  const memKey = `${tenantDbName}|${cacheKey}`;
  const mem = memoryGet(memKey);
  if (mem) return { payload: mem, source: 'memory', cacheKey };

  try {
    const col = await getCollection();
    if (!col) return null;
    const doc = await col.findOne(
      { tenantDbName, kind: str(kind), cacheKey },
      { projection: { payload: 1, updatedAt: 1 } },
    );
    if (!doc?.payload) return null;
    const ageMs = Date.now() - new Date(doc.updatedAt || 0).getTime();
    if (!Number.isFinite(ageMs) || ageMs > DEFAULT_TTL_MS) return null;
    memorySet(memKey, doc.payload);
    return { payload: doc.payload, source: 'mongo', cacheKey };
  } catch (err) {
    console.warn(`[dash-cache] get failed: ${err?.message || err}`);
    return null;
  }
}

export async function setDashboardTile(kind, req, payload) {
  const tenantDbName = str(getActiveTenantDbName());
  if (!tenantDbName || payload == null) return false;
  const cacheKey = buildDashboardTileKey(kind, req);
  const memKey = `${tenantDbName}|${cacheKey}`;
  memorySet(memKey, payload);

  try {
    const col = await getCollection();
    if (!col) return true;
    const now = new Date();
    await col.updateOne(
      { tenantDbName, kind: str(kind), cacheKey },
      {
        $set: {
          tenantDbName,
          kind: str(kind),
          cacheKey,
          payload,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
    return true;
  } catch (err) {
    console.warn(`[dash-cache] set failed: ${err?.message || err}`);
    return true; // memory still warm
  }
}

export async function invalidateTenantTiles(tenantDbName) {
  const tenant = str(tenantDbName);
  if (!tenant) return;
  memoryInvalidateTenant(tenant);
  try {
    const col = await getCollection();
    if (!col) return;
    await col.deleteMany({ tenantDbName: tenant });
  } catch (err) {
    console.warn(`[dash-cache] invalidate failed: ${err?.message || err}`);
  }
}

/**
 * Cache-aside helper for overview builders.
 */
export async function getOrLoadDashboardTile(kind, req, loader) {
  const hit = await getDashboardTile(kind, req);
  if (hit?.payload) {
    return { ...hit.payload, _dashCache: { hit: true, source: hit.source, cacheKey: hit.cacheKey } };
  }
  const payload = await loader();
  await setDashboardTile(kind, req, payload);
  return {
    ...payload,
    _dashCache: { hit: false, source: 'rebuild', cacheKey: buildDashboardTileKey(kind, req) },
  };
}

export function dashboardTileCacheStats() {
  return { memoryEntries: memory.size, ttlMs: DEFAULT_TTL_MS };
}
