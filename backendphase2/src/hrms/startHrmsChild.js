/**
 * Auto-starts vendored HRMS backend as a child of Phase 2 on HRMS_PORT (default 5002).
 * Env + database always come from Phase 2 `.env` (see resolveHrmsEnv.js).
 *
 * Production / Docker: image build installs deps and compiles `hrms-backend/dist`.
 * Runtime only spawns `node dist/server.js` — no npm install / tsc on container start.
 */
import { spawn, execSync } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveHrmsChildEnv } from './resolveHrmsEnv.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const phase2Root = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(phase2Root, '..');

function resolveHrmsRoot() {
  const candidates = [
    process.env.HRMS_BACKEND_PATH,
    path.join(phase2Root, 'hrms-backend'),
    path.join(process.cwd(), 'hrms-backend'),
    path.join(repoRoot, 'backendphase3', 'hrms-backend'),
    path.join(process.cwd(), '..', 'backendphase3', 'hrms-backend'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(path.join(resolved, 'package.json'))) return resolved;
  }
  return path.join(phase2Root, 'hrms-backend');
}

const hrmsRoot = resolveHrmsRoot();
const HRMS_PORT = Number(process.env.HRMS_PORT || 5002);

/** @type {import('child_process').ChildProcess | null} */
let managedChild = null;
/** @type {Promise<import('child_process').ChildProcess | null> | null} */
let startInFlight = null;
let respawnBudget = 0;
let lastSuccessfulListenAt = 0;

function getHrmsPort() {
  return Number(process.env.HRMS_PORT || HRMS_PORT || 5002);
}

function isProdLike() {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.RUNNING_IN_DOCKER === '1' ||
    process.env.HRMS_REUSE_PORT === '1'
  );
}

export function checkHrmsPort(port = getHrmsPort()) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(800, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function freeHrmsPort(port) {
  if (process.platform !== 'win32') {
    try {
      execSync(`fuser -k ${port}/tcp`, { stdio: 'ignore' });
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    const out = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8' });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes('LISTENING')) continue;
      const parts = line.trim().split(/\s+/);
      const pid = parts[parts.length - 1];
      if (pid && /^\d+$/.test(pid) && pid !== '0') pids.add(pid);
    }
    const selfPid = String(process.pid);
    for (const pid of pids) {
      // Never kill Phase 2 itself (e.g. when PORT was wrongly set to HRMS_PORT).
      if (pid === selfPid) {
        console.warn(
          `[hrms] Refusing to free :${port} — that listener is this process (PID ${pid}). Check PORT vs HRMS_PORT.`,
        );
        continue;
      }
      try {
        execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' });
        console.log(`[hrms] Stopped PID ${pid} on :${port}`);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* nothing listening */
  }
}

function syncHrmsDotEnv(childEnv) {
  const envPath = path.join(hrmsRoot, '.env');
  const lines = [
    '# Auto-synced from backendphase2/.env — do not edit by hand for local merge',
    `DATABASE_URL="${childEnv.DATABASE_URL}"`,
    `JWT_SECRET="${childEnv.JWT_SECRET}"`,
    `HRMS_BRIDGE_SECRET="${childEnv.HRMS_BRIDGE_SECRET}"`,
    `PORT=${childEnv.PORT}`,
    `HRMS_APP_URL="${childEnv.HRMS_APP_URL}"`,
    `RESEND_API_KEY="${childEnv.RESEND_API_KEY || ''}"`,
    `RESEND_FROM_EMAIL="${childEnv.RESEND_FROM_EMAIL || ''}"`,
    '',
  ];
  try {
    fs.writeFileSync(envPath, lines.join('\n'), 'utf8');
  } catch (err) {
    console.warn('[hrms] Could not sync hrms-backend/.env:', err?.message || err);
  }
}

function patchDistPrismaImport() {
  try {
    const distPrisma = path.join(hrmsRoot, 'dist', 'shared', 'prisma.js');
    if (!fs.existsSync(distPrisma)) return;
    const raw = fs.readFileSync(distPrisma, 'utf8');
    if (raw.includes('require("@prisma/client")') || raw.includes("require('@prisma/client')")) {
      fs.writeFileSync(
        distPrisma,
        raw
          .replace('require("@prisma/client")', 'require(".prisma/hrms-client")')
          .replace("require('@prisma/client')", "require('.prisma/hrms-client')"),
        'utf8',
      );
      console.log('[hrms] Patched dist/shared/prisma.js → .prisma/hrms-client');
    }
  } catch (err) {
    console.warn('[hrms] dist prisma patch skipped:', err?.message || err);
  }
}

function assertDistReady() {
  const distServer = path.join(hrmsRoot, 'dist', 'server.js');
  if (fs.existsSync(distServer)) return distServer;
  throw new Error(
    `[hrms] Missing ${distServer}. Build HRMS during image/CI (cd hrms-backend && npm run build). ` +
      'Runtime no longer runs npm install / tsc on container start.',
  );
}

/**
 * @returns {Promise<import('child_process').ChildProcess | null>}
 */
async function spawnHrmsBackend() {
  // Default: in-process mount via hrmsInline (no :5002). Opt into child with HRMS_INLINE=0.
  try {
    const { isHrmsInlineEnabled, ensureHrmsInline } = await import('./hrmsInline.js');
    if (isHrmsInlineEnabled()) {
      await ensureHrmsInline();
      console.log('[hrms] Inline API enabled — skipping :5002 child');
      return null;
    }
  } catch (err) {
    console.warn('[hrms] inline bootstrap failed, falling back to child:', err?.message || err);
  }

  if (process.env.HRMS_SKIP_CHILD === '1') {
    console.log('[hrms] HRMS_SKIP_CHILD=1 — not spawning HRMS backend');
    return null;
  }

  if (!fs.existsSync(path.join(hrmsRoot, 'package.json'))) {
    console.warn(`[hrms] Missing hrms-backend at ${hrmsRoot} — HRMS API disabled`);
    return null;
  }

  const childEnv = resolveHrmsChildEnv(process.env);
  syncHrmsDotEnv(childEnv);

  const port = Number(childEnv.PORT || getHrmsPort());
  const dbHost = (() => {
    try {
      return childEnv.DATABASE_URL.replace(/^mongodb(\+srv)?:\/\//, '').split('/')[0].split('@').pop();
    } catch {
      return '(unknown)';
    }
  })();
  console.log(`[hrms] Using Phase 2 env — DB host ${dbHost}, port ${port}`);

  if (await checkHrmsPort(port)) {
    if (isProdLike()) {
      console.log(`[hrms] HRMS already listening on :${port} — reusing`);
      lastSuccessfulListenAt = Date.now();
      return null;
    }
    console.log(`[hrms] Freeing :${port} so Phase 2 database/env is applied…`);
    freeHrmsPort(port);
    await new Promise((r) => setTimeout(r, 800));
  }

  // Local/dev only: optional one-shot build when dist is missing.
  // Never install deps or compile in Docker/production — that belongs in the image build.
  let distServer;
  try {
    distServer = assertDistReady();
  } catch (err) {
    if (isProdLike() || process.env.HRMS_ALLOW_RUNTIME_BUILD !== '1') {
      console.error(String(err?.message || err));
      throw err;
    }
    const isWin = process.platform === 'win32';
    const npm = isWin ? 'npm.cmd' : 'npm';
    console.warn('[hrms] dist missing — HRMS_ALLOW_RUNTIME_BUILD=1, running local npm run build once…');
    await new Promise((resolve, reject) => {
      const build = spawn(npm, ['run', 'build'], {
        cwd: hrmsRoot,
        stdio: 'inherit',
        shell: isWin,
        env: childEnv,
      });
      build.on('exit', (code) =>
        code === 0 ? resolve() : reject(new Error(`hrms be build exited ${code}`)),
      );
    });
    distServer = assertDistReady();
  }

  patchDistPrismaImport();

  const spawnEnv = {
    ...childEnv,
    PORT: String(port),
    NODE_PATH: [path.join(phase2Root, 'node_modules'), childEnv.NODE_PATH || '']
      .filter(Boolean)
      .join(path.delimiter),
  };

  const spawnHrms = () => {
    console.log(`[hrms] Starting HRMS backend on :${port} (node dist/server.js) …`);
    console.log(`[hrms] HRMS root: ${hrmsRoot}`);
    return spawn(process.execPath, [path.relative(hrmsRoot, distServer) || 'dist/server.js'], {
      cwd: hrmsRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      env: spawnEnv,
    });
  };

  const prefix = (buf) =>
    String(buf)
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => console.log(`[hrms-be] ${line}`));

  const attach = (proc) => {
    managedChild = proc;
    proc.stdout?.on('data', prefix);
    proc.stderr?.on('data', prefix);
    proc.on('exit', (code, signal) => {
      if (managedChild === proc) managedChild = null;
      console.warn(`[hrms] HRMS backend exited with code ${code}${signal ? ` signal ${signal}` : ''}`);

      if (lastSuccessfulListenAt && Date.now() - lastSuccessfulListenAt > 60_000) {
        respawnBudget = 0;
      }
      if (respawnBudget >= 8) {
        console.error('[hrms] Too many HRMS restarts — giving up until ensureHrmsRunning()');
        return;
      }
      respawnBudget += 1;
      console.log(`[hrms] Restarting HRMS backend (attempt ${respawnBudget}/8) …`);
      setTimeout(() => {
        if (managedChild && !managedChild.killed) return;
        try {
          assertDistReady();
        } catch (e) {
          console.error('[hrms] cannot restart —', e?.message || e);
          return;
        }
        const next = spawnHrms();
        attach(next);
      }, 1500);
    });
  };

  const child = spawnHrms();
  attach(child);

  for (let i = 0; i < 60; i++) {
    if (await checkHrmsPort(port)) {
      lastSuccessfulListenAt = Date.now();
      respawnBudget = 0;
      console.log(`[hrms] HRMS backend ready on :${port}`);
      return child;
    }
    // Surface early crash instead of waiting the full timeout blindly.
    if (!managedChild || managedChild.exitCode != null) {
      console.error(
        `[hrms] HRMS process exited before listen (code=${managedChild?.exitCode ?? 'n/a'}). Check [hrms-be] logs above.`,
      );
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  if (!(await checkHrmsPort(port))) {
    console.error(`[hrms] HRMS did not become ready on :${port} within timeout`);
  }
  return child;
}

/**
 * @returns {Promise<import('child_process').ChildProcess | null>}
 */
export async function startHrmsChild() {
  if (startInFlight) return startInFlight;
  startInFlight = spawnHrmsBackend()
    .catch((err) => {
      console.error('[hrms] failed to start API child:', err?.message || err);
      return null;
    })
    .finally(() => {
      startInFlight = null;
    });
  return startInFlight;
}

/**
 * Used by the HRMS proxy when loopback connect is refused — bring the child back up.
 * @returns {Promise<boolean>} true if port is accepting connections
 */
export async function ensureHrmsRunning() {
  try {
    const { isHrmsInlineEnabled, ensureHrmsInline } = await import('./hrmsInline.js');
    if (isHrmsInlineEnabled()) {
      await ensureHrmsInline();
      lastSuccessfulListenAt = Date.now();
      return true;
    }
  } catch (err) {
    console.warn('[hrms] ensureHrmsRunning inline failed:', err?.message || err);
    return false;
  }

  const port = getHrmsPort();
  if (await checkHrmsPort(port)) {
    lastSuccessfulListenAt = Date.now();
    return true;
  }

  if (process.env.HRMS_SKIP_CHILD === '1') {
    console.warn('[hrms] ensureHrmsRunning: HRMS_SKIP_CHILD=1 and nothing on :' + port);
    return false;
  }

  respawnBudget = 0;
  console.warn(`[hrms] ensureHrmsRunning: nothing on :${port} — starting child`);
  await startHrmsChild();

  for (let i = 0; i < 40; i++) {
    if (await checkHrmsPort(port)) {
      lastSuccessfulListenAt = Date.now();
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

export function getHrmsProxyTarget() {
  const configured = String(
    process.env.HRMS_INTERNAL_URL || process.env.HRMS_PROXY_TARGET || '',
  )
    .trim()
    .replace(/\/$/, '');
  if (configured) return configured;
  const port = getHrmsPort();
  return `http://127.0.0.1:${port}`;
}
