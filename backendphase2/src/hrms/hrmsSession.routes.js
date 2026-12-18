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
  isTenantSuperAdminRoleName,
  memberHasPeopleAccess,
  resolveHrmsRoleForMember,
  readPeopleAccessFromUser,
} from './peopleAccess.js';
import { MongoClient } from 'mongodb';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';

const router = express.Router();

function bridgeSecret() {
  return (
    process.env.HRMS_BRIDGE_SECRET ||
    process.env.HRMS_JWT_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    'hrms-local-dev-secret-change-in-production'
  );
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

/** Grandfather: allow SSO if an HRMS User row already exists for this email. */
async function existingHrmsUser(email, tenantDbName) {
  const base = String(resolveHrmsChildEnv(process.env).DATABASE_URL || '')
    .trim()
    .replace(/^"|"$/g, '');
  if (!base || !email) return false;
  const uri = tenantDbName ? withDbName(base, tenantDbName) : base;
  const client = new MongoClient(uri, { maxPoolSize: 1, serverSelectionTimeoutMS: 8_000 });
  try {
    await client.connect();
    const dbName = tenantDbName || (() => {
      try {
        return new URL(uri).pathname.replace(/^\//, '') || 'jobportal';
      } catch {
        return 'jobportal';
      }
    })();
    const found = await client.db(dbName).collection('User').findOne({ email });
    return Boolean(found);
  } catch {
    return false;
  } finally {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
  }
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

    // Fresh Team flags (peopleAccess) — auth memo may omit them.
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
          permissionOverrides: true,
          systemRole: { select: { roleName: true } },
        },
      });
    } catch (lookupErr) {
      console.warn('[hrms-session] peopleAccess lookup failed:', lookupErr?.message || lookupErr);
    }

    const roleName = dbUser?.systemRole?.roleName || req.user?.systemRole?.roleName || '';
    const peopleAccess =
      readPeopleAccessFromUser(dbUser) || readPeopleAccessFromUser(req.user) || null;
    const allowedByFlag =
      isTenantSuperAdminRoleName(roleName) || memberHasPeopleAccess({ peopleAccess, systemRole: { roleName } }, roleName);
    const allowedByLegacy = allowedByFlag
      ? true
      : await existingHrmsUser(email, tenantDbName);

    if (!allowedByFlag && !allowedByLegacy) {
      return res.status(403).json({
        success: false,
        code: 'PEOPLE_ACCESS_REQUIRED',
        message:
          'People/HRMS access is not enabled for your account. Ask your Super Admin to grant it from Team → member settings.',
      });
    }

    const phase2User = {
      ...req.user,
      ...(dbUser || {}),
      peopleAccess: allowedByFlag
        ? peopleAccess || { enabled: true, hrmsRole: resolveHrmsRoleForMember({ peopleAccess }, roleName) }
        : peopleAccess,
      forcedHrmsRole: resolveHrmsRoleForMember({ peopleAccess, systemRole: { roleName } }, roleName),
      systemRole: { roleName },
      tenantDbName,
    };

    const displayName =
      phase2User.name ||
      [phase2User.firstName, phase2User.lastName].filter(Boolean).join(' ') ||
      email;

    // 1) Preferred: mint from authenticated Phase 2 tenant user + store in tenant DB.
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
    }

    // 2) Fallback: shared-DB mongo lookup.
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
