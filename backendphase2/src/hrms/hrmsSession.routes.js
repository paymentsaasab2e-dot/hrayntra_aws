/**
 * Phase 2 → HRMS session bridge.
 * Authenticated Phase 2 users get an HRMS JWT so the CRM login unlocks Phase 3.
 *
 * Tries the HRMS Express child (or HRMS_INTERNAL_URL) first; if unreachable,
 * falls back to an inline Mongo+JWT bridge so testing/prod still works when
 * backendphase3 is not spawned as a child process.
 */
import express from 'express';
import http from 'http';
import https from 'https';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { getHqEnabledModules } from '../modules/setting/recruitmentMode.service.js';
import { getHrmsProxyTarget } from './startHrmsChild.js';
import { bridgeHrmsSessionInline } from './hrmsInlineBridge.js';

const router = express.Router();

function postJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = {};
          try {
            data = text ? JSON.parse(text) : {};
          } catch {
            data = { raw: text };
          }
          resolve({ status: res.statusCode || 502, data });
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(8_000, () => {
      req.destroy(new Error('HRMS bridge timeout'));
    });
    req.end(payload);
  });
}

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
    if (!email) {
      return res.status(400).json({ success: false, message: 'Phase 2 user has no email' });
    }

    const secret = bridgeSecret();
    const roleName =
      req.user?.systemRole?.roleName ||
      (typeof req.user?.role === 'string' ? req.user.role : req.user?.role?.name) ||
      '';
    const displayName = req.user?.name || req.user?.firstName || email;
    const payload = { email, displayName, roleHint: roleName, secret };

    // 1) Prefer live HRMS API (child process or HRMS_INTERNAL_URL).
    let httpError = null;
    try {
      const target = `${getHrmsProxyTarget()}/api/auth/phase2-bridge`;
      const { status, data } = await postJson(target, payload);
      if (status < 400 && data?.token) {
        return res.json({
          success: true,
          token: data.token,
          user: data.user,
          via: 'hrms-http',
        });
      }
      httpError = data?.message || `HRMS bridge HTTP ${status}`;
    } catch (err) {
      httpError = err?.message || String(err);
    }

    // 2) Inline Mongo + JWT fallback (works when HRMS Express is not running).
    try {
      const bridged = await bridgeHrmsSessionInline({
        email,
        displayName,
        secret,
      });
      return res.json({
        success: true,
        token: bridged.token,
        user: bridged.user,
        via: 'inline-mongo',
      });
    } catch (inlineErr) {
      console.error('[hrms-session] http:', httpError, '| inline:', inlineErr?.message || inlineErr);
      return res.status(502).json({
        success: false,
        message:
          inlineErr?.message ||
          httpError ||
          'HRMS backend unreachable for session bridge',
        detail: {
          http: httpError,
          inline: inlineErr?.message || String(inlineErr),
        },
      });
    }
  } catch (err) {
    console.error('[hrms-session]', err?.message || err);
    return res.status(502).json({
      success: false,
      message: 'HRMS backend unreachable for session bridge',
      detail: err?.message || String(err),
    });
  }
});

export default router;
