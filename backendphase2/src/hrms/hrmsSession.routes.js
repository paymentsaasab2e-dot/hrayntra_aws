/**
 * Phase 2 → HRMS session bridge.
 * Authenticated Phase 2 users get an HRMS JWT so the CRM login unlocks Phase 3.
 */
import express from 'express';
import http from 'http';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { getHqEnabledModules } from '../modules/setting/recruitmentMode.service.js';
import { getHrmsProxyTarget } from './startHrmsChild.js';

const router = express.Router();

function postJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port,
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
    req.setTimeout(12_000, () => {
      req.destroy(new Error('HRMS bridge timeout'));
    });
    req.end(payload);
  });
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

    const secret =
      process.env.HRMS_BRIDGE_SECRET ||
      process.env.HRMS_JWT_SECRET ||
      process.env.JWT_ACCESS_SECRET ||
      'hrms-local-dev-secret-change-in-production';

    const roleName =
      req.user?.systemRole?.roleName ||
      (typeof req.user?.role === 'string' ? req.user.role : req.user?.role?.name) ||
      '';

    const target = `${getHrmsProxyTarget()}/api/auth/phase2-bridge`;
    const { status, data } = await postJson(target, {
      email,
      displayName: req.user?.name || req.user?.firstName || email,
      roleHint: roleName,
      secret,
    });

    if (status >= 400 || !data?.token) {
      return res.status(502).json({
        success: false,
        message: data?.message || 'HRMS session bridge failed',
        detail: data,
      });
    }

    return res.json({
      success: true,
      token: data.token,
      user: data.user,
    });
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
