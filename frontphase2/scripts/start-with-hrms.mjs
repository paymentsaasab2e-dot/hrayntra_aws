/**
 * Production start: Phase 2 Next (:3001) + vendored HRMS UI (:3002).
 * HRMS lives under frontphase2/hrms-frontend (Phase 2 module, not a separate deploy).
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
    await new Promise((resolve, reject) => {
      const install = spawn(npm, ['install'], {
        cwd: hrmsFe,
        stdio: 'inherit',
        shell: isWin,
      });
      install.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`hrms fe install ${c}`))));
    });
  }

  const hasBuild = fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'));
  if (!hasBuild) {
    console.log('[start] Building vendored HRMS UI (basePath /hrms-app) …');
    try {
      await new Promise((resolve, reject) => {
        const build = spawn(npm, ['run', 'build'], {
          cwd: hrmsFe,
          stdio: 'inherit',
          shell: isWin,
          env: {
            ...process.env,
            HRMS_BASE_PATH: '/hrms-app',
            NEXT_PUBLIC_API_BASE_URL: '',
            NEXT_TELEMETRY_DISABLED: '1',
            // Keep CRM up even if HRMS typecheck is strict in CI images.
            UAT_SKIP_FRONT_GATES: process.env.UAT_SKIP_FRONT_GATES || '',
          },
        });
        build.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`hrms fe build ${c}`))));
      });
    } catch (err) {
      console.error('[start] HRMS UI build failed — starting Phase 2 CRM only:', err?.message || err);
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

const hrms = await startHrmsFe();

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
