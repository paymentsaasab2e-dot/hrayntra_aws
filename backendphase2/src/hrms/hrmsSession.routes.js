/**
 * Phase 2 → People/HRMS session bridge (tenant module, same pattern as CRM / Recruitment).
 *
 * Authenticated Phase 2 users get an HRMS JWT. No remote :5002 HTTP bridge.
 */
import express from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { getHqEnabledModules } from '../modules/setting/recruitmentMode.service.js';
import { bridgeFromPhase2User, bridgeHrmsSessionInline } from './hrmsInlineBridge.js';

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
    const displayName =
      req.user?.name ||
      [req.user?.firstName, req.user?.lastName].filter(Boolean).join(' ') ||
      email;
    const tenantDbName = req.user?.tenantDbName || req.user?.orgId || null;

    // 1) Preferred: mint from authenticated Phase 2 tenant user + store in tenant DB.
    try {
      const bridged = await bridgeFromPhase2User(req.user, { displayName, secret });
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
        phase2User: req.user,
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
