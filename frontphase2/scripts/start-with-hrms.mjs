/**
 * Production start: Phase 2 Next (:3001) + vendored HRMS UI (:3002).
 * HRMS lives under frontphase2/hrms-frontend (Phase 2 module, not a separate deploy).
 *
 * Marker: HRMS_START_FIX=2026-12-17 — if logs still show Pending/PENDING type errors
 * without this marker, the container image was not rebuilt from latest git.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');
const hrmsFe = path.join(frontphase2, 'hrms-frontend');

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
const HRMS_PORT = Number(process.env.HRMS_FE_PORT || 3002);
const PHASE2_PORT = Number(process.env.PORT || 3001);

console.log('[start] HRMS_START_FIX=2026-12-17');

function checkPort(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(600, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function runNpm(args, cwd, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(npm, args, {
      cwd,
      stdio: 'inherit',
      shell: isWin,
      env: { ...process.env, ...env },
    });
    child.on('exit', (code) => resolve(code === 0));
    child.on('error', (err) => {
      console.error('[start] spawn failed:', err?.message || err);
      resolve(false);
    });
  });
}

async function startHrmsFe() {
  if (process.env.HRMS_SKIP_FE === '1') {
    console.log('[start] HRMS_SKIP_FE=1 — not starting HRMS UI');
    return null;
  }
  if (!fs.existsSync(path.join(hrmsFe, 'package.json'))) {
    console.warn('[start] frontphase2/hrms-frontend missing — HRMS UI not started');
    return null;
  }
  if (await checkPort(HRMS_PORT)) {
    console.log(`[start] HRMS UI already on :${HRMS_PORT}`);
    return null;
  }

  if (!fs.existsSync(path.join(hrmsFe, 'node_modules'))) {
    console.log('[start] Installing vendored HRMS frontend deps …');
    const ok = await runNpm(['install'], hrmsFe);
    if (!ok) {
      console.error('[start] HRMS fe install failed — starting Phase 2 CRM only');
      return null;
    }
  }

  const hasBuild = fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'));
  if (!hasBuild) {
    console.log('[start] Building vendored HRMS UI (basePath /hrms-app) …');
    const ok = await runNpm(['run', 'build'], hrmsFe, {
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
    });
    if (!ok || !fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'))) {
      console.error('[start] HRMS UI build failed — starting Phase 2 CRM only');
      return null;
    }
  }

  console.log(`[start] Starting HRMS UI on :${HRMS_PORT} (Phase 2 module) …`);
  const child = spawn(npm, ['run', 'start', '--', '-H', '0.0.0.0', '-p', String(HRMS_PORT)], {
    cwd: hrmsFe,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      PORT: String(HRMS_PORT),
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  child.on('exit', (code) => console.warn(`[start] HRMS UI exited (${code})`));

  for (let i = 0; i < 90; i++) {
    if (await checkPort(HRMS_PORT)) {
      console.log(`[start] HRMS UI ready on :${HRMS_PORT}`);
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return child;
}

let hrms = null;
try {
  hrms = await startHrmsFe();
} catch (err) {
  console.error('[start] HRMS start threw — continuing with Phase 2 CRM only:', err?.message || err);
  hrms = null;
}

const nextBin = path.join(frontphase2, 'node_modules', 'next', 'dist', 'bin', 'next');
console.log(`[start] Phase 2 on :${PHASE2_PORT} + HRMS module on :${HRMS_PORT}`);
const phase2 = spawn(
  process.execPath,
  [nextBin, 'start', '-H', '0.0.0.0', '-p', String(PHASE2_PORT)],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    // Same container: /hrms-app route may use loopback to the sibling HRMS UI.
    env: {
      ...process.env,
      PORT: String(PHASE2_PORT),
      HRMS_FE_FORCE_LOCAL: '1',
      HRMS_FE_ORIGIN: `http://127.0.0.1:${HRMS_PORT}`,
      NEXT_PUBLIC_HRMS_ORIGIN: '',
    },
    shell: false,
  },
);

function shutdown() {
  try {
    phase2.kill();
  } catch {
    /* ignore */
  }
  try {
    hrms?.kill();
  } catch {
    /* ignore */
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

phase2.on('exit', (code) => {
  try {
    hrms?.kill();
  } catch {
    /* ignore */
  }
  process.exit(code ?? 0);
});
