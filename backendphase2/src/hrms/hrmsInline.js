/**
 * People/HRMS API — always mounted in-process under /api/hrms (part of backendphase2).
 * Same idea as merged frontend: extra module folder, one Phase 2 process.
 * Prepared by `npm run hrms:prepare` (no separate Docker/product).
 */
import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';
import { toStandardMongoUri } from '../utils/mongoSrvUri.js';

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
  return true;
}

async function applyHrmsEnvOnce() {
  if (envApplied) return;
  envApplied = true;
  const childEnv = resolveHrmsChildEnv(process.env);
  // Prefer a seed-list URI so People/HRMS Prisma does not re-hit flaky Atlas SRV DNS.
  process.env.DATABASE_URL = await toStandardMongoUri(childEnv.DATABASE_URL);
  process.env.JWT_SECRET = childEnv.JWT_SECRET;
  process.env.HRMS_BRIDGE_SECRET = childEnv.HRMS_BRIDGE_SECRET;
  if (childEnv.RESEND_API_KEY) process.env.RESEND_API_KEY = childEnv.RESEND_API_KEY;
  if (childEnv.RESEND_FROM_EMAIL) process.env.RESEND_FROM_EMAIL = childEnv.RESEND_FROM_EMAIL;
  if (childEnv.HRMS_APP_URL) process.env.HRMS_APP_URL = childEnv.HRMS_APP_URL;
}

function getNewestMtimeMs(dirPath, predicate) {
  let newest = 0;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'scripts' || entry.name === 'node_modules') continue;
      const sub = getNewestMtimeMs(full, predicate);
      if (sub > newest) newest = sub;
    } else if (predicate(entry.name)) {
      try {
        const mtime = fs.statSync(full).mtimeMs;
        if (mtime > newest) newest = mtime;
      } catch {
        /* ignore */
      }
    }
  }
  return newest;
}

function ensureCompiled(hrmsRoot) {
  const distServer = path.join(hrmsRoot, 'dist', 'server.js');
  const srcDir = path.join(hrmsRoot, 'src');
  const srcServer = path.join(srcDir, 'server.ts');

  if (fs.existsSync(distServer)) {
    const distMtime = getNewestMtimeMs(path.join(hrmsRoot, 'dist'), (n) => n.endsWith('.js'));
    const srcMtime = getNewestMtimeMs(srcDir, (n) => n.endsWith('.ts') && !n.endsWith('.d.ts'));
    const localTscCheck = path.join(hrmsRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    if (srcMtime <= distMtime || !fs.existsSync(localTscCheck)) {
      return distServer;
    }
    console.log('[hrms-inline] Source changes detected in hrms-backend/src — recompiling…');
  }

  if (!fs.existsSync(srcServer)) {
    throw new Error(
      `[hrms-inline] People source missing at ${srcServer}. Keep hrms-backend inside backendphase2.`,
    );
  }

  console.log('[hrms-inline] Compiling People module…');
  const localTsc = path.join(hrmsRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  const tscArgs = fs.existsSync(localTsc)
    ? [localTsc, '-p', 'tsconfig.json']
    : null;
  if (!tscArgs) {
    throw new Error(
      '[hrms-inline] People typescript missing. From backendphase2 run: npm run hrms:prepare',
    );
  }
  const r = spawnSync(process.execPath, tscArgs, {
    cwd: hrmsRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (r.status !== 0 || !fs.existsSync(distServer)) {
    throw new Error(
      '[hrms-inline] People compile failed. From backendphase2 run: npm run hrms:prepare',
    );
  }
  return distServer;
}

/**
 * Load compiled People app and start attendance scheduler once.
 * @returns {Promise<import('express').Express>}
 */
export async function ensureHrmsInline() {
  if (hrmsApp) return hrmsApp;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await applyHrmsEnvOnce();
    const hrmsRoot = resolveHrmsRoot();
    if (!fs.existsSync(path.join(hrmsRoot, 'package.json'))) {
      throw new Error(
        `[hrms-inline] People module missing at ${hrmsRoot}. Expected backendphase2/hrms-backend.`,
      );
    }

    const distServer = ensureCompiled(hrmsRoot);

    const phase2Modules = path.join(phase2Root, 'node_modules');
    const hrmsClient = path.join(phase2Modules, '.prisma', 'hrms-client');
    if (!fs.existsSync(hrmsClient)) {
      console.log('[hrms-inline] Generating People prisma client…');
      const gen = spawnSync('npx', ['prisma', 'generate'], {
        cwd: hrmsRoot,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: process.env,
      });
      if (gen.status !== 0 || !fs.existsSync(hrmsClient)) {
        throw new Error(
          `[hrms-inline] People prisma client missing at ${hrmsClient}. Run: npm run hrms:prepare`,
        );
      }
    }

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
    const app =
      typeof mod.createHrmsApp === 'function'
        ? mod.createHrmsApp()
        : mod.default || mod.app || mod;
    if (typeof app !== 'function') {
      throw new Error('[hrms-inline] People module did not export an Express app');
    }
    if (typeof mod.startAttendanceScheduler === 'function') {
      mod.startAttendanceScheduler();
    }
    hrmsApp = app;
    console.log('[hrms-inline] People/HRMS API mounted in-process under /api/hrms');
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
      // Express 5 (body-parser 2.x) does not set req._body; prevent Phase 2's
      // Express 4 body parser from trying to re-read an already consumed stream.
      if (req.readable === false || req.readableEnded) {
        req._body = true;
      }
      if (err) {
        next(err);
      } else if (!res.headersSent) {
        res.status(404).json({ success: false, message: 'HRMS route not found' });
      }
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
