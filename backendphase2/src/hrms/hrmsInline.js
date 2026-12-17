/**
 * Mount vendored HRMS Express in-process under /api/hrms (no :5002 child).
 * Set HRMS_INLINE=0 to keep the legacy HTTP child/proxy path.
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const phase2Root = path.resolve(__dirname, '../..');

function resolveHrmsRoot() {
  const candidates = [
    process.env.HRMS_BACKEND_PATH,
    path.join(phase2Root, 'hrms-backend'),
    path.join(process.cwd(), 'hrms-backend'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(path.join(resolved, 'package.json'))) return resolved;
  }
  return path.join(phase2Root, 'hrms-backend');
}

/** @type {import('express').Express | null} */
let hrmsApp = null;
/** @type {Promise<import('express').Express> | null} */
let initPromise = null;
let envApplied = false;

export function isHrmsInlineEnabled() {
  // Default ON — opt out with HRMS_INLINE=0 for legacy child on HRMS_PORT.
  return String(process.env.HRMS_INLINE || '1').trim() !== '0';
}

function applyHrmsEnvOnce() {
  if (envApplied) return;
  envApplied = true;
  const childEnv = resolveHrmsChildEnv(process.env);
  // Never overwrite Phase 2 PORT with HRMS_PORT.
  process.env.DATABASE_URL = childEnv.DATABASE_URL;
  process.env.JWT_SECRET = childEnv.JWT_SECRET;
  process.env.HRMS_BRIDGE_SECRET = childEnv.HRMS_BRIDGE_SECRET;
  if (childEnv.RESEND_API_KEY) process.env.RESEND_API_KEY = childEnv.RESEND_API_KEY;
  if (childEnv.RESEND_FROM_EMAIL) process.env.RESEND_FROM_EMAIL = childEnv.RESEND_FROM_EMAIL;
  if (childEnv.HRMS_APP_URL) process.env.HRMS_APP_URL = childEnv.HRMS_APP_URL;
}

/**
 * Load compiled HRMS app and start its attendance scheduler once.
 * @returns {Promise<import('express').Express>}
 */
export async function ensureHrmsInline() {
  if (hrmsApp) return hrmsApp;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    applyHrmsEnvOnce();
    const hrmsRoot = resolveHrmsRoot();
    const distServer = path.join(hrmsRoot, 'dist', 'server.js');
    if (!fs.existsSync(distServer)) {
      throw new Error(
        `[hrms-inline] Missing ${distServer}. Build HRMS first (cd hrms-backend && npm run build).`,
      );
    }

    // Ensure Phase 2 node_modules (where .prisma/hrms-client lives) is visible.
    const phase2Modules = path.join(phase2Root, 'node_modules');
    if (fs.existsSync(phase2Modules)) {
      const parts = new Set(
        String(process.env.NODE_PATH || '')
          .split(path.delimiter)
          .map((p) => p.trim())
          .filter(Boolean),
      );
      parts.add(phase2Modules);
      process.env.NODE_PATH = [...parts].join(path.delimiter);
      try {
        const nodeRequire = createRequire(import.meta.url);
        nodeRequire('module').Module._initPaths();
      } catch {
        /* ignore */
      }
    }

    const requireFromHrms = createRequire(path.join(hrmsRoot, 'package.json'));
    const mod = requireFromHrms(distServer);
    const app = mod.default || mod.app || mod;
    if (typeof app !== 'function') {
      throw new Error('[hrms-inline] dist/server.js did not export an Express app');
    }
    if (typeof mod.startAttendanceScheduler === 'function') {
      mod.startAttendanceScheduler();
    }
    hrmsApp = app;
    console.log('[hrms-inline] HRMS API mounted in-process under /api/hrms (no :5002)');
    return app;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

/**
 * Express middleware: /api/hrms/* → HRMS /api/* (and /health, /uploads).
 */
export async function hrmsInlineMiddleware(req, res, next) {
  try {
    const app = await ensureHrmsInline();
    const rest = req.url || '/';
    const savedUrl = req.url;

    if (/^\/health(\?|$)/.test(rest)) {
      req.url = rest;
    } else if (/^\/uploads(\/|\?|$)/.test(rest)) {
      req.url = rest;
    } else {
      req.url = `/api${rest.startsWith('/') ? rest : `/${rest}`}`;
    }

    app(req, res, (err) => {
      req.url = savedUrl;
      if (err) next(err);
      else if (!res.headersSent) next();
    });
  } catch (err) {
    console.error('[hrms-inline]', err?.message || err);
    if (!res.headersSent) {
      res.status(503).json({
        error: 'HRMS inline API failed to start',
        detail: err?.message || String(err),
      });
    }
  }
}
