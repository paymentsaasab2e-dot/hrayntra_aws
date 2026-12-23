/**
 * People/HRMS defaults stored on a Team role.
 * Members who still follow the role grant are updated when the role is saved.
 */
import { prisma } from '../config/prisma.js';
import {
  isTenantSuperAdminRoleName,
  isTenantSuperAdminUser,
  loadPeopleAccess,
  normalizePeopleAccessInput,
  provisionPeopleAccessForTeamMember,
  revokePeopleAccessForTeamMember,
  savePeopleAccess,
  superAdminPeopleAccess,
} from './peopleAccess.js';
import { findHrmsUserByEmail } from './hrmsInlineBridge.js';
import { getActiveTenantDbName } from '../config/prisma.js';

function oid(id) {
  const value = String(id || '').trim();
  return /^[a-fA-F0-9]{24}$/.test(value) ? { $oid: value } : value;
}

export function peopleAccessForRoleApi(stored, roleName) {
  if (isTenantSuperAdminRoleName(roleName)) {
    return normalizePeopleAccessInput(stored, { roleName });
  }
  if (!stored || typeof stored !== 'object') {
    return { enabled: false, hrmsRole: null, permissions: null };
  }
  return normalizePeopleAccessInput(stored, { roleName });
}

export async function saveRolePeopleAccess(roleId, peopleAccess, roleName) {
  if (!roleId || typeof prisma?.$runCommandRaw !== 'function') {
    return peopleAccessForRoleApi(peopleAccess, roleName);
  }
  const normalized = peopleAccessForRoleApi(peopleAccess, roleName);
  await prisma.$runCommandRaw({
    update: 'system_roles',
    updates: [
      {
        q: { _id: oid(roleId) },
        u: { $set: { peopleAccess: normalized } },
      },
    ],
  });
  return normalized;
}

export async function loadRolePeopleAccessMap(roleIds = []) {
  const ids = [...new Set((roleIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  const map = new Map();
  if (!ids.length || typeof prisma?.$runCommandRaw !== 'function') return map;
  const result = await prisma.$runCommandRaw({
    find: 'system_roles',
    filter: { _id: { $in: ids.map(oid) } },
    projection: { peopleAccess: 1 },
    limit: ids.length,
  });
  for (const row of result?.cursor?.firstBatch || []) {
    map.set(String(row?._id?.$oid || row?._id || ''), row?.peopleAccess || null);
  }
  return map;
}

/** Super Admin always has full People/HRMS access, same as CRM and Recruitment. */
export async function ensureSuperAdminPeopleAccess() {
  const role = await prisma.systemRole.findFirst({
    where: { roleName: 'Super Admin' },
    select: { id: true, roleName: true },
  });
  if (!role?.id) return;
  const full = superAdminPeopleAccess();
  await saveRolePeopleAccess(role.id, full, role.roleName);

  const users = await prisma.user.findMany({
    where: {
      OR: [{ roleId: role.id }, { role: 'SUPER_ADMIN' }],
    },
    select: {
      id: true,
      email: true,
      name: true,
      firstName: true,
      lastName: true,
      designation: true,
      role: true,
      systemRole: { select: { roleName: true } },
    },
  });
  const tenantDbName = getActiveTenantDbName() || null;
  for (const user of users) {
    if (!isTenantSuperAdminUser(user, user.systemRole?.roleName || user.role)) continue;
    const stored = await loadPeopleAccess(user.id);
    const alreadyFull =
      stored?.enabled === true &&
      String(stored?.hrmsRole || '').toUpperCase() === 'ADMIN' &&
      stored?.permissions;
    if (alreadyFull) continue;
    await savePeopleAccess(user.id, full);
    try {
      await provisionPeopleAccessForTeamMember({
        ...user,
        systemRole: { roleName: 'Super Admin' },
        peopleAccess: full,
        tenantDbName,
        orgId: tenantDbName,
      });
    } catch {
      // Team and HRMS session still treat Super Admin as full People Admin.
    }
  }
}

export async function decorateRolesWithPeopleAccess(roles = []) {
  const list = Array.isArray(roles) ? roles : [];
  if (!list.length) return list;
  const stored = await loadRolePeopleAccessMap(list.map((role) => role?.id));
  return list.map((role) => ({
    ...role,
    peopleAccess: peopleAccessForRoleApi(stored.get(String(role.id)) || role.peopleAccess, role.roleName),
  }));
}

export async function memberFollowsRoleGrant(stored, member, tenantDbName) {
  if (stored && typeof stored === 'object') return stored.fromRole === true;
  if (!member?.email) return true;
  try {
    const hrmsUser = await findHrmsUserByEmail(tenantDbName, member.email);
    if (hrmsUser && String(hrmsUser.status || 'ACTIVE').toUpperCase() !== 'INACTIVE') return false;
  } catch {
    return false;
  }
  return true;
}

export async function applyRolePeopleAccessToMembers(roleId, peopleAccess, roleName) {
  if (!roleId || isTenantSuperAdminRoleName(roleName)) return { updated: 0 };
  const members = await prisma.user.findMany({
    where: { roleId },
    select: {
      id: true,
      email: true,
      name: true,
      firstName: true,
      lastName: true,
      designation: true,
    },
  });
  const tenantDbName = getActiveTenantDbName() || null;
  const normalized = peopleAccessForRoleApi(peopleAccess, roleName);
  let updated = 0;

  for (const member of members) {
    const stored = await loadPeopleAccess(member.id);
    if (!(await memberFollowsRoleGrant(stored, member, tenantDbName))) continue;
    const next = normalized.enabled
      ? { ...normalized, fromRole: true }
      : { enabled: false, hrmsRole: null, permissions: null, fromRole: true };
    await savePeopleAccess(member.id, next);
    try {
      if (next.enabled) {
        await provisionPeopleAccessForTeamMember({
          ...member,
          systemRole: { roleName },
          peopleAccess: next,
          tenantDbName,
          orgId: tenantDbName,
        });
      } else if (member.email) {
        await revokePeopleAccessForTeamMember({ email: member.email, tenantDbName });
      }
    } catch {
      // Role save should succeed even if one People login cannot be updated.
    }
    updated += 1;
  }
  return { updated };
}
