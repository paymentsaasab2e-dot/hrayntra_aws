/**
 * Phase 2 → People/HRMS session bridge (tenant module, same pattern as CRM / Recruitment).
 *
 * Authenticated Phase 2 users get an HRMS JWT. No remote :5002 HTTP bridge.
 */
import express from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { prisma } from '../config/prisma.js';
import { getHqEnabledModules } from '../modules/setting/recruitmentMode.service.js';
import { bridgeFromPhase2User, bridgeHrmsSessionInline } from './hrmsInlineBridge.js';
import {
  isTenantSuperAdminUser,
  loadPeopleAccess,
  memberHasPeopleAccess,
  peopleAccessExplicitlyDisabled,
  readPeopleAccessFromUser,
  resolveHrmsRoleForMember,
  resolvePeoplePermissionsForMember,
  savePeopleAccess,
  superAdminPeopleAccess,
} from './peopleAccess.js';

const router = express.Router();

function bridgeSecret() {
  return (
    process.env.HRMS_BRIDGE_SECRET ||
    process.env.HRMS_JWT_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    'hrms-local-dev-secret-change-in-production'
  );
}

router.get('/session', authMiddleware, async (req, res) => {
  try {
    const { modulesRestricted, enabledModules } = await getHqEnabledModules();
    if (modulesRestricted && enabledModules.length && !enabledModules.includes('hrms')) {
      return res.status(403).json({
        success: false,
        message: 'HRMS is not enabled for this organization',
      });
    }

    const email = String(req.user?.email || '').trim().toLowerCase();
    if (!email || !req.user?.id) {
      return res.status(400).json({
        success: false,
        message: 'Phase 2 tenant session missing — log in to the employer workspace first',
      });
    }

    const secret = bridgeSecret();
    const tenantDbName = req.user?.tenantDbName || req.user?.orgId || null;

    let dbUser = null;
    try {
      dbUser = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: {
          id: true,
          email: true,
          name: true,
          firstName: true,
          lastName: true,
          designation: true,
          department: true,
          role: true,
          systemRole: { select: { roleName: true } },
        },
      });
    } catch (lookupErr) {
      console.warn('[hrms-session] peopleAccess lookup failed:', lookupErr?.message || lookupErr);
    }

    const roleName =
      dbUser?.systemRole?.roleName ||
      req.user?.systemRole?.roleName ||
      dbUser?.role ||
      req.user?.role ||
      '';
    const superAdmin = isTenantSuperAdminUser(dbUser || req.user, roleName);
    let peopleAccess =
      (await loadPeopleAccess(req.user.id)) ||
      readPeopleAccessFromUser(dbUser) ||
      readPeopleAccessFromUser(req.user);
    if (superAdmin) {
      peopleAccess = superAdminPeopleAccess();
      try {
        await savePeopleAccess(req.user.id, peopleAccess);
      } catch (saveErr) {
        console.warn('[hrms-session] Super Admin People grant save failed:', saveErr?.message || saveErr);
      }
    }
    const accessUser = {
      ...(dbUser || req.user),
      peopleAccess,
      role: dbUser?.role || req.user?.role,
      systemRole: { roleName: superAdmin ? 'Super Admin' : roleName },
    };
    const allowedByFlag = superAdmin || memberHasPeopleAccess(accessUser, roleName);

    // Legacy members created before Team grants keep access if an HRMS user already exists.
    // An explicit Team "off" still blocks SSO.
    let allowedByLegacy = false;
    if (!allowedByFlag && !peopleAccessExplicitlyDisabled(accessUser, roleName)) {
      try {
        const { findHrmsUserByEmail } = await import('./hrmsInlineBridge.js');
        allowedByLegacy = Boolean(await findHrmsUserByEmail(tenantDbName, email));
      } catch (legacyErr) {
        console.warn('[hrms-session] legacy People lookup failed:', legacyErr?.message || legacyErr);
      }
    }

    if (!allowedByFlag && !allowedByLegacy) {
      return res.status(403).json({
        success: false,
        code: 'PEOPLE_ACCESS_REQUIRED',
        message:
          'People/HRMS access is not enabled for your account. Ask your Super Admin to grant it from Team → member settings.',
      });
    }

    const displayName =
      accessUser.name ||
      [accessUser.firstName, accessUser.lastName].filter(Boolean).join(' ') ||
      email;

    const phase2User = {
      ...req.user,
      ...accessUser,
      peopleAccess,
      forcedHrmsRole: allowedByFlag ? resolveHrmsRoleForMember(accessUser, roleName) : null,
      forcedHrmsPermissions: allowedByFlag
        ? resolvePeoplePermissionsForMember(accessUser, roleName)
        : null,
      systemRole: { roleName },
      tenantDbName,
    };

    try {
      const bridged = await bridgeFromPhase2User(phase2User, { displayName, secret });
      return res.json({
        success: true,
        token: bridged.token,
        user: bridged.user,
        tenantDbName,
        via: 'phase2-tenant-user',
      });
    } catch (tenantErr) {
      console.warn('[hrms-session] tenant-user bridge failed:', tenantErr?.message || tenantErr);
      if (req.user?.id && req.user?.email) {
        return res.status(502).json({
          success: false,
          message: tenantErr?.message || 'HRMS session bridge failed for this tenant',
          detail: {
            tenant: tenantErr?.message || String(tenantErr),
            tenantDbName,
          },
        });
      }
    }

    try {
      const bridged = await bridgeHrmsSessionInline({
        email,
        displayName,
        secret,
        phase2User,
      });
      return res.json({
        success: true,
        token: bridged.token,
        user: bridged.user,
        tenantDbName,
        via: 'inline-mongo',
      });
    } catch (inlineErr) {
      console.error('[hrms-session] inline:', inlineErr?.message || inlineErr);
      return res.status(502).json({
        success: false,
        message: inlineErr?.message || 'HRMS session bridge failed for this tenant',
        detail: {
          inline: inlineErr?.message || String(inlineErr),
          tenantDbName,
        },
      });
    }
  } catch (err) {
    console.error('[hrms-session]', err?.message || err);
    return res.status(502).json({
      success: false,
      message: 'HRMS session bridge failed',
      detail: err?.message || String(err),
    });
  }
});

export default router;
