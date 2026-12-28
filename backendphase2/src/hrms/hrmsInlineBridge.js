/**
 * Phase 2 → HRMS SSO for tenant modules (same model as CRM / Recruitment).
 *
 * Primary path: mint an HRMS JWT from the authenticated Phase 2 `req.user`
 * and ensure HRMS User / Employee / Tenant docs exist in that employer's
 * **tenant Mongo DB** (x-tenant-db-name / JWT tenantDbName).
 */
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { prisma, getActiveTenantDbName, runWithTenantContext } from '../config/prisma.js';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';
import { isTransientMongoDnsError, toStandardMongoUri } from '../utils/mongoSrvUri.js';
import { normalizePeoplePermissions } from './peoplePermissions.js';

let cachedClient = null;
let cachedUri = null;

const OID_KEYS = ['_id', 'tenantId', 'userId', 'orgUnitId', 'locationId'];

function resolveJwtSecret(env = process.env) {
  return (
    env.HRMS_JWT_SECRET ||
    env.JWT_ACCESS_SECRET ||
    env.JWT_SECRET ||
    'hrms-local-dev-secret'
  );
}

function resolveBridgeSecret(env = process.env) {
  return env.HRMS_BRIDGE_SECRET || resolveJwtSecret(env);
}

function normalizeMongoUrl(raw) {
  return String(raw || '').trim().replace(/^"|"$/g, '');
}

function baseClusterUrl() {
  const envBag = resolveHrmsChildEnv(process.env);
  return normalizeMongoUrl(envBag.DATABASE_URL);
}

function withDbName(mongoUrl, dbName) {
  if (!mongoUrl || !dbName) return mongoUrl || '';
  const cleaned = String(mongoUrl).trim();
  const qIndex = cleaned.indexOf('?');
  const base = qIndex >= 0 ? cleaned.slice(0, qIndex) : cleaned;
  const query = qIndex >= 0 ? cleaned.slice(qIndex) : '';
  const schemeIdx = base.indexOf('://');
  const pathStart = schemeIdx >= 0 ? base.indexOf('/', schemeIdx + 3) : base.indexOf('/');
  const withDb =
    pathStart >= 0 ? `${base.slice(0, pathStart)}/${dbName}` : `${base.replace(/\/$/, '')}/${dbName}`;
  return `${withDb}${query}`;
}

function dbNameFromUri(uri) {
  try {
    const cleaned = String(uri || '').trim().replace(/^"|"$/g, '');
    const noQuery = cleaned.split('?')[0];
    const parts = noQuery.split('/');
    const name = parts[parts.length - 1];
    return name && name !== '' && !name.includes('@') ? name : 'jobportal';
  } catch {
    return 'jobportal';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withMongoRetry(fn, attempts = 4) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isTransientMongoDnsError(error) || attempt === attempts - 1) throw error;
      await sleep(250 * (attempt + 1));
    }
  }
  throw lastError;
}

function encodeOid(value) {
  const raw = idStr(value);
  if (raw && /^[a-fA-F0-9]{24}$/.test(raw)) return { $oid: raw };
  return raw;
}

function isOidLike(value) {
  return (
    value != null &&
    (typeof value !== 'object' || value instanceof ObjectId || typeof value?.toHexString === 'function')
  );
}

function encodeFilter(filter = {}) {
  const out = { ...filter };
  for (const key of OID_KEYS) {
    if (isOidLike(out[key])) out[key] = encodeOid(out[key]);
  }
  if (out.email instanceof RegExp) {
    out.email = { $regex: out.email.source, $options: out.email.flags };
  }
  return out;
}

function decodeDoc(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const out = { ...doc };
  for (const key of OID_KEYS) {
    if (out[key] && typeof out[key] === 'object' && out[key].$oid) out[key] = out[key].$oid;
  }
  return out;
}

function encodeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { $date: value.toISOString() };
  }
  if (typeof value === 'string') {
    const parsed = new Date(value.replace(/^"+|"+$/g, ''));
    if (!Number.isNaN(parsed.getTime())) return { $date: parsed.toISOString() };
  }
  if (value && typeof value === 'object' && value.$date) return value;
  return value;
}

function encodeDoc(doc) {
  const out = { ...doc };
  for (const key of OID_KEYS) {
    if (isOidLike(out[key])) out[key] = encodeOid(out[key]);
  }
  for (const [key, value] of Object.entries(out)) {
    if (value instanceof Date || (typeof value === 'string' && /At$|Date$/.test(key))) {
      out[key] = encodeDate(value);
    }
  }
  return out;
}

function readDateValue(value) {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value.$date) {
    const parsed = new Date(typeof value.$date === 'string' ? value.$date : Number(value.$date));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'string') {
    const parsed = new Date(value.replace(/^"+|"+$/g, ''));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

async function healStringObjectIdDocs(tenantDbName, collection) {
  await withTenantPrisma(tenantDbName, async () => {
    if (typeof prisma?.$runCommandRaw !== 'function') return;
    const result = await prisma.$runCommandRaw({
      find: collection,
      filter: { _id: { $type: 'string' } },
      limit: 500,
    });
    const rows = result?.cursor?.firstBatch || [];
    for (const row of rows) {
      if (typeof row._id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(row._id)) continue;
      const healed = { ...row, _id: { $oid: row._id } };
      for (const key of OID_KEYS) {
        if (key === '_id') continue;
        if (typeof healed[key] === 'string' && /^[a-fA-F0-9]{24}$/.test(healed[key])) {
          healed[key] = { $oid: healed[key] };
        }
      }
      await prisma.$runCommandRaw({
        delete: collection,
        deletes: [{ q: { _id: row._id }, limit: 1 }],
      });
      try {
        await prisma.$runCommandRaw({
          insert: collection,
          documents: [healed],
        });
      } catch (insertErr) {
        // Restore original document if anything unexpected happens
        await prisma.$runCommandRaw({
          insert: collection,
          documents: [row],
        }).catch(() => {});
        throw insertErr;
      }
    }
  });
}

async function healStringDateFields(tenantDbName, collection, fields) {
  await withTenantPrisma(tenantDbName, async () => {
    if (typeof prisma?.$runCommandRaw !== 'function') return;
    const result = await prisma.$runCommandRaw({
      find: collection,
      filter: {
        $or: fields.map((field) => ({ [field]: { $type: 'string' } })),
      },
      projection: Object.fromEntries([['_id', 1], ...fields.map((field) => [field, 1])]),
      limit: 500,
    });
    const rows = result?.cursor?.firstBatch || [];
    for (const row of rows) {
      const set = {};
      for (const field of fields) {
        if (typeof row[field] !== 'string') continue;
        const parsed = readDateValue(row[field]) || new Date();
        set[field] = { $date: parsed.toISOString() };
      }
      if (!Object.keys(set).length) continue;
      await prisma.$runCommandRaw({
        update: collection,
        updates: [{ q: { _id: row._id }, u: { $set: set } }],
      });
    }
  });
}

async function withTenantPrisma(tenantDbName, fn) {
  const wanted = String(tenantDbName || '').trim();
  const active = String(getActiveTenantDbName() || '').trim();
  if (wanted && wanted !== active) {
    return runWithTenantContext(wanted, fn);
  }
  return fn();
}

function prismaCollections() {
  if (typeof prisma?.$runCommandRaw !== 'function') return null;
  return {
    async findOne(collection, filter) {
      const result = await prisma.$runCommandRaw({
        find: collection,
        filter: encodeFilter(filter),
        limit: 1,
      });
      return decodeDoc(result?.cursor?.firstBatch?.[0] || null);
    },
    async insertOne(collection, doc) {
      const _id = doc._id ? idStr(doc._id) : new ObjectId().toHexString();
      await prisma.$runCommandRaw({
        insert: collection,
        documents: [encodeDoc({ ...doc, _id })],
      });
      return { insertedId: idStr(_id) };
    },
    async updateOne(collection, filter, update) {
      const next = { ...update };
      if (next.$set) next.$set = encodeDoc(next.$set);
      await prisma.$runCommandRaw({
        update: collection,
        updates: [{ q: encodeFilter(filter), u: next }],
      });
    },
  };
}

async function getMongoDb(tenantDbName) {
  const base = baseClusterUrl();
  if (!base) throw new Error('Phase 2 DATABASE_URL not configured for HRMS bridge');

  const standardBase = await toStandardMongoUri(base);
  const uri = tenantDbName ? withDbName(standardBase, tenantDbName) : standardBase;
  if (cachedClient && cachedUri === standardBase) {
    return cachedClient.db(tenantDbName || dbNameFromUri(standardBase));
  }

  if (cachedClient) {
    try {
      await cachedClient.close();
    } catch {
      /* ignore */
    }
    cachedClient = null;
    cachedUri = null;
  }

  const client = new MongoClient(standardBase, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 12_000,
  });
  await client.connect();
  cachedClient = client;
  cachedUri = standardBase;
  return client.db(tenantDbName || dbNameFromUri(uri));
}

function toNativeIds(doc = {}) {
  const out = { ...doc };
  for (const key of OID_KEYS) {
    const raw = idStr(out[key]);
    if (raw && /^[a-fA-F0-9]{24}$/.test(raw)) out[key] = new ObjectId(raw);
  }
  return out;
}

async function getCollections(tenantDbName) {
  const run = (fn) => withTenantPrisma(tenantDbName, fn);
  const raw = prismaCollections();
  if (raw) {
    try {
      await run(() => raw.findOne('Tenant', { slug: '__hrms_bridge_ping__' }));
      return {
        findOne: (collection, filter) => run(() => raw.findOne(collection, filter)),
        insertOne: (collection, doc) => run(() => raw.insertOne(collection, doc)),
        updateOne: (collection, filter, update) => run(() => raw.updateOne(collection, filter, update)),
      };
    } catch (error) {
      if (isTransientMongoDnsError(error)) throw error;
      console.warn('[hrms-bridge] Prisma tenant access failed, trying direct Mongo:', error?.message || error);
    }
  }

  const db = await getMongoDb(tenantDbName);
  return {
    findOne: (collection, filter) => db.collection(collection).findOne(toNativeIds(filter)),
    insertOne: (collection, doc) => db.collection(collection).insertOne(toNativeIds(doc)),
    updateOne: (collection, filter, update) => {
      const next = { ...update };
      if (next.$set) next.$set = toNativeIds(next.$set);
      return db.collection(collection).updateOne(toNativeIds(filter), next);
    },
  };
}

function idStr(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof ObjectId) return value.toString();
  if (value?.$oid) return String(value.$oid);
  return String(value);
}

function mapPhase2RoleToHrms(role, roleName, phase2User) {
  const forced = String(phase2User?.forcedHrmsRole || phase2User?.peopleAccess?.hrmsRole || '')
    .trim()
    .toUpperCase();
  if (forced === 'ADMIN' || forced === 'HR' || forced === 'MANAGER' || forced === 'EMPLOYEE') {
    return forced;
  }
  const raw = `${roleName || ''} ${role || ''}`.toLowerCase();
  // Only true platform operators — tenant "Super Admin" must stay on tenant HRMS pages.
  if (
    raw.includes('platform_owner') ||
    raw.includes('platform-owner') ||
    raw.includes('platform owner') ||
    /\bplatform\b/.test(raw)
  ) {
    return 'PLATFORM_OWNER';
  }
  if (raw.includes('super admin') || raw.includes('superadmin') || raw.includes('admin')) {
    return 'ADMIN';
  }
  if (raw.includes('hr')) return 'HR';
  if (raw.includes('manager')) return 'MANAGER';
  return 'EMPLOYEE';
}

function mapEmployee(employee) {
  if (!employee) return null;
  return {
    id: idStr(employee._id || employee.id),
    employeeId: employee.employeeId || null,
    firstName: employee.firstName || null,
    lastName: employee.lastName || null,
    email: employee.email || null,
    designation: employee.designation || null,
    department: employee.department || null,
    locationId: idStr(employee.locationId),
    orgUnitId: idStr(employee.orgUnitId),
  };
}

function buildUserResponse(user, employee, tenantDbName) {
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : user.permissions && typeof user.permissions === 'object'
      ? user.permissions
      : [];
  return {
    id: idStr(user._id || user.id),
    email: user.email,
    role: user.role || 'EMPLOYEE',
    displayName: user.displayName || user.name || user.email,
    status: user.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    permissions,
    tenantId: idStr(user.tenantId),
    tenantDbName: tenantDbName || user.tenantDbName || null,
    orgUnitId: idStr(user.orgUnitId) || employee?.orgUnitId || null,
    employee: mapEmployee(employee),
    employeeId: employee?.employeeId || null,
  };
}

function slugify(value) {
  return String(value || 'tenant')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'tenant';
}

/**
 * Ensure HRMS collections exist in the employer tenant DB (CRM-like storage).
 */
async function ensureHrmsIdentityInTenantDb(tenantDbName, phase2User, displayName) {
  await healStringObjectIdDocs(tenantDbName, 'Tenant');
  await healStringObjectIdDocs(tenantDbName, 'User');
  await healStringObjectIdDocs(tenantDbName, 'Employee');
  await healStringDateFields(tenantDbName, 'User', ['createdAt', 'updatedAt']);
  await healStringDateFields(tenantDbName, 'Employee', ['createdAt', 'updatedAt', 'joiningDate', 'dateOfBirth']);
  await healStringDateFields(tenantDbName, 'Tenant', ['createdAt', 'updatedAt']);
  const cols = await getCollections(tenantDbName);
  const tenants = {
    findOne: (filter) => cols.findOne('Tenant', filter),
    insertOne: (doc) => cols.insertOne('Tenant', doc),
  };
  const users = {
    findOne: (filter) => cols.findOne('User', filter),
    insertOne: (doc) => cols.insertOne('User', doc),
    updateOne: (filter, update) => cols.updateOne('User', filter, update),
  };
  const employees = {
    findOne: (filter) => cols.findOne('Employee', filter),
    insertOne: (doc) => cols.insertOne('Employee', doc),
  };

  const email = String(phase2User.email).trim().toLowerCase();
  const roleName =
    phase2User.systemRole?.roleName ||
    (typeof phase2User.role === 'string' ? phase2User.role : phase2User.role?.name) ||
    '';
  const hrmsRole = mapPhase2RoleToHrms(phase2User.role, roleName, phase2User);
  const forcedPermissions = phase2User?.forcedHrmsPermissions || phase2User?.peopleAccess?.permissions || null;
  const applyGrantedAccess = Boolean(phase2User?.forcedHrmsRole || phase2User?.peopleAccess?.enabled);
  const name =
    displayName ||
    phase2User.name ||
    [phase2User.firstName, phase2User.lastName].filter(Boolean).join(' ') ||
    email;
  const now = new Date();

  const tenantSlug = slugify(tenantDbName || email.split('@')[1] || 'employer');
  let tenant = await tenants.findOne({ slug: tenantSlug });
  if (!tenant) {
    tenant = await tenants.findOne({ phase2TenantDbName: tenantDbName });
  }
  if (!tenant) {
    const insert = {
      name: tenantDbName || 'Employer',
      slug: tenantSlug,
      status: 'ACTIVE',
      packageKey: 'ENTERPRISE',
      maxUsers: 500,
      phase2TenantDbName: tenantDbName || null,
      createdAt: now,
      updatedAt: now,
    };
    const result = await tenants.insertOne(insert);
    tenant = { _id: result.insertedId, ...insert };
  }

  const tenantId = tenant._id;
  let user = await users.findOne({ email });
  if (!user) {
    const insert = {
      email,
      password: `phase2-bridge:${idStr(phase2User.id)}`,
      role: hrmsRole,
      displayName: name,
      status: 'ACTIVE',
      permissions: applyGrantedAccess
        ? normalizePeoplePermissions(hrmsRole, forcedPermissions)
        : normalizePeoplePermissions(hrmsRole),
      tenantId,
      orgUnitId: null,
      phase2UserId: String(phase2User.id),
      createdAt: now,
      updatedAt: now,
    };
    const result = await users.insertOne(insert);
    user = { _id: result.insertedId, ...insert };
  } else {
    const patch = {
      displayName: name,
      status: 'ACTIVE',
      tenantId,
      phase2UserId: String(phase2User.id),
      updatedAt: now,
    };
    // Team grants own the People role/permissions. Legacy SSO keeps the existing HRMS user as-is.
    if (applyGrantedAccess) {
      patch.role = hrmsRole;
      patch.permissions = normalizePeoplePermissions(hrmsRole, forcedPermissions);
    }
    await users.updateOne({ _id: user._id }, { $set: patch });
    user = {
      ...user,
      ...patch,
    };
  }

  let employee =
    (await employees.findOne({ userId: user._id })) ||
    (await employees.findOne({ email }));

  if (!employee) {
    const nameParts = name.split(/\s+/).filter(Boolean);
    const insert = {
      employeeId: `P2-${String(phase2User.id).slice(-8)}`,
      firstName: phase2User.firstName || nameParts[0] || 'User',
      lastName: phase2User.lastName || nameParts.slice(1).join(' ') || 'Member',
      userId: user._id,
      email,
      designation: phase2User.designation || roleName || hrmsRole,
      department: phase2User.department || 'General',
      joiningDate: now,
      status: 'ACTIVE',
      tenantId,
      totalLeaves: 12,
      createdAt: now,
      updatedAt: now,
    };
    // Avoid unique employeeId clash
    const clash = await employees.findOne({ employeeId: insert.employeeId });
    if (clash) insert.employeeId = `P2-${idStr(user._id).slice(-8)}`;
    const result = await employees.insertOne(insert);
    employee = { _id: result.insertedId, ...insert };
  }

  return { user, employee, tenantDbName, tenantId: idStr(tenantId) };
}

/**
 * Preferred path for CRM-like tenant modules: use the authenticated Phase 2 user.
 */
export async function bridgeFromPhase2User(phase2User, { displayName, secret } = {}) {
  const expected = resolveBridgeSecret();
  if (!secret || secret !== expected) {
    throw new Error('Invalid bridge secret');
  }
  if (!phase2User?.id || !phase2User?.email) {
    throw new Error('Phase 2 user missing from session');
  }

  const email = String(phase2User.email).trim().toLowerCase();
  const tenantDbName = phase2User.tenantDbName || phase2User.orgId || null;
  const name =
    displayName ||
    phase2User.name ||
    [phase2User.firstName, phase2User.lastName].filter(Boolean).join(' ') ||
    email;

  let user;
  let employee;
  let tenantId = null;

  if (tenantDbName) {
    const ensured = await withMongoRetry(() =>
      ensureHrmsIdentityInTenantDb(tenantDbName, phase2User, name),
    );
    user = ensured.user;
    employee = ensured.employee;
    tenantId = ensured.tenantId;
  } else {
    // No tenant header — still mint a session from Phase 2 identity (shared DB fallback).
    const roleName =
      phase2User.systemRole?.roleName ||
      (typeof phase2User.role === 'string' ? phase2User.role : phase2User.role?.name) ||
      '';
    const hrmsRole = mapPhase2RoleToHrms(phase2User.role, roleName, phase2User);
    user = {
      _id: phase2User.id,
      email,
      role: hrmsRole,
      displayName: name,
      status: 'ACTIVE',
      permissions: normalizePeoplePermissions(
        hrmsRole,
        phase2User?.forcedHrmsPermissions || phase2User?.peopleAccess?.permissions,
      ),
      tenantId: null,
      orgUnitId: null,
    };
    employee = {
      _id: phase2User.id,
      employeeId: String(phase2User.id),
      firstName: phase2User.firstName || name.split(/\s+/)[0] || 'User',
      lastName: phase2User.lastName || name.split(/\s+/).slice(1).join(' ') || '',
      email,
      designation: phase2User.designation || roleName || hrmsRole,
      department: phase2User.department || null,
      orgUnitId: null,
    };
  }

  const jwtSecret = resolveJwtSecret();
  const token = jwt.sign(
    {
      id: idStr(user._id || user.id),
      email,
      role: user.role || 'EMPLOYEE',
      employeeId: idStr(employee?._id || employee?.id),
      tenantId,
      tenantDbName,
      orgUnitId: idStr(user.orgUnitId),
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
      bridgedFrom: 'phase2',
      phase2Email: email,
      displayName: name,
    },
    jwtSecret,
    { expiresIn: '7d' },
  );

  return {
    token,
    user: buildUserResponse(user, employee, tenantDbName),
  };
}

async function findActiveUser(cols, email) {
  const hrmsUsers = {
    findOne: (filter) => cols.findOne('User', filter),
  };
  const hrmsEmployees = {
    findOne: (filter) => cols.findOne('Employee', filter),
  };
  const phase2Users = {
    findOne: (filter) => cols.findOne('users', filter),
  };

  let user = await hrmsUsers.findOne({ email, status: 'ACTIVE' });
  if (!user) {
    user =
      (await hrmsUsers.findOne({ email: 'superadmin@hrms.local', status: 'ACTIVE' })) ||
      (await hrmsUsers.findOne({ status: 'ACTIVE', role: 'ADMIN' })) ||
      (await hrmsUsers.findOne({ status: 'ACTIVE', role: 'PLATFORM_OWNER' }));
  }

  if (user) {
    const employee =
      (await hrmsEmployees.findOne({ userId: user._id })) ||
      (await hrmsEmployees.findOne({ email: user.email })) ||
      null;
    return { user, employee };
  }

  const p2 =
    (await phase2Users.findOne({ email })) ||
    (await phase2Users.findOne({
      email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    }));

  if (p2 && p2.isActive !== false && String(p2.status || 'ACTIVE').toUpperCase() !== 'INACTIVE') {
    const role = mapPhase2RoleToHrms(p2.role, p2.roleName);
    const synthetic = {
      _id: p2._id,
      email: String(p2.email || email).toLowerCase(),
      role,
      displayName:
        p2.displayName ||
        p2.name ||
        [p2.firstName, p2.lastName].filter(Boolean).join(' ') ||
        email,
      status: 'ACTIVE',
      permissions: Array.isArray(p2.permissions) ? p2.permissions : [],
      tenantId: p2.tenantId || null,
      orgUnitId: p2.orgUnitId || null,
      name: p2.name,
    };
    const employee = {
      _id: p2._id,
      employeeId: p2.loginId || idStr(p2._id),
      firstName: p2.firstName || (p2.name || '').split(/\s+/)[0] || 'User',
      lastName: p2.lastName || (p2.name || '').split(/\s+/).slice(1).join(' ') || '',
      email: synthetic.email,
      designation: p2.designation || p2.role || role,
      department: p2.department || null,
      orgUnitId: p2.orgUnitId || null,
    };
    return { user: synthetic, employee };
  }

  return { user: null, employee: null };
}

/**
 * Legacy Mongo fallback (shared DB). Prefer bridgeFromPhase2User for tenants.
 */
export async function bridgeHrmsSessionInline({
  email,
  displayName,
  secret,
  phase2User,
} = {}) {
  if (phase2User?.id && phase2User?.email) {
    return bridgeFromPhase2User(phase2User, { displayName, secret });
  }

  const expected = resolveBridgeSecret();
  if (!secret || secret !== expected) {
    throw new Error('Invalid bridge secret');
  }

  const normalizedEmail = String(email || '')
    .trim()
    .toLowerCase();
  if (!normalizedEmail) throw new Error('Email required');

  const cols = await withMongoRetry(() => getCollections(null));
  const { user, employee } = await findActiveUser(cols, normalizedEmail);
  if (!user) {
    throw new Error(
      'No Phase 2 tenant user available for HRMS bridge — re-login to the employer workspace',
    );
  }

  const jwtSecret = resolveJwtSecret();
  const token = jwt.sign(
    {
      id: idStr(user._id),
      email: user.email,
      role: user.role || 'EMPLOYEE',
      employeeId: idStr(employee?._id),
      tenantId: idStr(user.tenantId),
      tenantDbName: null,
      orgUnitId: idStr(user.orgUnitId) || idStr(employee?.orgUnitId),
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
      bridgedFrom: 'phase2',
      phase2Email: normalizedEmail,
      displayName: displayName || user.displayName || user.name || user.email,
    },
    jwtSecret,
    { expiresIn: '7d' },
  );

  return { token, user: buildUserResponse(user, employee, null) };
}

export async function findHrmsUserByEmail(tenantDbName, email) {
  const normalizedEmail = String(email || '')
    .trim()
    .toLowerCase();
  if (!normalizedEmail) return null;
  const cols = await getCollections(tenantDbName);
  return cols.findOne('User', { email: normalizedEmail });
}

export async function setHrmsUserStatusByEmail(tenantDbName, email, status) {
  const normalizedEmail = String(email || '')
    .trim()
    .toLowerCase();
  if (!normalizedEmail) return;
  const cols = await getCollections(tenantDbName);
  const user = await cols.findOne('User', { email: normalizedEmail });
  if (!user?._id) return;
  await cols.updateOne(
    'User',
    { _id: user._id },
    { $set: { status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE', updatedAt: new Date() } },
  );
}
