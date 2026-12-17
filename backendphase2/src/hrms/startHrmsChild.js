/**
 * Auto-starts Phase 3 HRMS backend as a child of Phase 2.
 * Env + database always come from Phase 2 `.env` (see resolveHrmsEnv.js).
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
  // Prefer vendored copy inside backendphase2 (normal Phase 2 deploy / Docker COPY . .)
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

/** Stop whatever is bound to HRMS_PORT so Phase 2 env is applied fresh. */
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
    for (const pid of pids) {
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
  // Keep backendphase3/.env aligned with Phase 2 so standalone scripts also match.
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
    console.warn('[hrms] Could not sync backendphase3/.env:', err?.message || err);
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

async function ensurePrismaClient(childEnv) {
  try {
    const brokenLocal = path.join(hrmsRoot, 'node_modules', '.prisma');
    if (fs.existsSync(brokenLocal)) {
      fs.rmSync(brokenLocal, { recursive: true, force: true });
      console.log('[hrms] Cleared hrms-backend/node_modules/.prisma (was shadowing CRM/runtime)');
    }
  } catch (err) {
    console.warn('[hrms] could not clear local .prisma:', err?.message || err);
  }

  try {
    const phase2PrismaCli = path.join(phase2Root, 'node_modules', 'prisma', 'build', 'index.js');
    const schemaPath = path.join(hrmsRoot, 'prisma', 'schema.prisma');
    if (fs.existsSync(phase2PrismaCli) && fs.existsSync(schemaPath)) {
      console.log('[hrms] Generating isolated Prisma client (.prisma/hrms-client) …');
      await new Promise((resolve, reject) => {
        const gen = spawn(process.execPath, [phase2PrismaCli, 'generate', `--schema=${schemaPath}`], {
          cwd: phase2Root,
          stdio: 'inherit',
          shell: false,
          env: childEnv,
        });
        gen.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`prisma generate exited ${code}`))));
      });
    }
  } catch (err) {
    console.warn('[hrms] prisma generate failed:', err?.message || err);
  }

  patchDistPrismaImport();
}

/**
 * @returns {Promise<import('child_process').ChildProcess | null>}
 */
async function spawnHrmsBackend() {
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

  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.RUNNING_IN_DOCKER === '1' ||
    process.env.HRMS_REUSE_PORT === '1';

  if (await checkHrmsPort(port)) {
    if (isProd) {
      console.log(`[hrms] HRMS already listening on :${port} — reusing`);
      lastSuccessfulListenAt = Date.now();
      return null;
    }
    console.log(`[hrms] Freeing :${port} so Phase 2 database/env is applied…`);
    freeHrmsPort(port);
    await new Promise((r) => setTimeout(r, 800));
  }

  const isWin = process.platform === 'win32';
  const npm = isWin ? 'npm.cmd' : 'npm';
  const tsNodeDevBin = path.join(hrmsRoot, 'node_modules', 'ts-node-dev', 'lib', 'bin.js');
  let hasDist = fs.existsSync(path.join(hrmsRoot, 'dist', 'server.js'));

  // Only require ts-node-dev when we must run TypeScript directly.
  // Production Docker images often omit devDependencies — do NOT block start on that.
  const needsInstall =
    !fs.existsSync(path.join(hrmsRoot, 'node_modules')) ||
    (!hasDist && !fs.existsSync(tsNodeDevBin));

  if (needsInstall) {
    console.log('[hrms] Installing HRMS backend dependencies …');
    await new Promise((resolve, reject) => {
      const install = spawn(npm, ['install', '--include=dev', '--legacy-peer-deps'], {
        cwd: hrmsRoot,
        stdio: 'inherit',
        shell: isWin,
      });
      install.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`npm install exited ${code}`))));
    });
  }

  await ensurePrismaClient(childEnv);

  hasDist = fs.existsSync(path.join(hrmsRoot, 'dist', 'server.js'));
  if (!hasDist) {
    console.log('[hrms] Building HRMS backend (dist missing) …');
    try {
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
      hasDist = fs.existsSync(path.join(hrmsRoot, 'dist', 'server.js'));
      patchDistPrismaImport();
    } catch (err) {
      console.warn('[hrms] build failed, falling back to dev:server:', err?.message || err);
    }
  }

  if (!hasDist && !fs.existsSync(tsNodeDevBin)) {
    throw new Error(
      '[hrms] No dist/server.js and ts-node-dev missing — cannot start HRMS. Rebuild the image or run npm run build in hrms-backend.',
    );
  }

  const spawnEnv = {
    ...childEnv,
    PORT: String(port),
    // Prefer Phase 2 node_modules for `.prisma/hrms-client` resolution.
    NODE_PATH: [path.join(phase2Root, 'node_modules'), childEnv.NODE_PATH || '']
      .filter(Boolean)
      .join(path.delimiter),
  };

  // Prefer direct node for production dist — avoids npm wrapper / missing npm in PATH edge cases.
  const spawnHrms = () => {
    if (hasDist) {
      console.log(`[hrms] Starting HRMS backend on :${port} (node dist/server.js) …`);
      return spawn(process.execPath, ['dist/server.js'], {
        cwd: hrmsRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        env: spawnEnv,
      });
    }
    console.log(`[hrms] Starting HRMS backend on :${port} (npm run dev:server) …`);
    return spawn(npm, ['run', 'dev:server'], {
      cwd: hrmsRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWin,
      env: spawnEnv,
    });
  };

  console.log(`[hrms] HRMS root: ${hrmsRoot}`);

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

      // Refresh budget after a healthy stretch so transient crashes can recover.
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
    await new Promise((r) => setTimeout(r, 500));
  }

  console.error(`[hrms] HRMS did not become ready on :${port} within timeout`);
  return child;
}

/**
 * @returns {Promise<import('child_process').ChildProcess | null>}
 */
export async function startHrmsChild() {
  if (startInFlight) return startInFlight;
  startInFlight = spawnHrmsBackend()
    .catch((err) => {
      console.warn('[hrms] failed to start API child:', err?.message || err);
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
  const port = getHrmsPort();
  if (await checkHrmsPort(port)) {
    lastSuccessfulListenAt = Date.now();
    return true;
  }

  if (process.env.HRMS_SKIP_CHILD === '1') {
    console.warn('[hrms] ensureHrmsRunning: HRMS_SKIP_CHILD=1 and nothing on :' + port);
    return false;
  }

  // Allow recovery even after the respawn budget was exhausted.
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
  // Prefer explicit upstream (separate host/container). Otherwise same-host child.
  const configured = String(
    process.env.HRMS_INTERNAL_URL || process.env.HRMS_PROXY_TARGET || '',
  )
    .trim()
    .replace(/\/$/, '');
  if (configured) return configured;
  // Re-read port at call time so runtime env / .env overrides apply.
  const port = getHrmsPort();
  // Same Node process tree / Docker container as Phase 2 — loopback is correct.
  return `http://127.0.0.1:${port}`;
}
