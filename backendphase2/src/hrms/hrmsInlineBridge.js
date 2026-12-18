/**
 * Phase 2 → HRMS SSO for tenant modules (same model as CRM / Recruitment).
 *
 * Primary path: mint an HRMS JWT from the authenticated Phase 2 `req.user`
 * and ensure HRMS User / Employee / Tenant docs exist in that employer's
 * **tenant Mongo DB** (x-tenant-db-name / JWT tenantDbName).
 */
import jwt from 'jsonwebtoken';
import { MongoClient, ObjectId } from 'mongodb';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';

let cachedClient = null;
let cachedUri = null;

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
  try {
    const parsed = new URL(mongoUrl);
    parsed.pathname = `/${dbName}`;
    return parsed.toString();
  } catch {
    return mongoUrl;
  }
}

async function getDb(tenantDbName) {
  const base = baseClusterUrl();
  if (!base) throw new Error('Phase 2 DATABASE_URL not configured for HRMS bridge');

  const uri = tenantDbName ? withDbName(base, tenantDbName) : base;
  if (cachedClient && cachedUri === uri) {
    const dbName = tenantDbName || dbNameFromUri(uri);
    return cachedClient.db(dbName);
  }

  if (cachedClient) {
    try {
      await cachedClient.close();
    } catch {
      /* ignore */
    }
    cachedClient = null;
  }

  const client = new MongoClient(uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 12_000,
  });
  await client.connect();
  cachedClient = client;
  cachedUri = uri;
  return client.db(tenantDbName || dbNameFromUri(uri));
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

/** Minimal full-tenant People permissions for ADMIN (tabs/actions). */
function defaultHrmsPermissionsForRole(hrmsRole) {
  if (hrmsRole === 'ADMIN') {
    return {
      tabs: {
        dashboard: true,
        employees: true,
        onboarding: true,
        tasks: true,
        attendance: true,
        leave: true,
        timeOff: true,
        assets: true,
        performance: true,
        approvals: true,
        documents: true,
        reports: true,
        settings: true,
        locations: true,
        fieldVisits: true,
        orgStructure: true,
        userManagement: true,
        platformConsole: false,
      },
      actions: {
        employees_create: true,
        employees_delete: true,
        employees_edit: true,
        tasks_create: true,
        tasks_delete: true,
        tasks_approve: true,
        leaves_apply: true,
        leaves_approve: true,
        holidays_manage: true,
        attendance_punch_self: true,
        attendance_punch_hr: true,
        attendance_punch_remote_self: true,
        attendance_approve_late: true,
        assets_manage: true,
        documents_manage: true,
        performance_manage: true,
        reports_view: true,
        settings_edit: true,
        locations_manage: true,
        field_visits_manage: true,
        org_manage: true,
        platform_manage_tenants: false,
      },
    };
  }
  return [];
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
  const db = await getDb(tenantDbName);
  const tenants = db.collection('Tenant');
  const users = db.collection('User');
  const employees = db.collection('Employee');

  const email = String(phase2User.email).trim().toLowerCase();
  const roleName =
    phase2User.systemRole?.roleName ||
    (typeof phase2User.role === 'string' ? phase2User.role : phase2User.role?.name) ||
    '';
  const hrmsRole = mapPhase2RoleToHrms(phase2User.role, roleName, phase2User);
  const hrmsPermissions = defaultHrmsPermissionsForRole(hrmsRole);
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
      permissions: hrmsPermissions,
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
      role: hrmsRole,
      status: 'ACTIVE',
      tenantId,
      phase2UserId: String(phase2User.id),
      updatedAt: now,
    };
    // Keep ADMIN permissions full when Super Admin / granted ADMIN.
    if (hrmsRole === 'ADMIN') {
      patch.permissions = hrmsPermissions;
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
    const ensured = await ensureHrmsIdentityInTenantDb(tenantDbName, phase2User, name);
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
      permissions: defaultHrmsPermissionsForRole(hrmsRole),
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

async function findActiveUser(db, email) {
  const hrmsUsers = db.collection('User');
  const hrmsEmployees = db.collection('Employee');
  const phase2Users = db.collection('users');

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

  const db = await getDb(null);
  const { user, employee } = await findActiveUser(db, normalizedEmail);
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
