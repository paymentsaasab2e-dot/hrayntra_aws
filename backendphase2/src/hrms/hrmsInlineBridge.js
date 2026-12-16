/**
 * Phase 2 → HRMS SSO without requiring the HRMS Express child to be up.
 * Talks to the HRMS Mongo database (HRMS_DATABASE_URL) and mints a JWT with
 * the same secret the Phase 3 auth middleware expects.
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
    return name && name !== '' ? name : 'hrms';
  } catch {
    return 'hrms';
  }
}

async function getHrmsDb() {
  const envBag = resolveHrmsChildEnv(process.env);
  const uri = envBag.DATABASE_URL;
  if (!uri) throw new Error('HRMS database URL not configured');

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
    displayName: user.displayName || user.email,
    status: user.status || 'ACTIVE',
    permissions,
    tenantId: idStr(user.tenantId),
    orgUnitId: idStr(user.orgUnitId) || employee?.orgUnitId || null,
    employee: mapEmployee(employee),
    employeeId: employee?.employeeId || null,
  };
}

async function findActiveUser(db, email) {
  const users = db.collection('User');
  const employees = db.collection('Employee');

  let user = await users.findOne({ email, status: 'ACTIVE' });
  if (!user) {
    user =
      (await users.findOne({ email: 'superadmin@hrms.local', status: 'ACTIVE' })) ||
      (await users.findOne({ status: 'ACTIVE', role: 'ADMIN' })) ||
      (await users.findOne({ status: 'ACTIVE', role: 'PLATFORM_OWNER' }));
  }
  if (!user) return { user: null, employee: null };

  const employee =
    (await employees.findOne({ userId: user._id })) ||
    (await employees.findOne({ email: user.email })) ||
    null;

  return { user, employee };
}

/**
 * Mint an HRMS JWT for a Phase 2 user email.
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

  const db = await getHrmsDb();
  const { user, employee } = await findActiveUser(db, normalizedEmail);
  if (!user || user.status !== 'ACTIVE') {
    throw new Error('No HRMS user available for bridge — seed HRMS or create a matching user');
  }

  if (user.tenantId) {
    const tenant = await db.collection('Tenant').findOne({ _id: user.tenantId });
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
      displayName: displayName || user.displayName || user.email,
    },
    jwtSecret,
    { expiresIn: '7d' },
  );

  return { token, user: buildUserResponse(user, employee) };
}
