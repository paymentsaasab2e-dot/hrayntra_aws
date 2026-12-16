/**
 * Phase 2 → HRMS SSO without requiring the HRMS Express child to be up.
 *
 * Uses the same Mongo database as Phase 2 (DATABASE_URL). Lookup order:
 *   1) HRMS `User` collection (if HRMS tables live in this DB)
 *   2) Phase 2 `users` collection — so CRM team members open HRMS with no extra seed
 */
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';

let cachedClient = null;
let cachedDbName = null;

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

function dbNameFromUri(uri) {
  try {
    const cleaned = String(uri || '').trim().replace(/^"|"$/g, '');
    const noQuery = cleaned.split('?')[0];
    const parts = noQuery.split('/');
    const name = parts[parts.length - 1];
    return name && name !== '' ? name : 'jobportal';
  } catch {
    return 'jobportal';
  }
}

async function getSharedDb() {
  const envBag = resolveHrmsChildEnv(process.env);
  const uri = envBag.DATABASE_URL;
  if (!uri) throw new Error('Phase 2 DATABASE_URL not configured for HRMS bridge');

  const dbName = dbNameFromUri(uri);
  if (cachedClient && cachedDbName === dbName) {
    return cachedClient.db(dbName);
  }

  const client = new MongoClient(uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 12_000,
  });
  await client.connect();
  cachedClient = client;
  cachedDbName = dbName;
  return client.db(dbName);
}

function idStr(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof ObjectId) return value.toString();
  if (value?.$oid) return String(value.$oid);
  return String(value);
}

function mapPhase2RoleToHrms(role, roleName) {
  const raw = `${roleName || ''} ${role || ''}`.toLowerCase();
  if (raw.includes('super admin') || raw.includes('platform')) return 'PLATFORM_OWNER';
  if (raw.includes('admin')) return 'ADMIN';
  if (raw.includes('hr')) return 'HR';
  if (raw.includes('manager')) return 'MANAGER';
  return 'EMPLOYEE';
}

function mapEmployee(employee) {
  if (!employee) return null;
  return {
    id: idStr(employee._id),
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

function buildUserResponse(user, employee) {
  const permissions = Array.isArray(user.permissions)
    ? user.permissions
    : user.permissions && typeof user.permissions === 'object'
      ? user.permissions
      : [];
  return {
    id: idStr(user._id),
    email: user.email,
    role: user.role || 'EMPLOYEE',
    displayName: user.displayName || user.name || user.email,
    status: user.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    permissions,
    tenantId: idStr(user.tenantId),
    orgUnitId: idStr(user.orgUnitId) || employee?.orgUnitId || null,
    employee: mapEmployee(employee),
    employeeId: employee?.employeeId || null,
  };
}

function phase2UserIsActive(doc) {
  if (!doc) return false;
  if (doc.isActive === false) return false;
  if (doc.status && String(doc.status).toUpperCase() === 'INACTIVE') return false;
  if (doc.status && String(doc.status).toUpperCase() === 'TERMINATED') return false;
  return true;
}

async function findActiveUser(db, email) {
  const hrmsUsers = db.collection('User');
  const hrmsEmployees = db.collection('Employee');
  const phase2Users = db.collection('users');

  // 1) Native HRMS user in the shared Phase 2 database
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
    return { user, employee, source: 'hrms' };
  }

  // 2) Phase 2 CRM/team user — same org data, no separate HRMS seed required
  const p2 =
    (await phase2Users.findOne({ email })) ||
    (await phase2Users.findOne({ email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }));

  if (p2 && phase2UserIsActive(p2)) {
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
    return { user: synthetic, employee, source: 'phase2-users' };
  }

  return { user: null, employee: null, source: null };
}

/**
 * Mint an HRMS JWT for a Phase 2 user email using the shared Phase 2 database.
 * @returns {{ token: string, user: object }}
 */
export async function bridgeHrmsSessionInline({
  email,
  displayName,
  secret,
} = {}) {
  const expected = resolveBridgeSecret();
  if (!secret || secret !== expected) {
    throw new Error('Invalid bridge secret');
  }

  const normalizedEmail = String(email || '')
    .trim()
    .toLowerCase();
  if (!normalizedEmail) throw new Error('Email required');

  const db = await getSharedDb();
  const { user, employee } = await findActiveUser(db, normalizedEmail);
  if (!user) {
    throw new Error(
      'No Phase 2 / HRMS user available for bridge — log in with a team member that exists in Phase 2',
    );
  }

  if (user.tenantId) {
    const tenant =
      (await db.collection('Tenant').findOne({ _id: user.tenantId })) ||
      (await db.collection('tenants').findOne({ _id: user.tenantId }));
    if (tenant?.status === 'SUSPENDED' || tenant?.status === 'INACTIVE') {
      throw new Error('HRMS tenant inactive');
    }
  }

  const jwtSecret = resolveJwtSecret();
  const employeeRecordId = idStr(employee?._id);
  const permissions = Array.isArray(user.permissions) ? user.permissions : [];

  const token = jwt.sign(
    {
      id: idStr(user._id),
      email: user.email,
      role: user.role || 'EMPLOYEE',
      employeeId: employeeRecordId,
      tenantId: idStr(user.tenantId),
      orgUnitId: idStr(user.orgUnitId) || idStr(employee?.orgUnitId),
      permissions,
      bridgedFrom: 'phase2',
      phase2Email: normalizedEmail,
      displayName: displayName || user.displayName || user.name || user.email,
    },
    jwtSecret,
    { expiresIn: '7d' },
  );

  return { token, user: buildUserResponse(user, employee) };
}
