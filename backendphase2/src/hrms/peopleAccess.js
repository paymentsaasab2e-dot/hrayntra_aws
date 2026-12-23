/**
 * Team member ↔ People/HRMS access.
 *
 * Rules:
 * - Tenant Super Admin always has full People access (HRMS ADMIN).
 * - Other members get People access only when Super Admin enables the toggle
 *   and assigns a People role + permissions.
 */
import { prisma } from '../config/prisma.js';
import { bridgeFromPhase2User, setHrmsUserStatusByEmail } from './hrmsInlineBridge.js';
import { normalizePeoplePermissions } from './peoplePermissions.js';

export const HRMS_ROLE_OPTIONS = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];

export function isTenantSuperAdminRoleName(roleName) {
  return (
    String(roleName || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, ' ') === 'super admin'
  );
}

/** Super Admin is identified by the Team role name or the login role SUPER_ADMIN. */
export function isTenantSuperAdminUser(userLike, roleName) {
  if (isTenantSuperAdminRoleName(roleName)) return true;
  if (isTenantSuperAdminRoleName(userLike?.systemRole?.roleName)) return true;
  if (isTenantSuperAdminRoleName(userLike?.roleName)) return true;
  if (isTenantSuperAdminRoleName(typeof userLike?.role === 'string' ? userLike.role : userLike?.role?.roleName)) {
    return true;
  }
  return false;
}

export function superAdminPeopleAccess() {
  return normalizePeopleAccessInput(null, { roleName: 'Super Admin' });
}

export function readPeopleAccessFromUser(userLike) {
  if (!userLike) return null;
  if (userLike.peopleAccess && typeof userLike.peopleAccess === 'object') {
    return userLike.peopleAccess;
  }
  return null;
}

function oid(id) {
  const value = String(id || '').trim();
  return /^[a-fA-F0-9]{24}$/.test(value) ? { $oid: value } : value;
}

/** Persist on the users document without requiring a regenerated Prisma client. */
export async function savePeopleAccess(userId, peopleAccess) {
  if (!userId || typeof prisma?.$runCommandRaw !== 'function') return;
  await prisma.$runCommandRaw({
    update: 'users',
    updates: [
      {
        q: { _id: oid(userId) },
        u: { $set: { peopleAccess: peopleAccess || null } },
      },
    ],
  });
}

export async function loadPeopleAccess(userId) {
  if (!userId || typeof prisma?.$runCommandRaw !== 'function') return null;
  const result = await prisma.$runCommandRaw({
    find: 'users',
    filter: { _id: oid(userId) },
    projection: { peopleAccess: 1 },
    limit: 1,
  });
  return result?.cursor?.firstBatch?.[0]?.peopleAccess || null;
}

export async function attachPeopleAccessToMembers(members = []) {
  const list = Array.isArray(members) ? members : [];
  if (!list.length || typeof prisma?.$runCommandRaw !== 'function') return list;
  const ids = list.map((member) => String(member?.id || '')).filter(Boolean);
  if (!ids.length) return list;
  const result = await prisma.$runCommandRaw({
    find: 'users',
    filter: { _id: { $in: ids.map(oid) } },
    projection: { peopleAccess: 1 },
    limit: ids.length,
  });
  const byId = new Map(
    (result?.cursor?.firstBatch || []).map((row) => [
      String(row?._id?.$oid || row?._id || ''),
      row?.peopleAccess || null,
    ]),
  );
  return list.map((member) => ({
    ...member,
    peopleAccess: byId.get(String(member.id)) || member.peopleAccess || null,
  }));
}

/** API shape: Super Admin always full; missing field stays null so legacy HRMS users are not treated as revoked. */
export function peopleAccessForApi(stored, roleName, userLike) {
  if (isTenantSuperAdminUser(userLike, roleName)) {
    return superAdminPeopleAccess();
  }
  if (!stored || typeof stored !== 'object') return null;
  const normalized = normalizePeopleAccessInput(stored, { roleName });
  if (stored.legacy === true && normalized.enabled) normalized.legacy = true;
  return normalized;
}

/** Show existing People users on Team until Super Admin saves an explicit grant. */
export async function presentLegacyPeopleAccess(members = []) {
  const list = Array.isArray(members) ? members : [];
  const pending = list.filter((member) => {
    if (isTenantSuperAdminUser(member, member?.systemRole?.roleName || member?.role?.roleName)) return false;
    return !readPeopleAccessFromUser(member);
  });
  if (!pending.length || typeof prisma?.$runCommandRaw !== 'function') return list;

  const emails = [
    ...new Set(
      pending
        .map((member) => String(member?.email || '').trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (!emails.length) return list;

  let rows = [];
  try {
    const result = await prisma.$runCommandRaw({
      find: 'User',
      filter: { email: { $in: emails } },
      projection: { email: 1, role: 1, status: 1, permissions: 1 },
      limit: emails.length,
    });
    rows = result?.cursor?.firstBatch || [];
  } catch {
    return list;
  }

  const byEmail = new Map(
    rows.map((row) => [String(row?.email || '').trim().toLowerCase(), row]),
  );

  return list.map((member) => {
    if (readPeopleAccessFromUser(member)) return member;
    if (isTenantSuperAdminUser(member, member?.systemRole?.roleName || member?.role?.roleName)) return member;
    const hrmsUser = byEmail.get(String(member?.email || '').trim().toLowerCase());
    if (!hrmsUser || String(hrmsUser.status || 'ACTIVE').toUpperCase() === 'INACTIVE') return member;
    const hrmsRole = HRMS_ROLE_OPTIONS.includes(String(hrmsUser.role || '').toUpperCase())
      ? String(hrmsUser.role).toUpperCase()
      : 'EMPLOYEE';
    return {
      ...member,
      peopleAccess: {
        enabled: true,
        hrmsRole,
        permissions: normalizePeoplePermissions(hrmsRole, hrmsUser.permissions),
        legacy: true,
      },
    };
  });
}

export function normalizePeopleAccessInput(raw, { roleName } = {}) {
  if (isTenantSuperAdminRoleName(roleName)) {
    return {
      enabled: true,
      hrmsRole: 'ADMIN',
      permissions: normalizePeoplePermissions('ADMIN'),
    };
  }

  const enabled = Boolean(raw && (raw.enabled === true || raw.enabled === 'true' || raw.enabled === 1));
  if (!enabled) {
    const off = { enabled: false, hrmsRole: null, permissions: null };
    if (raw?.fromRole === true) off.fromRole = true;
    return off;
  }

  let hrmsRole = String(raw?.hrmsRole || 'EMPLOYEE')
    .trim()
    .toUpperCase();
  if (!HRMS_ROLE_OPTIONS.includes(hrmsRole)) hrmsRole = 'EMPLOYEE';
  const next = {
    enabled: true,
    hrmsRole,
    permissions: normalizePeoplePermissions(hrmsRole, raw?.permissions),
  };
  if (raw?.fromRole === true) next.fromRole = true;
  return next;
}

export function memberHasPeopleAccess(userLike, roleName) {
  const name =
    roleName ||
    userLike?.systemRole?.roleName ||
    userLike?.roleName ||
    (typeof userLike?.role === 'string' ? userLike.role : userLike?.role?.name) ||
    '';
  if (isTenantSuperAdminUser(userLike, name)) return true;
  const pa = readPeopleAccessFromUser(userLike);
  return Boolean(pa && typeof pa === 'object' && pa.enabled === true);
}

export function peopleAccessExplicitlyDisabled(userLike, roleName) {
  if (isTenantSuperAdminUser(userLike, roleName)) return false;
  const pa = readPeopleAccessFromUser(userLike);
  return Boolean(pa && typeof pa === 'object' && pa.enabled === false);
}

export function resolveHrmsRoleForMember(userLike, roleName) {
  const name = roleName || userLike?.systemRole?.roleName || userLike?.roleName || '';
  if (isTenantSuperAdminUser(userLike, name)) return 'ADMIN';
  const pa = readPeopleAccessFromUser(userLike);
  if (pa && typeof pa === 'object' && pa.enabled && pa.hrmsRole) {
    const role = String(pa.hrmsRole).trim().toUpperCase();
    if (HRMS_ROLE_OPTIONS.includes(role)) return role;
  }
  return null;
}

export function resolvePeoplePermissionsForMember(userLike, roleName) {
  const hrmsRole = resolveHrmsRoleForMember(userLike, roleName);
  if (!hrmsRole) return null;
  if (isTenantSuperAdminUser(userLike, roleName) || hrmsRole === 'ADMIN') {
    return normalizePeoplePermissions('ADMIN');
  }
  const pa = readPeopleAccessFromUser(userLike);
  return normalizePeoplePermissions(hrmsRole, pa?.permissions);
}

function bridgeSecret(secret) {
  return (
    secret ||
    process.env.HRMS_BRIDGE_SECRET ||
    process.env.HRMS_JWT_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    'hrms-local-dev-secret-change-in-production'
  );
}

export async function provisionPeopleAccessForTeamMember(phase2User, { secret } = {}) {
  if (!phase2User?.email || !phase2User?.id) {
    throw new Error('Phase 2 member required to provision People access');
  }
  const roleName = phase2User.systemRole?.roleName || phase2User.roleName || '';
  const peopleAccess = normalizePeopleAccessInput(readPeopleAccessFromUser(phase2User), { roleName });
  const withAccess = { ...phase2User, peopleAccess };
  if (!memberHasPeopleAccess(withAccess, roleName)) {
    return { skipped: true, reason: 'people_access_disabled' };
  }

  const displayName =
    phase2User.name ||
    [phase2User.firstName, phase2User.lastName].filter(Boolean).join(' ') ||
    phase2User.email;

  const bridged = await bridgeFromPhase2User(
    {
      ...withAccess,
      forcedHrmsRole: resolveHrmsRoleForMember(withAccess, roleName),
      forcedHrmsPermissions: resolvePeoplePermissionsForMember(withAccess, roleName),
    },
    { displayName, secret: bridgeSecret(secret) },
  );

  return { skipped: false, user: bridged?.user || null };
}

export async function revokePeopleAccessForTeamMember(phase2User) {
  const email = String(phase2User?.email || '')
    .trim()
    .toLowerCase();
  const tenantDbName = phase2User?.tenantDbName || phase2User?.orgId || null;
  if (!email) return { skipped: true };
  await setHrmsUserStatusByEmail(tenantDbName, email, 'INACTIVE');
  return { skipped: false };
}
