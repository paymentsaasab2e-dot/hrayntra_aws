/**
 * Production start: Phase 2 Next only (:3001).
 * HRMS UI/API are served by Phase 2 backend in-process (/hrms-app → API /hrms-ui, /api/hrms).
 * Set HRMS_INLINE_FE=0 to also spawn a legacy FE child on HRMS_FE_PORT.
 *
 * Marker: HRMS_START_FIX=2026-12-17-inline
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
const useLegacyFeChild = String(process.env.HRMS_INLINE_FE || '1').trim() === '0';

console.log('[start] HRMS_START_FIX=2026-12-17-inline');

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

async function startHrmsFeLegacyChild() {
  if (process.env.HRMS_SKIP_FE === '1') {
    console.log('[start] HRMS_SKIP_FE=1 — not starting HRMS UI child');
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
    if (!ok) return null;
  }

  const hasBuild = fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'));
  if (!hasBuild) {
    console.log('[start] Building vendored HRMS UI (basePath /hrms-app) …');
    const ok = await runNpm(['run', 'build'], hrmsFe, {
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
    });
    if (!ok || !fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'))) return null;
  }

  console.log(`[start] Starting legacy HRMS UI child on :${HRMS_PORT} …`);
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
  return child;
}

let hrms = null;
if (useLegacyFeChild) {
  try {
    hrms = await startHrmsFeLegacyChild();
  } catch (err) {
    console.error('[start] HRMS child start threw — continuing with Phase 2 only:', err?.message || err);
    hrms = null;
  }
} else {
  console.log('[start] HRMS UI via Phase 2 API in-process (/hrms-app → /hrms-ui) — no :3002 child');
}

const nextBin = path.join(frontphase2, 'node_modules', 'next', 'dist', 'bin', 'next');
console.log(`[start] Phase 2 on :${PHASE2_PORT} (HRMS same-origin /hrms-app)`);
const phase2 = spawn(
  process.execPath,
  [nextBin, 'start', '-H', '0.0.0.0', '-p', String(PHASE2_PORT)],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(PHASE2_PORT),
      HRMS_FE_FORCE_LOCAL: '1',
      NEXT_PUBLIC_HRMS_ORIGIN: '',
      ...(useLegacyFeChild
        ? { HRMS_FE_ORIGIN: `http://127.0.0.1:${HRMS_PORT}` }
        : { HRMS_FE_ORIGIN: '' }),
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
