/**
 * Phase A — Team member ↔ People/HRMS access (email join key).
 *
 * Stored on User.permissionOverrides.peopleAccess (existing Json field — no new Prisma column).
 *
 * Rules:
 * - Tenant Super Admin always has full People access (HRMS ADMIN).
 * - Other members get People access only when Super Admin enables the toggle.
 */
import { bridgeFromPhase2User } from './hrmsInlineBridge.js';

export const HRMS_ROLE_OPTIONS = ['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE'];

export function isTenantSuperAdminRoleName(roleName) {
  return String(roleName || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ') === 'super admin';
}

export function normalizePeopleAccessInput(raw, { roleName } = {}) {
  if (isTenantSuperAdminRoleName(roleName)) {
    return { enabled: true, hrmsRole: 'ADMIN' };
  }

  const enabled = Boolean(raw && (raw.enabled === true || raw.enabled === 'true' || raw.enabled === 1));
  if (!enabled) {
    return { enabled: false, hrmsRole: null };
  }

  let hrmsRole = String(raw?.hrmsRole || 'EMPLOYEE')
    .trim()
    .toUpperCase();
  if (!HRMS_ROLE_OPTIONS.includes(hrmsRole)) hrmsRole = 'EMPLOYEE';
  return { enabled: true, hrmsRole };
}

/** Read People access from permissionOverrides.peopleAccess (or legacy top-level). */
export function readPeopleAccessFromUser(userLike) {
  if (!userLike) return null;
  const overrides = userLike.permissionOverrides;
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides) && overrides.peopleAccess) {
    return overrides.peopleAccess;
  }
  if (userLike.peopleAccess && typeof userLike.peopleAccess === 'object') {
    return userLike.peopleAccess;
  }
  return null;
}

/** Merge peopleAccess into permissionOverrides without wiping other override keys. */
export function withPeopleAccessOverrides(existingOverrides, peopleAccess) {
  const base =
    existingOverrides && typeof existingOverrides === 'object' && !Array.isArray(existingOverrides)
      ? { ...existingOverrides }
      : {};
  base.peopleAccess = peopleAccess;
  return base;
}

export function memberHasPeopleAccess(userLike, roleName) {
  const name =
    roleName ||
    userLike?.systemRole?.roleName ||
    userLike?.roleName ||
    (typeof userLike?.role === 'string' ? userLike.role : userLike?.role?.name) ||
    '';
  if (isTenantSuperAdminRoleName(name)) return true;
  const pa = readPeopleAccessFromUser(userLike) || userLike?.peopleAccess;
  if (pa && typeof pa === 'object' && pa.enabled === true) return true;
  return false;
}

export function resolveHrmsRoleForMember(userLike, roleName) {
  const name =
    roleName ||
    userLike?.systemRole?.roleName ||
    userLike?.roleName ||
    '';
  if (isTenantSuperAdminRoleName(name)) return 'ADMIN';
  const pa = readPeopleAccessFromUser(userLike) || userLike?.peopleAccess;
  if (pa && typeof pa === 'object' && pa.enabled && pa.hrmsRole) {
    const role = String(pa.hrmsRole).trim().toUpperCase();
    if (HRMS_ROLE_OPTIONS.includes(role)) return role;
  }
  return null;
}

/**
 * Best-effort provision into tenant HRMS User/Employee via existing SSO bridge.
 * Does not fail the Team create/update if HRMS is temporarily unavailable.
 */
export async function provisionPeopleAccessForTeamMember(phase2User, { secret } = {}) {
  if (!phase2User?.email || !phase2User?.id) {
    throw new Error('Phase 2 member required to provision People access');
  }
  const peopleAccess =
    phase2User.peopleAccess ||
    readPeopleAccessFromUser(phase2User) ||
    normalizePeopleAccessInput(null, {
      roleName: phase2User.systemRole?.roleName,
    });
  const withAccess = { ...phase2User, peopleAccess };
  if (!memberHasPeopleAccess(withAccess)) {
    return { skipped: true, reason: 'people_access_disabled' };
  }

  const displayName =
    phase2User.name ||
    [phase2User.firstName, phase2User.lastName].filter(Boolean).join(' ') ||
    phase2User.email;

  const bridged = await bridgeFromPhase2User(
    {
      ...withAccess,
      forcedHrmsRole: resolveHrmsRoleForMember(withAccess),
    },
    {
      displayName,
      secret:
        secret ||
        process.env.HRMS_BRIDGE_SECRET ||
        process.env.HRMS_JWT_SECRET ||
        process.env.JWT_ACCESS_SECRET ||
        'hrms-local-dev-secret-change-in-production',
    },
  );

  return { skipped: false, user: bridged?.user || null };
}
