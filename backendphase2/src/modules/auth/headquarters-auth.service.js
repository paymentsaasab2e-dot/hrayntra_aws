import { MongoClient, ObjectId } from 'mongodb';
import crypto from 'node:crypto';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '../../config/env.js';
import { DEFAULT_PERMISSIONS, DEFAULT_SYSTEM_ROLES } from '../role/default-permissions.js';
import { prisma, runWithTenantContext } from '../../config/prisma.js';

let cachedClient = null;
let cachedSchemaCollections = null;

const WORKSPACE_USERS_COLLECTION = 'CompanyWorkspaceUser';
const TENANT_PROVISIONING_COLLECTION = '_tenant_provisioning';
/**
 * HQ-level directory mapping every tenant user (email + loginId) → tenantDbName.
 * Lets the plain `/login` URL resolve which tenant DB the user lives in even
 * when the request carries no `x-tenant-db-name` header / JWT.
 */
const TENANT_USER_DIRECTORY_COLLECTION = '_tenant_user_directory';

function normalizeLookupValue(value) {
  return String(value || '').trim();
}

function normalizeEmail(value) {
  return normalizeLookupValue(value).toLowerCase();
}

function normalizeRole(value) {
  return normalizeLookupValue(value).toUpperCase();
}

function normalizeStatus(value) {
  return normalizeLookupValue(value).toUpperCase();
}

function buildTenantPrefixFromEmail(email) {
  const localPart = normalizeEmail(email).split('@')[0] || '';
  const lettersOnly = localPart.replace(/[^a-z]/g, '');
  const cleaned = (lettersOnly || localPart.replace(/[^a-z0-9]/g, '')).slice(0, 3);
  return cleaned.padEnd(3, 'x');
}

function buildTenantDatabaseUrl(tenantDbName) {
  if (!env.HEADQUARTERS_DATABASE_URL) return '';

  const parsed = new URL(env.HEADQUARTERS_DATABASE_URL);
  parsed.pathname = `/${tenantDbName}`;
  return parsed.toString();
}

function isCollectionLimitError(error) {
  const message = String(error?.message || '').toLowerCase();
  // Atlas wording varies: "cannot create new collection" vs "cannot create a new collection"
  const createBlocked =
    message.includes('cannot create new collection') ||
    message.includes('cannot create a new collection') ||
    message.includes('too many collections');
  const atLimit =
    message.includes('500 collections') ||
    message.includes('500/500') ||
    message.includes('already using 500');
  return createBlocked && atLimit;
}

function getSharedTenantDbName() {
  const configured = normalizeLookupValue(process.env.SHARED_TENANT_DB_NAME);
  return configured || 'shared01';
}

/**
 * HQ / platform DBs that must never host try-free or customer tenants.
 * COLLECTION_LIMIT_REUSE previously picked the newest tenant (often adm01) and
 * dumped trial users into the HQ admin workspace.
 */
const RESERVED_PLATFORM_TENANT_DB_NAMES = new Set([
  'adm01',
  'template',
  'headquarters',
  'jobportal',
  'candidatecommon',
  'admin',
  'local',
  'config',
]);

export function isReservedPlatformTenantDbName(tenantDbName) {
  const name = normalizeLookupValue(tenantDbName).toLowerCase();
  if (!name) return true;
  if (RESERVED_PLATFORM_TENANT_DB_NAMES.has(name)) return true;
  // HQ operator prefixes commonly used for platform DBs
  if (name === 'hq01' || name === 'plat01' || name === 'ops01') return true;
  return false;
}

/** Auth-critical collections required before a Free Jobs / trial login can work. */
const CRITICAL_TENANT_COLLECTIONS = [
  'users',
  'user_credentials',
  'settings',
  'jobs',
  'clients',
  'candidates',
  'matches',
  'applications',
  'pipeline_stages',
  'system_roles',
  'permissions',
  'role_permissions',
];

/**
 * When Atlas hits the 500-collection cap, reclaim an existing DB that already
 * has the tenant schema and has zero HQ owners — never steal adm01 / live tenants.
 * Also reclaim unowned partial DBs (e.g. abandoned inf01 with users but incomplete schema).
 */
async function findOrphanTenantDbName(workspaceCollection) {
  const client = await getHeadquartersClient();
  if (!client || !workspaceCollection) return '';

  const owned = new Set();
  const ownerRows = await workspaceCollection
    .find(
      { tenantDbName: { $exists: true, $ne: '' }, isDeleted: { $ne: true } },
      { projection: { tenantDbName: 1 } },
    )
    .toArray();
  for (const row of ownerRows) {
    const name = normalizeLookupValue(row?.tenantDbName).toLowerCase();
    if (name) owned.add(name);
  }

  // DBs only referenced by deleted HQ users are reclaimable.
  const deletedOwnerRows = await workspaceCollection
    .find(
      { tenantDbName: { $exists: true, $ne: '' }, isDeleted: true },
      { projection: { tenantDbName: 1 } },
    )
    .toArray();
  const deletedOwned = new Set(
    deletedOwnerRows
      .map((row) => normalizeLookupValue(row?.tenantDbName).toLowerCase())
      .filter(Boolean),
  );

  let databases = [];
  try {
    const listed = await client.db().admin().listDatabases({ nameOnly: true });
    databases = listed?.databases || [];
  } catch {
    return '';
  }

  const schemaCollections = await getSchemaCollectionNames();
  const minSchema = Math.max(10, Math.floor(schemaCollections.length * 0.5));
  const requiredNames = new Set(['users', 'user_credentials']);
  let partialCandidate = '';

  for (const row of databases) {
    const name = normalizeLookupValue(row?.name);
    if (!name || isReservedPlatformTenantDbName(name)) continue;
    const lower = name.toLowerCase();
    if (owned.has(lower) && !deletedOwned.has(lower)) continue;
    try {
      const colls = await client.db(name).listCollections({}, { nameOnly: true }).toArray();
      const collNameSet = new Set(colls.map((c) => String(c.name || '')));
      const hasAuthCollections = [...requiredNames].every((n) => collNameSet.has(n));
      if (colls.length >= minSchema && hasAuthCollections) {
        return name;
      }
      // Prefer unowned DBs that already have users — we can lean-fill credentials.
      if (!partialCandidate && collNameSet.has('users') && colls.length >= 5) {
        partialCandidate = name;
      }
    } catch {
      /* skip unreadable DB */
    }
  }
  return partialCandidate;
}

const DROPPABLE_EMPTY_COLLECTIONS = new Set([
  'failed_bulk_resumes',
  'purged_candidate_refs',
  'proctoring_events',
  'assessment_sessions',
  'scheduled_meetings',
  'contact_activities',
  'contact_communications',
  'contact_notes',
  'client_notes',
  'lead_notes',
  'job_notes',
  'interview_notes',
  'interview_files',
  'interview_activity_logs',
]);

/** Drop empty / junk DBs + empty safe collections on UNOWNED DBs only. */
async function freeAtlasCollectionSlots(minFree = 8, workspaceCollection = null) {
  const client = await getHeadquartersClient();
  if (!client) return 0;
  let freed = 0;

  const owned = new Set();
  try {
    const col = workspaceCollection || (await getCollection());
    if (col) {
      const ownerRows = await col
        .find(
          { tenantDbName: { $exists: true, $ne: '' }, isDeleted: { $ne: true } },
          { projection: { tenantDbName: 1 } },
        )
        .toArray();
      for (const row of ownerRows) {
        const n = normalizeLookupValue(row?.tenantDbName).toLowerCase();
        if (n) owned.add(n);
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const listed = await client.db().admin().listDatabases({ nameOnly: true });
    for (const row of listed?.databases || []) {
      const name = normalizeLookupValue(row?.name);
      if (!name) continue;
      const lower = name.toLowerCase();
      if (['admin', 'test', 'tests'].includes(lower)) {
        try {
          const colls = await client.db(name).listCollections({}, { nameOnly: true }).toArray();
          if (colls.length === 0) {
            await client.db(name).dropDatabase();
            freed += 1;
          }
        } catch {
          /* ignore */
        }
      }
    }

    // Drop empty "safe" collections only from unowned non-platform DBs.
    for (const row of listed?.databases || []) {
      if (freed >= minFree) break;
      const name = normalizeLookupValue(row?.name);
      if (!name || isReservedPlatformTenantDbName(name)) continue;
      if (['jobportal', 'candidatecommon', 'headquarters'].includes(name.toLowerCase())) continue;
      if (owned.has(name.toLowerCase())) continue;
      try {
        const db = client.db(name);
        for (const collName of DROPPABLE_EMPTY_COLLECTIONS) {
          if (freed >= minFree) break;
          try {
            const coll = db.collection(collName);
            const count = await coll.estimatedDocumentCount();
            if (count === 0) {
              await coll.drop();
              freed += 1;
            }
          } catch {
            /* missing collection */
          }
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  if (freed > 0) {
    console.info(`[tenant-schema] freed ~${freed} Atlas collection slot(s) before lean provision`);
  }
  return freed;
}

async function resolveProvisioningTenant(collection, normalizedEmail) {
  try {
    const tenantDbName = await getNextTenantDatabaseName(collection, normalizedEmail);
    if (isReservedPlatformTenantDbName(tenantDbName)) {
      throw new Error(`Refusing to provision onto reserved platform tenant "${tenantDbName}"`);
    }
    const tenantDatabaseUrl = buildTenantDatabaseUrl(tenantDbName);
    await ensureTenantSchema(tenantDbName);
    return {
      tenantDbName,
      tenantDatabaseUrl,
      provisioningMode: 'DEDICATED',
    };
  } catch (error) {
    if (!isCollectionLimitError(error)) {
      throw error;
    }

    await freeAtlasCollectionSlots(12, collection);

    // Prefer reclaiming an unused DB that already has collections (no new Atlas collections).
    const orphanTenantDbName = await findOrphanTenantDbName(collection);
    if (orphanTenantDbName && !isReservedPlatformTenantDbName(orphanTenantDbName)) {
      await ensureTenantSchema(orphanTenantDbName, { lean: true });
      return {
        tenantDbName: orphanTenantDbName,
        tenantDatabaseUrl: buildTenantDatabaseUrl(orphanTenantDbName),
        provisioningMode: 'ORPHAN_RECLAIM',
      };
    }

    // Never reuse an existing customer/HQ DB (that is what put trials into adm01).
    const sharedTenantDbName = getSharedTenantDbName();
    if (isReservedPlatformTenantDbName(sharedTenantDbName)) {
      throw new Error(
        'MongoDB Atlas collection limit reached (500/500). SHARED_TENANT_DB_NAME is reserved; set a non-platform sandbox name.'
      );
    }
    try {
      await ensureTenantSchema(sharedTenantDbName, { lean: true });
    } catch (sharedSchemaError) {
      if (isCollectionLimitError(sharedSchemaError) || /collection limit reached/i.test(String(sharedSchemaError?.message || ''))) {
        throw new Error(
          'MongoDB Atlas collection limit reached (500/500). Cannot create a dedicated or shared trial workspace. Free unused tenant DBs in Atlas (or purge recycle-bin tenants) and try again.'
        );
      }
      throw sharedSchemaError;
    }
    return {
      tenantDbName: sharedTenantDbName,
      tenantDatabaseUrl: buildTenantDatabaseUrl(sharedTenantDbName),
      provisioningMode: 'SHARED_FALLBACK',
    };
  }
}

async function getSchemaCollectionNames() {
  if (cachedSchemaCollections) return cachedSchemaCollections;

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const schemaPath = path.resolve(__dirname, '../../../prisma/schema.prisma');
  const schemaFile = await fs.readFile(schemaPath, 'utf8');

  const mappedCollections = [...schemaFile.matchAll(/@@map\("([^"]+)"\)/g)].map((match) => match[1]);
  cachedSchemaCollections = [...new Set(mappedCollections)].filter(Boolean);
  return cachedSchemaCollections;
}

async function getHeadquartersClient() {
  if (!env.HEADQUARTERS_DATABASE_URL) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = new MongoClient(env.HEADQUARTERS_DATABASE_URL);
    await cachedClient.connect();
  }

  return cachedClient;
}

async function getCollection() {
  const client = await getHeadquartersClient();
  if (!client) return null;
  return client.db().collection(WORKSPACE_USERS_COLLECTION);
}

let directoryIndexesEnsured = false;
async function getTenantUserDirectoryCollection() {
  const client = await getHeadquartersClient();
  if (!client) return null;
  const collection = client.db().collection(TENANT_USER_DIRECTORY_COLLECTION);
  if (!directoryIndexesEnsured) {
    try {
      await collection.createIndex({ email: 1 }, { unique: true, sparse: true });
      await collection.createIndex({ loginId: 1 }, { sparse: true });
      directoryIndexesEnsured = true;
    } catch (error) {
      // Index creation can race with Atlas collection limit errors; ignore on best-effort.
    }
  }
  return collection;
}

async function getNextTenantDatabaseName(collection, email) {
  const prefix = buildTenantPrefixFromEmail(email);
  const pattern = new RegExp(`^${prefix}\\d{2,}$`);

  const existing = await collection
    .find({ tenantDbName: { $regex: pattern } })
    .project({ tenantDbName: 1 })
    .toArray();

  let highestSuffix = 0;
  for (const row of existing) {
    const dbName = String(row?.tenantDbName || '');
    if (!dbName.startsWith(prefix)) continue;
    const suffix = Number.parseInt(dbName.slice(prefix.length), 10);
    if (Number.isFinite(suffix)) {
      highestSuffix = Math.max(highestSuffix, suffix);
    }
  }

  return `${prefix}${String(highestSuffix + 1).padStart(2, '0')}`;
}

async function createCollectionSafe(tenantDb, collectionName) {
  try {
    await tenantDb.createCollection(collectionName);
    return true;
  } catch (error) {
    if (isCollectionLimitError(error)) return false;
    // Already exists / race
    const msg = String(error?.message || '').toLowerCase();
    if (msg.includes('already exists') || msg.includes('namespace exists')) return true;
    throw error;
  }
}

async function ensureTenantSchema(tenantDbName, { lean = false } = {}) {
  const client = await getHeadquartersClient();
  if (!client) return;

  const tenantDb = client.db(tenantDbName);
  const existingCollections = await tenantDb.listCollections({}, { nameOnly: true }).toArray();
  const existingNames = new Set(existingCollections.map((row) => row.name));
  const schemaCollections = await getSchemaCollectionNames();
  const wanted = lean
    ? [...new Set([...CRITICAL_TENANT_COLLECTIONS, TENANT_PROVISIONING_COLLECTION])]
    : schemaCollections;

  let hitLimit = false;
  for (const collectionName of wanted) {
    if (existingNames.has(collectionName)) continue;
    const created = await createCollectionSafe(tenantDb, collectionName);
    if (!created) {
      hitLimit = true;
      break;
    }
    existingNames.add(collectionName);
  }

  // Full schema preferred; if Atlas is full, keep going as long as auth collections exist.
  if (!lean && !hitLimit) {
    for (const collectionName of schemaCollections) {
      if (existingNames.has(collectionName)) continue;
      const created = await createCollectionSafe(tenantDb, collectionName);
      if (!created) {
        hitLimit = true;
        break;
      }
      existingNames.add(collectionName);
    }
  }

  const hasUsers = existingNames.has('users');
  const hasCreds = existingNames.has('user_credentials');
  if (!hasUsers || !hasCreds) {
    throw new Error(
      'MongoDB Atlas collection limit reached (500/500). Cannot create a dedicated or shared trial workspace.',
    );
  }

  try {
    await ensureTenantBootstrapData(tenantDb);
  } catch (bootErr) {
    if (!isCollectionLimitError(bootErr)) throw bootErr;
    console.warn('[tenant-schema] bootstrap skipped under collection limit:', bootErr?.message || bootErr);
  }
  try {
    await ensureTenantIndexes(tenantDb);
  } catch (idxErr) {
    console.warn('[tenant-schema] indexes skipped:', idxErr?.message || idxErr);
  }

  await tenantDb.collection(TENANT_PROVISIONING_COLLECTION).updateOne(
    { key: 'schema' },
    {
      $set: {
        key: 'schema',
        tenantDbName,
        status: hitLimit ? 'LEAN_READY' : 'READY',
        schemaCollections: [...existingNames],
        updatedAt: new Date(),
      },
      $setOnInsert: {
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}

async function ensureTenantBootstrapData(tenantDb) {
  const provisioningDoc = await tenantDb
    .collection(TENANT_PROVISIONING_COLLECTION)
    .findOne({ key: 'seed' });

  if (provisioningDoc?.status === 'READY') {
    return;
  }

  const permissionCollection = tenantDb.collection('permissions');
  const roleCollection = tenantDb.collection('system_roles');
  const rolePermissionCollection = tenantDb.collection('role_permissions');

  const existingPermissions = await permissionCollection
    .find({}, { projection: { _id: 1, permissionName: 1 } })
    .toArray();
  const desiredPermissionNames = new Set(DEFAULT_PERMISSIONS.map((permission) => permission.permissionName));
  const stalePermissionIds = existingPermissions
    .filter((permission) => !desiredPermissionNames.has(String(permission.permissionName || '').trim()))
    .map((permission) => permission._id)
    .filter(Boolean);

  if (stalePermissionIds.length > 0) {
    await rolePermissionCollection.deleteMany({ permissionId: { $in: stalePermissionIds } });
    await permissionCollection.deleteMany({ _id: { $in: stalePermissionIds } });
  }

  const existingPermissionNames = new Set(
    existingPermissions.map((permission) => String(permission.permissionName || '').trim()).filter(Boolean)
  );

  const permissionsToInsert = DEFAULT_PERMISSIONS.filter(
    (permission) => !existingPermissionNames.has(permission.permissionName)
  );
  if (permissionsToInsert.length > 0) {
    await permissionCollection.insertMany(
      permissionsToInsert.map((permission) => ({
        ...permission,
        createdAt: new Date(),
        updatedAt: new Date(),
      }))
    );
  }

  const allPermissions = await permissionCollection
    .find({}, { projection: { _id: 1, permissionName: 1 } })
    .toArray();
  const permissionIdByName = new Map(
    allPermissions.map((permission) => [String(permission.permissionName || '').trim(), permission._id])
  );

  const existingRoles = await roleCollection
    .find({}, { projection: { roleName: 1 } })
    .toArray();
  const existingRoleNames = new Set(
    existingRoles.map((role) => String(role.roleName || '').trim()).filter(Boolean)
  );

  const rolesToInsert = DEFAULT_SYSTEM_ROLES.filter((role) => !existingRoleNames.has(role.roleName));
  if (rolesToInsert.length > 0) {
    await roleCollection.insertMany(
      rolesToInsert.map((role) => ({
        ...role,
        createdAt: new Date(),
        updatedAt: new Date(),
      }))
    );
  }

  const superAdminRole = await roleCollection.findOne({ roleName: 'Super Admin' }, { projection: { _id: 1 } });
  if (superAdminRole?._id) {
    const existingRolePermissions = await rolePermissionCollection
      .find({ roleId: superAdminRole._id }, { projection: { permissionId: 1 } })
      .toArray();
    const existingPermissionIds = new Set(
      existingRolePermissions.map((row) => String(row.permissionId || '').trim()).filter(Boolean)
    );

    const superAdminPermissionDocs = DEFAULT_PERMISSIONS
      .map((permission) => permissionIdByName.get(permission.permissionName))
      .filter(Boolean)
      .filter((permissionId) => !existingPermissionIds.has(String(permissionId)))
      .map((permissionId) => ({
        roleId: superAdminRole._id,
        permissionId,
        createdAt: new Date(),
      }));

    if (superAdminPermissionDocs.length > 0) {
      await rolePermissionCollection.insertMany(superAdminPermissionDocs);
    }
  }

  await tenantDb.collection(TENANT_PROVISIONING_COLLECTION).updateOne(
    { key: 'seed' },
    {
      $set: {
        key: 'seed',
        status: 'READY',
        updatedAt: new Date(),
      },
      $setOnInsert: {
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}

async function ensureTenantIndexes(tenantDb) {
  await Promise.allSettled([
    tenantDb.collection('users').createIndex({ email: 1 }, { unique: true }),
    tenantDb.collection('users').createIndex({ roleId: 1 }),
    tenantDb.collection('user_credentials').createIndex({ createdBy: 1 }),
    tenantDb.collection('permissions').createIndex({ permissionName: 1 }, { unique: true }),
    tenantDb.collection('jobs').createIndex({ assignedToId: 1 }),
    tenantDb.collection('candidates').createIndex({ assignedToId: 1 }),
    tenantDb.collection('leads').createIndex({ assignedToId: 1 }),
    tenantDb.collection('clients').createIndex({ assignedToId: 1 }),
  ]);
}

function normalizeSubscriptionPlanForHq(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const s = value.trim();
    return s ? { name: s } : null;
  }
  if (typeof value === 'object') {
    const name = String(value.name || '').trim();
    const id = String(value.id || '').trim();
    if (!name && !id) return null;
    const planStartDate = String(value.planStartDate || '').trim();
    const planEndDate = String(value.planEndDate || '').trim();
    const isTrial = value.isTrial === true || value.isTrial === 'true';
    const trialDays =
      value.trialDays === undefined || value.trialDays === null
        ? undefined
        : Number(value.trialDays) || undefined;
    const accountKind = String(value.accountKind || '').trim().toLowerCase();
    return {
      ...(id ? { id } : {}),
      name: name || id,
      billingCycle:
        String(value.billingCycle || '').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly',
      maxUsers: value.maxUsers === undefined ? null : value.maxUsers,
      maxJobs: value.maxJobs === undefined ? null : value.maxJobs,
      ...(value.monthlyJobPublishLimit !== null &&
      value.monthlyJobPublishLimit !== undefined &&
      Number.isFinite(Number(value.monthlyJobPublishLimit))
        ? { monthlyJobPublishLimit: Math.floor(Number(value.monthlyJobPublishLimit)) }
        : {}),
      ...(planStartDate ? { planStartDate } : {}),
      ...(planEndDate ? { planEndDate } : {}),
      ...(isTrial ? { isTrial: true } : {}),
      ...(trialDays ? { trialDays } : {}),
      ...(accountKind ? { accountKind } : {}),
      ...(value.upgradedAt ? { upgradedAt: String(value.upgradedAt) } : {}),
      ...(value.upgradedFrom ? { upgradedFrom: String(value.upgradedFrom) } : {}),
      ...(value.lastPaymentReference ? { lastPaymentReference: String(value.lastPaymentReference) } : {}),
      ...(value.purchasedAt ? { purchasedAt: String(value.purchasedAt) } : {}),
      ...(value.employerDemoRequestId ? { employerDemoRequestId: String(value.employerDemoRequestId) } : {}),
      ...(value.upgradedBy ? { upgradedBy: String(value.upgradedBy) } : {}),
      ...(value.note ? { note: String(value.note) } : {}),
      ...(value.coins !== undefined && value.coins !== null
        ? { coins: Math.max(0, Number(value.coins) || 0) }
        : {}),
      ...(value.price ? { price: String(value.price) } : {}),
      ...(value.pendingPlan && typeof value.pendingPlan === 'object'
        ? { pendingPlan: normalizePendingPlanForHq(value.pendingPlan) }
        : {}),
    };
  }
  return null;
}

/** Nested queued plan (starts after current planEndDate). */
function normalizePendingPlanForHq(value) {
  if (!value || typeof value !== 'object') return null;
  const name = String(value.name || '').trim();
  const id = String(value.id || '').trim();
  if (!name && !id) return null;
  const planStartDate = String(value.planStartDate || value.startsAt || '').trim();
  const planEndDate = String(value.planEndDate || '').trim();
  const startsAt = String(value.startsAt || value.planStartDate || '').trim();
  return {
    ...(id ? { id } : {}),
    name: name || id,
    billingCycle:
      String(value.billingCycle || '').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly',
    maxUsers: value.maxUsers === undefined ? null : value.maxUsers,
    maxJobs: value.maxJobs === undefined ? null : value.maxJobs,
    ...(planStartDate ? { planStartDate } : {}),
    ...(planEndDate ? { planEndDate } : {}),
    ...(startsAt ? { startsAt } : {}),
    ...(value.purchasedAt ? { purchasedAt: String(value.purchasedAt) } : {}),
    ...(value.lastPaymentReference
      ? { lastPaymentReference: String(value.lastPaymentReference) }
      : {}),
    ...(value.upgradedBy ? { upgradedBy: String(value.upgradedBy) } : {}),
    ...(value.price ? { price: String(value.price) } : {}),
    ...(value.note ? { note: String(value.note) } : {}),
    queued: true,
  };
}

function normalizeProductLine(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'recruitment') return 'recruitment';
  if (v === 'hrms') return 'hrms';
  return 'crm';
}

function normalizeEnabledModules(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((m) => String(m || '').trim()).filter(Boolean))];
}

/** Missing/legacy → true (Phase 1 All-candidates pool stays available). */
function normalizePhase1CommonPoolEnabled(value) {
  return value !== false;
}

function normalizeHeadquartersUser(document) {
  if (!document) return null;
  return {
    id: String(document._id),
    email: String(document.email || ''),
    password: String(document.password || ''),
    loginId: String(document.loginId || document.email || ''),
    organizationType: normalizeOrgType(document.organizationType),
    productLine: document.productLine ? normalizeProductLine(document.productLine) : '',
    enabledModules: normalizeEnabledModules(document.enabledModules),
    modulesRestricted:
      document.modulesRestricted === true ||
      normalizeEnabledModules(document.enabledModules).length > 0,
    hrmsDefaultApplied: document.hrmsDefaultApplied === true,
    phase1CommonPoolEnabled: normalizePhase1CommonPoolEnabled(document.phase1CommonPoolEnabled),
    subscriptionPlan: normalizeSubscriptionPlanForHq(document.subscriptionPlan),
    role: String(document.role || ''),
    status: String(document.status || 'ACTIVE'),
    pausedAt: document.pausedAt ? new Date(document.pausedAt).toISOString() : null,
    pausedBy: document.pausedBy ? String(document.pausedBy) : '',
    companyId: document.companyId ? String(document.companyId) : '',
    name: String(document.name || document.fullName || document.email || 'Super Admin'),
    organizationName: String(document.organizationName || '').trim(),
    signupSource: String(document.signupSource || '').trim(),
    tenantDbName: String(document.tenantDbName || ''),
    tenantDatabaseUrl: String(document.tenantDatabaseUrl || ''),
    tenantProvisioningMode: String(document.tenantProvisioningMode || 'DEDICATED'),
    jobsApiKey: String(document.jobsApiKey || '').trim(),
    jobsApiKeyIssuedAt: document.jobsApiKeyIssuedAt
      ? document.jobsApiKeyIssuedAt instanceof Date
        ? document.jobsApiKeyIssuedAt.toISOString()
        : String(document.jobsApiKeyIssuedAt)
      : null,
    createdAt: document.createdAt || null,
    updatedAt: document.updatedAt || null,
    isDeleted: Boolean(document.isDeleted),
    deletedAt: document.deletedAt
      ? document.deletedAt instanceof Date
        ? document.deletedAt.toISOString()
        : String(document.deletedAt)
      : null,
    deletedBy: String(document.deletedBy || ''),
  };
}

function normalizeOrgType(value) {
  const s = String(value || '').trim().toLowerCase();
  return s === 'standalone' ? 'standalone' : 'agency';
}

export const headquartersAuthService = {
  async registerWorkspaceUserAndProvisionTenant(data) {
    const collection = await getCollection();
    if (!collection) {
      throw new Error('Headquarters database is not configured');
    }

    const normalizedEmail = normalizeEmail(data?.email);
    const normalizedPassword = normalizeLookupValue(data?.password);
    const normalizedName = normalizeLookupValue(data?.name) || normalizedEmail;
    const normalizedLoginId = normalizeLookupValue(data?.loginId) || normalizedEmail;
    const organizationType = normalizeOrgType(data?.organizationType);
    const subscriptionPlan = normalizeSubscriptionPlanForHq(data?.subscriptionPlan);
    const productLine = data?.productLine ? normalizeProductLine(data.productLine) : '';
    const enabledModules = normalizeEnabledModules(data?.enabledModules);
    const phase1CommonPoolEnabled = normalizePhase1CommonPoolEnabled(
      data?.phase1CommonPoolEnabled === undefined ? true : data.phase1CommonPoolEnabled,
    );

    if (!normalizedEmail || !normalizedPassword) {
      throw new Error('Email and password are required');
    }

    const existingUser = await collection.findOne({
      email: normalizedEmail,
    });
    if (existingUser) {
      if (existingUser.isDeleted) {
        throw new Error(
          'This user is in Recycle Bin. Restore it from HQ Recycle Bin, or delete it forever first.',
        );
      }
      throw new Error('User already exists');
    }

    const existingLogin = await collection.findOne({
      loginId: normalizedLoginId,
    });
    if (existingLogin) {
      if (existingLogin.isDeleted) {
        throw new Error(
          'This login ID is in Recycle Bin. Restore it from HQ Recycle Bin, or delete it forever first.',
        );
      }
      throw new Error('Login ID already in use');
    }

    const provisioning = await resolveProvisioningTenant(collection, normalizedEmail);
    const tenantDbName = provisioning.tenantDbName;
    const tenantDatabaseUrl = provisioning.tenantDatabaseUrl;

    const now = new Date();
    const organizationName = normalizeLookupValue(data?.organizationName);
    const signupSource = normalizeLookupValue(data?.signupSource);
    const newDocument = {
      name: normalizedName,
      email: normalizedEmail,
      loginId: normalizedLoginId,
      password: normalizedPassword,
      organizationType,
      subscriptionPlan,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      companyId: tenantDbName,
      tenantDbName,
      tenantDatabaseUrl,
      tenantProvisioningMode: provisioning.provisioningMode,
      ...(organizationName ? { organizationName } : {}),
      ...(signupSource ? { signupSource } : {}),
      ...(productLine ? { productLine } : {}),
      ...(enabledModules.length ? { enabledModules } : {}),
      phase1CommonPoolEnabled,
      createdAt: now,
      updatedAt: now,
    };

    const { insertedId } = await collection.insertOne(newDocument);

    // Directory mapping so Phase 2 /login without ?tenantDbName= still resolves the workspace.
    await this.upsertTenantUserDirectoryEntry({
      email: normalizedEmail,
      loginId: normalizedLoginId,
      tenantDbName,
    });

    return normalizeHeadquartersUser({
      ...newDocument,
      _id: insertedId,
    });
  },

  async ensureTenantProvisioning(userOrEmail) {
    const collection = await getCollection();
    if (!collection) return null;

    const email = normalizeEmail(userOrEmail);
    if (!email) return null;

    const user = await collection.findOne({ email, isDeleted: { $ne: true } });
    if (!user) return null;

    let tenantDbName = normalizeLookupValue(user.tenantDbName);
    let wasCreated = false;

    if (!tenantDbName) {
      tenantDbName = await getNextTenantDatabaseName(collection, email);
      wasCreated = true;
    }

    try {
      await ensureTenantSchema(tenantDbName);
    } catch (error) {
      if (!isCollectionLimitError(error)) {
        throw error;
      }

      const reusableTenantDbName = await findReusableTenantDbName(collection);
      if (reusableTenantDbName) {
        tenantDbName = reusableTenantDbName;
      } else {
        const sharedTenantDbName = getSharedTenantDbName();
        try {
          await ensureTenantSchema(sharedTenantDbName);
          tenantDbName = sharedTenantDbName;
        } catch (sharedSchemaError) {
          if (isCollectionLimitError(sharedSchemaError)) {
            throw new Error(
              'MongoDB Atlas collection limit reached (500/500). No reusable tenant found for fallback provisioning.'
            );
          }
          throw sharedSchemaError;
        }
      }
    }

    const tenantDatabaseUrl = buildTenantDatabaseUrl(tenantDbName);
    await collection.updateOne(
      { _id: user._id },
      {
        $set: {
          role: normalizeRole(user.role || 'SUPER_ADMIN') || 'SUPER_ADMIN',
          status: normalizeStatus(user.status || 'ACTIVE') || 'ACTIVE',
          companyId: tenantDbName,
          tenantDbName,
          tenantDatabaseUrl,
          updatedAt: new Date(),
        },
      }
    );

    return {
      tenantDbName,
      tenantDatabaseUrl,
      wasCreated,
    };
  },

  async findActiveSuperAdminByCredentials(loginIdOrEmail, password) {
    const collection = await getCollection();
    if (!collection) return null;

    const normalizedIdentifier = normalizeLookupValue(loginIdOrEmail);
    const normalizedEmail = normalizeEmail(loginIdOrEmail);
    const normalizedPassword = normalizeLookupValue(password);

    const document = await collection.findOne({
      $or: [
        { email: normalizedEmail },
        { email: normalizeEmail(normalizedIdentifier) },
        { loginId: normalizedIdentifier },
      ],
      password: normalizedPassword,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    });

    return normalizeHeadquartersUser(document);
  },

  /**
   * HQ bootstrap (`/hq/setup`) must also write the headquarters directory.
   * Prisma SUPER_ADMIN in `template` is not enough — `/auth/login` looks here first.
   */
  async ensureHeadquartersOperatorRecord({
    name,
    email,
    loginId,
    password,
    tenantDbName,
    organizationName,
  }) {
    const collection = await getCollection();
    if (!collection) {
      throw new Error('Headquarters database is not configured');
    }

    const normalizedEmail = normalizeEmail(email);
    const normalizedLoginId = normalizeLookupValue(loginId) || normalizedEmail;
    const normalizedPassword = normalizeLookupValue(password);
    const normalizedName = normalizeLookupValue(name) || normalizedEmail;
    const resolvedTenant = normalizeLookupValue(tenantDbName) || 'template';
    if (!normalizedEmail || !normalizedPassword) {
      throw new Error('Email and password are required');
    }

    const now = new Date();
    const tenantDatabaseUrl = buildTenantDatabaseUrl(resolvedTenant);
    await collection.updateOne(
      { email: normalizedEmail },
      {
        $set: {
          name: normalizedName,
          email: normalizedEmail,
          loginId: normalizedLoginId,
          password: normalizedPassword,
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          companyId: resolvedTenant,
          tenantDbName: resolvedTenant,
          tenantDatabaseUrl,
          organizationName: normalizeLookupValue(organizationName) || normalizedName,
          organizationType: 'agency',
          productLine: 'crm',
          phase1CommonPoolEnabled: true,
          updatedAt: now,
        },
        $unset: { isDeleted: '', deletedAt: '' },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    await this.upsertTenantUserDirectoryEntry({
      email: normalizedEmail,
      loginId: normalizedLoginId,
      tenantDbName: resolvedTenant,
    });

    return this.findActiveSuperAdminByCredentials(normalizedEmail, normalizedPassword);
  },

  async findActiveSuperAdminById(id) {
    const collection = await getCollection();
    if (!collection || !id || !ObjectId.isValid(id)) return null;

    const document = await collection.findOne({
      _id: new ObjectId(id),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    });

    return normalizeHeadquartersUser(document);
  },

  async listTenants() {
    const collection = await getCollection();
    if (!collection) return [];
    const docs = await collection
      .find(
        { isDeleted: { $ne: true } },
        {
          projection: {
            password: 0,
          },
        }
      )
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return docs.map((doc) => normalizeHeadquartersUser(doc)).filter(Boolean);
  },

  async findTenantByDbName(tenantDbName) {
    const collection = await getCollection();
    const dbName = String(tenantDbName || '').trim();
    if (!collection || !dbName) return null;
    // Prefer the most recently updated HQ workspace for this DB so tab changes
    // (enabledModules) win over stale sibling / shared-DB records.
    const docs = await collection
      .find({ tenantDbName: dbName, isDeleted: { $ne: true } })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(1)
      .toArray();
    return normalizeHeadquartersUser(docs[0] || null);
  },

  /**
   * HQ Users tab: include workspace login password (stored on HQ tenant doc).
   * listTenants intentionally strips password — this is the support-only read path.
   */
  async findTenantLoginSecretsByDbName(tenantDbName) {
    const collection = await getCollection();
    const dbName = String(tenantDbName || '').trim();
    if (!collection || !dbName) return null;
    const docs = await collection
      .find({ tenantDbName: dbName, isDeleted: { $ne: true } })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(1)
      .toArray();
    const document = docs[0];
    if (!document) return null;
    return {
      id: String(document._id),
      name: String(document.name || document.fullName || document.email || ''),
      email: String(document.email || ''),
      loginId: String(document.loginId || document.email || ''),
      password: String(document.password || ''),
      tenantDbName: String(document.tenantDbName || ''),
      status: String(document.status || 'ACTIVE'),
      organizationName: String(document.organizationName || '').trim(),
    };
  },

  /**
   * Resolve HQ tab entitlements for a live Phase 2 session.
   * Prefer the logged-in HQ owner email when present; else latest row for tenantDbName.
   */
  async findTenantModulesForSession({ email, tenantDbName } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail) {
      const byEmail = await this.findWorkspaceUserByEmail(normalizedEmail);
      if (byEmail) {
        const emailDb = String(byEmail.tenantDbName || '').trim();
        const sessionDb = String(tenantDbName || '').trim();
        if (!sessionDb || !emailDb || emailDb === sessionDb) {
          return this.ensureLegacyHrmsDefaultForWorkspaceUser(byEmail);
        }
      }
    }
    const byDb = await this.findTenantByDbName(tenantDbName);
    return this.ensureLegacyHrmsDefaultForWorkspaceUser(byDb);
  },

  async findWorkspaceUserByJobsApiKey(apiKey) {
    const collection = await getCollection();
    const key = String(apiKey || '').trim();
    if (!collection || !key) return null;
    const doc = await collection.findOne({
      jobsApiKey: key,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(doc);
  },

  async issueJobsApiKeyForEmail(email) {
    const collection = await getCollection();
    const normalizedEmail = normalizeEmail(email);
    if (!collection || !normalizedEmail) {
      throw new Error('Tenant email is required');
    }
    let jobsApiKey = '';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = `hryj_${crypto.randomBytes(24).toString('base64url')}`;
      const clash = await collection.findOne({ jobsApiKey: candidate });
      if (!clash) {
        jobsApiKey = candidate;
        break;
      }
    }
    if (!jobsApiKey) throw new Error('Could not generate a unique jobs API key');
    const issuedAt = new Date();
    const result = await collection.updateOne(
      { email: normalizedEmail, isDeleted: { $ne: true } },
      { $set: { jobsApiKey, jobsApiKeyIssuedAt: issuedAt, updatedAt: issuedAt } },
    );
    if (!result.matchedCount) throw new Error('Tenant not found');
    const doc = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(doc);
  },

  async revokeJobsApiKeyForEmail(email) {
    const collection = await getCollection();
    const normalizedEmail = normalizeEmail(email);
    if (!collection || !normalizedEmail) {
      throw new Error('Tenant email is required');
    }
    const result = await collection.updateOne(
      { email: normalizedEmail, isDeleted: { $ne: true } },
      {
        $unset: { jobsApiKey: '', jobsApiKeyIssuedAt: '' },
        $set: { updatedAt: new Date() },
      },
    );
    if (!result.matchedCount) throw new Error('Tenant not found');
    const doc = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(doc);
  },

  async findWorkspaceUserByEmail(email) {
    const collection = await getCollection();
    const normalizedEmail = normalizeEmail(email);
    if (!collection || !normalizedEmail) return null;
    const doc = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(doc);
  },

  /**
   * Move a workspace user off a reserved platform DB (e.g. adm01) onto a
   * dedicated or shared trial tenant. Used when COLLECTION_LIMIT_REUSE wrongly
   * parked try-free accounts inside the HQ admin workspace.
   */
  async rehomeWorkspaceUserOffPlatformTenant(email) {
    const collection = await getCollection();
    const normalizedEmail = normalizeEmail(email);
    if (!collection || !normalizedEmail) {
      throw new Error('Email is required to rehome tenant');
    }

    const existing = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    if (!existing) {
      throw new Error('Workspace user not found');
    }

    const previousTenant = normalizeLookupValue(existing.tenantDbName);
    if (!isReservedPlatformTenantDbName(previousTenant)) {
      return normalizeHeadquartersUser(existing);
    }

    const provisioning = await resolveProvisioningTenant(collection, normalizedEmail);
    if (isReservedPlatformTenantDbName(provisioning.tenantDbName)) {
      throw new Error(
        `Cannot rehome ${normalizedEmail}: provisioning still resolved to reserved tenant "${provisioning.tenantDbName}"`,
      );
    }
    if (provisioning.tenantDbName === previousTenant) {
      throw new Error(
        `Cannot rehome ${normalizedEmail}: still mapped to platform tenant "${previousTenant}"`,
      );
    }

    const now = new Date();
    await collection.updateOne(
      { _id: existing._id },
      {
        $set: {
          tenantDbName: provisioning.tenantDbName,
          companyId: provisioning.tenantDbName,
          tenantDatabaseUrl: provisioning.tenantDatabaseUrl,
          tenantProvisioningMode: provisioning.provisioningMode,
          updatedAt: now,
        },
      },
    );

    await this.upsertTenantUserDirectoryEntry({
      email: normalizedEmail,
      loginId: existing.loginId,
      tenantDbName: provisioning.tenantDbName,
    });

    const updated = await collection.findOne({ _id: existing._id });
    console.info(
      `[headquarters] rehomed ${normalizedEmail} from ${previousTenant} → ${provisioning.tenantDbName} (${provisioning.provisioningMode})`,
    );
    return normalizeHeadquartersUser(updated);
  },

  async updateWorkspacePasswordForEmail(email, password) {
    const collection = await getCollection();
    const normalizedEmail = normalizeEmail(email);
    const normalizedPassword = normalizeLookupValue(password);
    if (!collection || !normalizedEmail || !normalizedPassword) {
      throw new Error('Email and password are required');
    }
    await collection.updateOne(
      { email: normalizedEmail },
      { $set: { password: normalizedPassword, updatedAt: new Date() } },
    );
    const doc = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(doc);
  },

  async setTenantPauseForEmail(email, paused, pausedBy) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) return null;

    const status = paused ? 'PAUSED' : 'ACTIVE';
    const update = paused
      ? {
          $set: {
            status,
            pausedAt: new Date(),
            pausedBy: String(pausedBy || '').trim(),
            updatedAt: new Date(),
          },
        }
      : {
          $set: { status, updatedAt: new Date() },
          $unset: { pausedAt: '', pausedBy: '' },
        };

    await collection.updateOne(
      { email: normalizedEmail, isDeleted: { $ne: true } },
      update,
    );
    const updated = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(updated);
  },

  isTenantPaused(tenant) {
    return String(tenant?.status || 'ACTIVE').toUpperCase() === 'PAUSED';
  },

  async setSubscriptionPlanForEmail(email, plan) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    const normalizedPlan = normalizeSubscriptionPlanForHq(plan);
    if (!normalizedEmail) return null;
    await collection.updateOne(
      { email: normalizedEmail },
      { $set: { subscriptionPlan: normalizedPlan, updatedAt: new Date() } }
    );
    const updated = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(updated);
  },

  async setSignupSourceForEmail(email, signupSource) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    const source = normalizeLookupValue(signupSource);
    if (!normalizedEmail || !source) return null;
    await collection.updateOne(
      { email: normalizedEmail },
      { $set: { signupSource: source, updatedAt: new Date() } },
    );
    const updated = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(updated);
  },

  /**
   * Update CRM/Recruitment product line + enabled Phase 2 tabs for an existing tenant.
   */
  async setEnabledModulesForEmail(
    email,
    { productLine, enabledModules, phase1CommonPoolEnabled, hrmsDefaultApplied = true } = {},
  ) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) return null;
    const modules = normalizeEnabledModules(enabledModules);
    const line = productLine ? normalizeProductLine(productLine) : '';
    const $set = {
      enabledModules: modules,
      modulesRestricted: true,
      // Intentional HQ writes stop the one-time legacy “turn HRMS on” migration.
      hrmsDefaultApplied: hrmsDefaultApplied !== false,
      updatedAt: new Date(),
    };
    if (line) $set.productLine = line;
    if (phase1CommonPoolEnabled !== undefined) {
      $set.phase1CommonPoolEnabled = phase1CommonPoolEnabled !== false;
    }
    await collection.updateOne({ email: normalizedEmail }, { $set });
    const updated = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(updated);
  },

  /**
   * One-time: existing HQ tenants with a module list but no `hrms` get HRMS enabled.
   * Skipped after HQ saves modules (hrmsDefaultApplied) so CRM-only stays CRM-only.
   */
  async ensureLegacyHrmsDefaultForWorkspaceUser(user) {
    if (!user?.email) return user;
    const modules = Array.isArray(user.enabledModules) ? user.enabledModules : [];
    const restricted = Boolean(user.modulesRestricted) || modules.length > 0;
    if (
      !restricted ||
      modules.length === 0 ||
      modules.includes('hrms') ||
      user.hrmsDefaultApplied === true
    ) {
      return user;
    }
    const nextModules = [...modules, 'hrms'];
    return this.setEnabledModulesForEmail(user.email, {
      productLine: user.productLine || undefined,
      enabledModules: nextModules,
      phase1CommonPoolEnabled: user.phase1CommonPoolEnabled,
      hrmsDefaultApplied: true,
    });
  },

  async setOrganizationNameForEmail(email, organizationName) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    const name = String(organizationName || '').trim();
    if (!normalizedEmail) return null;
    if (name.length < 2) {
      throw new Error('Company name must be at least 2 characters');
    }
    const existing = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    if (!existing) return null;
    const tenantDbName = String(existing.tenantDbName || '').trim();
    const filter = tenantDbName
      ? {
          isDeleted: { $ne: true },
          $or: [{ email: normalizedEmail }, { tenantDbName }],
        }
      : { email: normalizedEmail, isDeleted: { $ne: true } };
    await collection.updateMany(filter, {
      $set: { organizationName: name, updatedAt: new Date() },
    });
    const updated = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    return normalizeHeadquartersUser(updated);
  },

  async setCoinsForEmail(email, coins) {
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) return null;
    const next = Math.max(0, Math.floor(Number(coins) || 0));
    const existing = await collection.findOne({ email: normalizedEmail });
    if (!existing) return null;
    const plan = normalizeSubscriptionPlanForHq(existing.subscriptionPlan) || { name: 'Custom' };
    plan.coins = next;
    await collection.updateOne(
      { email: normalizedEmail },
      { $set: { subscriptionPlan: plan, updatedAt: new Date() } }
    );
    const updated = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(updated);
  },

  async incrementCoinsForEmail(email, amount) {
    const add = Math.max(0, Math.floor(Number(amount) || 0));
    if (add <= 0) return null;
    const collection = await getCollection();
    if (!collection) return null;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) return null;
    const existing = await collection.findOne({ email: normalizedEmail });
    if (!existing) return null;
    const plan = normalizeSubscriptionPlanForHq(existing.subscriptionPlan) || { name: 'Custom' };
    const current = Math.max(0, Number(plan.coins) || 0);
    plan.coins = current + add;
    await collection.updateOne(
      { email: normalizedEmail },
      { $set: { subscriptionPlan: plan, updatedAt: new Date() } }
    );
    const updated = await collection.findOne({ email: normalizedEmail });
    return normalizeHeadquartersUser(updated);
  },

  async setCoinsForTenantDb(tenantDbName, coins) {
    const collection = await getCollection();
    if (!collection) return null;
    const dbName = String(tenantDbName || '').trim();
    if (!dbName) return null;
    const next = Math.max(0, Math.floor(Number(coins) || 0));
    const existing = await collection.findOne({ tenantDbName: dbName });
    if (!existing) return null;
    const plan = normalizeSubscriptionPlanForHq(existing.subscriptionPlan) || { name: 'Custom' };
    plan.coins = next;
    await collection.updateOne(
      { _id: existing._id },
      { $set: { subscriptionPlan: plan, updatedAt: new Date() } }
    );
    const updated = await collection.findOne({ _id: existing._id });
    return normalizeHeadquartersUser(updated);
  },

  /**
   * Delete a provisioned tenant: removes the HQ workspace user, the directory
   * mapping(s), and (when `dropDatabase` is true) the tenant's MongoDB
   * database. Returns metadata describing what was removed.
   *
   * Designed to be safe when the tenant or its database was already manually
   * cleaned up — every step is independently best-effort.
   */
  async deleteTenantByEmail(email, { dropDatabase = true } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      throw new Error('email is required');
    }

    const workspaceCollection = await getCollection();
    if (!workspaceCollection) {
      throw new Error('Headquarters database is not configured');
    }

    const existing = await workspaceCollection.findOne({ email: normalizedEmail });
    if (!existing) {
      return { deleted: false, email: normalizedEmail };
    }

    const tenantDbName = String(existing.tenantDbName || '').trim();

    // 1) Drop tenant database if requested. The HQ database itself is left
    //    alone — only the tenant's data store is wiped.
    let databaseDropped = false;
    if (dropDatabase && tenantDbName) {
      try {
        const client = await getHeadquartersClient();
        if (client) {
          const tenantDb = client.db(tenantDbName);
          await tenantDb.dropDatabase();
          databaseDropped = true;
        }
      } catch (err) {
        console.warn(
          `[headquarters] failed to drop tenant database ${tenantDbName}:`,
          err?.message || err
        );
      }
    }

    // 2) Remove the directory mapping(s) for this tenant so plain-login can
    //    no longer route to a now-defunct tenant.
    try {
      const directory = await getTenantUserDirectoryCollection();
      if (directory) {
        const filter = tenantDbName
          ? { $or: [{ email: normalizedEmail }, { tenantDbName }] }
          : { email: normalizedEmail };
        await directory.deleteMany(filter);
      }
    } catch (err) {
      console.warn('[headquarters] failed to clear directory mapping:', err?.message || err);
    }

    // 3) Remove the HQ workspace-user record itself.
    await workspaceCollection.deleteOne({ _id: existing._id });

    return {
      deleted: true,
      email: normalizedEmail,
      tenantDbName: tenantDbName || null,
      databaseDropped,
    };
  },

  async listDeletedTenants() {
    const collection = await getCollection();
    if (!collection) return [];
    const docs = await collection
      .find({ isDeleted: true }, { projection: { password: 0 } })
      .sort({ deletedAt: -1, _id: -1 })
      .toArray();
    return docs.map((doc) => normalizeHeadquartersUser(doc)).filter(Boolean);
  },

  async softDeleteTenantByEmail(email, actor = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) throw new Error('email is required');
    const collection = await getCollection();
    if (!collection) throw new Error('Headquarters database is not configured');

    const existing = await collection.findOne({
      email: normalizedEmail,
      isDeleted: { $ne: true },
    });
    if (!existing) {
      return { deleted: false, email: normalizedEmail };
    }

    const now = new Date();
    await collection.updateOne(
      { _id: existing._id },
      {
        $set: {
          isDeleted: true,
          deletedAt: now,
          deletedBy: String(actor?.email || actor?.name || '').trim(),
          status: 'DELETED',
          updatedAt: now,
        },
      },
    );

    try {
      const directory = await getTenantUserDirectoryCollection();
      if (directory) {
        const tenantDbName = String(existing.tenantDbName || '').trim();
        const filter = tenantDbName
          ? { $or: [{ email: normalizedEmail }, { tenantDbName }] }
          : { email: normalizedEmail };
        await directory.updateMany(filter, {
          $set: { isDeleted: true, deletedAt: now, updatedAt: now },
        });
      }
    } catch (err) {
      console.warn('[headquarters] failed to mark directory deleted:', err?.message || err);
    }

    return {
      deleted: true,
      softDeleted: true,
      email: normalizedEmail,
      tenantDbName: String(existing.tenantDbName || '').trim() || null,
      databaseDropped: false,
    };
  },

  async restoreTenantByEmail(email) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) throw new Error('email is required');
    const collection = await getCollection();
    if (!collection) throw new Error('Headquarters database is not configured');

    const existing = await collection.findOne({ email: normalizedEmail, isDeleted: true });
    if (!existing) {
      return { restored: false, email: normalizedEmail };
    }

    const now = new Date();
    await collection.updateOne(
      { _id: existing._id },
      {
        $set: { status: 'ACTIVE', updatedAt: now },
        $unset: { isDeleted: '', deletedAt: '', deletedBy: '' },
      },
    );

    const tenantDbName = String(existing.tenantDbName || '').trim();
    if (tenantDbName) {
      await this.upsertTenantUserDirectoryEntry({
        email: existing.email,
        loginId: existing.loginId,
        tenantDbName,
      });
    }

    return {
      restored: true,
      email: normalizedEmail,
      tenantDbName: tenantDbName || null,
    };
  },

  /**
   * Persist the email/loginId → tenantDbName mapping in the HQ directory so
   * future plain-`/login` attempts (no `x-tenant-db-name` header) can route
   * the user to the correct tenant database.
   *
   * Best-effort — failures here must never break user-facing flows.
   */
  async upsertTenantUserDirectoryEntry({ email, loginId, tenantDbName }) {
    try {
      const collection = await getTenantUserDirectoryCollection();
      if (!collection) {
        console.warn('[headquarters] directory upsert skipped: collection unavailable');
        return;
      }
      const normalizedEmail = normalizeEmail(email);
      const normalizedLoginId = normalizeLookupValue(loginId);
      const normalizedLoginLower = normalizedLoginId
        ? normalizedLoginId.toLowerCase()
        : '';
      const normalizedTenant = normalizeLookupValue(tenantDbName);
      if (!normalizedTenant) {
        console.warn('[headquarters] directory upsert skipped: empty tenantDbName', {
          email: normalizedEmail || null,
          loginId: normalizedLoginId || null,
        });
        return;
      }
      if (!normalizedEmail && !normalizedLoginId) return;

      const now = new Date();
      const setDoc = {
        tenantDbName: normalizedTenant,
        updatedAt: now,
      };
      if (normalizedEmail) setDoc.email = normalizedEmail;
      // Store loginId lowercased when it looks email-like so plain /login matches.
      if (normalizedLoginId) {
        setDoc.loginId = normalizedLoginId.includes('@')
          ? normalizedLoginLower || normalizedLoginId
          : normalizedLoginId;
      }

      const or = [];
      if (normalizedEmail) or.push({ email: normalizedEmail });
      if (normalizedLoginId) {
        or.push({ loginId: normalizedLoginId });
        if (normalizedLoginLower && normalizedLoginLower !== normalizedLoginId) {
          or.push({ loginId: normalizedLoginLower });
        }
      }

      const existing = await collection.findOne({ $or: or });
      if (existing?._id) {
        await collection.updateOne(
          { _id: existing._id },
          {
            $set: setDoc,
            $unset: { isDeleted: '', deletedAt: '' },
          },
        );
      } else {
        await collection.insertOne({
          ...setDoc,
          createdAt: now,
        });
      }
    } catch (error) {
      // Do not break user-facing flows, but log so missing mappings are visible.
      console.warn(
        '[headquarters] directory upsert failed:',
        error?.message || error,
      );
    }
  },

  /**
   * Resolve the tenantDbName for a given email or loginId by consulting the
   * HQ directory. Returns an empty string when the user is unknown so callers
   * can fall through to existing logic.
   */
  async findTenantDbNameForUser(identifier) {
    try {
      const normalized = normalizeLookupValue(identifier);
      if (!normalized) return '';
      const normalizedEmail = normalizeEmail(identifier);
      const normalizedLogin = normalized.toLowerCase();

      const directory = await getTenantUserDirectoryCollection();
      if (directory) {
        const filters = [];
        if (normalizedEmail) filters.push({ email: normalizedEmail });
        filters.push({ loginId: normalized });
        filters.push({ loginId: normalizedLogin });

        const document = await directory.findOne({
          $or: filters,
          isDeleted: { $ne: true },
        });
        const fromDir = normalizeLookupValue(document?.tenantDbName);
        if (fromDir) return fromDir;
      }

      // Fallback: HQ workspace users (covers try-free tenants created before directory upsert).
      const workspace = await getCollection();
      if (workspace) {
        const or = [{ loginId: normalized }, { loginId: normalizedLogin }];
        if (normalizedEmail) or.push({ email: normalizedEmail });
        const hqUser = await workspace.findOne({
          $or: or,
          isDeleted: { $ne: true },
        });
        const fromHq = normalizeLookupValue(hqUser?.tenantDbName);
        if (fromHq) {
          await this.upsertTenantUserDirectoryEntry({
            email: hqUser.email || normalizedEmail,
            loginId: hqUser.loginId || normalized,
            tenantDbName: fromHq,
          });
          return fromHq;
        }
      }

      return '';
    } catch (error) {
      return '';
    }
  },

  /**
   * Distinct tenant DB names from HQ registries (workspace users + user directory).
   */
  async listDistinctTenantDbNames() {
    const names = new Set();
    try {
      const collection = await getCollection();
      if (collection) {
        const fromWorkspace = await collection.distinct('tenantDbName', {
          tenantDbName: { $exists: true, $nin: [null, ''] },
          isDeleted: { $ne: true },
        });
        for (const n of fromWorkspace) {
          const v = normalizeLookupValue(n);
          if (v) names.add(v);
        }
      }
    } catch {
      /* ignore */
    }
    try {
      const directory = await getTenantUserDirectoryCollection();
      if (directory) {
        const fromDirectory = await directory.distinct('tenantDbName', {
          tenantDbName: { $exists: true, $nin: [null, ''] },
          isDeleted: { $ne: true },
        });
        for (const n of fromDirectory) {
          const v = normalizeLookupValue(n);
          if (v) names.add(v);
        }
      }
    } catch {
      /* ignore */
    }
    return [...names];
  },

  /**
   * Full Mongo listDatabases fallback — catches tenant DBs that never made it
   * into HQ registry rows (legacy / partial provisioning).
   */
  async listTenantDbNamesFromMongo() {
    try {
      const client = await getHeadquartersClient();
      if (!client) return [];
      const SYSTEM = new Set(['admin', 'local', 'config']);
      let hqDbName = '';
      try {
        if (env.HEADQUARTERS_DATABASE_URL) {
          hqDbName = normalizeLookupValue(new URL(env.HEADQUARTERS_DATABASE_URL).pathname.replace(/^\//, ''));
        }
      } catch {
        hqDbName = '';
      }
      const { databases } = await client.db().admin().listDatabases({ nameOnly: true });
      const out = [];
      for (const row of databases || []) {
        const name = normalizeLookupValue(row?.name);
        if (!name || SYSTEM.has(name)) continue;
        // Keep HQ DB itself only if it also hosts tenant UserCredential rows.
        out.push(name);
      }
      // Prefer real tenants: put HQ db last so workspace DBs are tried first.
      if (hqDbName) {
        out.sort((a, b) => {
          if (a === hqDbName) return 1;
          if (b === hqDbName) return -1;
          return a.localeCompare(b);
        });
      }
      return out;
    } catch {
      return [];
    }
  },

  async scanTenantsForCredential(identifier, tenants) {
    const normalizedLogin = normalizeLookupValue(identifier);
    const normalizedEmail = normalizeEmail(identifier);
    if (!normalizedLogin && !normalizedEmail) return '';
    const seen = new Set();
    for (const raw of tenants || []) {
      const tenantDbName = normalizeLookupValue(raw);
      if (!tenantDbName || seen.has(tenantDbName)) continue;
      seen.add(tenantDbName);
      let found = false;
      try {
        found = await runWithTenantContext(tenantDbName, async () => {
          const or = [];
          if (normalizedLogin) {
            or.push({ loginId: normalizedLogin });
            or.push({ loginId: normalizedLogin.toLowerCase() });
          }
          if (normalizedEmail) {
            or.push({ user: { email: normalizedEmail } });
          }
          if (!or.length) return false;
          const cred = await prisma.userCredential.findFirst({
            where: { OR: or },
            select: { id: true },
          });
          return Boolean(cred);
        });
      } catch {
        // Missing DB / schema — skip and continue scanning.
        found = false;
      }
      if (found) {
        await this.upsertTenantUserDirectoryEntry({
          email: normalizedEmail || undefined,
          loginId: normalizedLogin || undefined,
          tenantDbName,
        });
        return tenantDbName;
      }
    }
    return '';
  },

  /**
   * Find the workspace where this user id AND password match.
   * Skips the tenant already tried so a wrong directory row does not block login.
   */
  async findTenantDbNameForUserByPassword(identifier, password, skipTenant = '') {
    const plain = String(password || '');
    if (!plain) return '';
    const normalizedLogin = normalizeLookupValue(identifier);
    const normalizedEmail = normalizeEmail(identifier);
    if (!normalizedLogin && !normalizedEmail) return '';
    const skip = normalizeLookupValue(skipTenant);

    let tenants = [];
    try {
      const registryTenants = await this.listDistinctTenantDbNames();
      const mongoTenants = await this.listTenantDbNamesFromMongo();
      const seen = new Set();
      tenants = [...registryTenants, ...mongoTenants].filter((raw) => {
        const name = normalizeLookupValue(raw);
        if (!name || name === skip || seen.has(name)) return false;
        seen.add(name);
        return true;
      });
    } catch {
      return '';
    }

    let bcrypt;
    try {
      bcrypt = (await import('bcryptjs')).default;
    } catch {
      return '';
    }

    for (const tenantDbName of tenants) {
      let matched = false;
      try {
        matched = await runWithTenantContext(tenantDbName, async () => {
          const or = [];
          if (normalizedLogin) {
            or.push({ loginId: normalizedLogin });
            or.push({ loginId: normalizedLogin.toLowerCase() });
          }
          if (normalizedEmail) {
            or.push({ user: { email: normalizedEmail } });
          }
          if (or.length) {
            const creds = await prisma.userCredential.findMany({
              where: { OR: or },
              take: 8,
              select: {
                hashedPassword: true,
                user: { select: { status: true, isActive: true } },
              },
            });
            for (const cred of creds) {
              const status = String(cred?.user?.status || '').toUpperCase();
              if (status === 'INACTIVE' || cred?.user?.isActive === false) continue;
              if (!cred?.hashedPassword) continue;
              if (await bcrypt.compare(plain, cred.hashedPassword)) return true;
            }
          }
          if (!normalizedEmail) return false;
          const legacy = await prisma.user.findUnique({
            where: { email: normalizedEmail },
            select: { passwordHash: true, status: true, isActive: true },
          });
          if (!legacy?.passwordHash) return false;
          if (legacy.isActive === false) return false;
          if (String(legacy.status || '').toUpperCase() === 'INACTIVE') return false;
          return bcrypt.compare(plain, legacy.passwordHash);
        });
      } catch {
        matched = false;
      }
      if (!matched) continue;
      await this.upsertTenantUserDirectoryEntry({
        email: normalizedEmail || undefined,
        loginId: normalizedLogin || undefined,
        tenantDbName,
      });
      return tenantDbName;
    }
    return '';
  },

  /**
   * When `_tenant_user_directory` has no row (or HQ map is stale), scan known
   * tenants then every Mongo DB for a matching `UserCredential` so plain
   * `/login` still routes to the correct workspace.
   */
  async findTenantDbNameForUserByCredentialScan(identifier) {
    try {
      const normalizedLogin = normalizeLookupValue(identifier);
      const normalizedEmail = normalizeEmail(identifier);
      if (!normalizedLogin && !normalizedEmail) return '';

      const registryTenants = await this.listDistinctTenantDbNames();
      const fromRegistry = await this.scanTenantsForCredential(identifier, registryTenants);
      if (fromRegistry) return fromRegistry;

      const mongoTenants = await this.listTenantDbNamesFromMongo();
      const remaining = mongoTenants.filter((n) => !registryTenants.includes(n));
      return this.scanTenantsForCredential(identifier, remaining);
    } catch (error) {
      return '';
    }
  },
};
