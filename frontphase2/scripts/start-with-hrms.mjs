/**
 * Production start: Phase 2 Next (:3001) + Phase 3 HRMS UI (:3002).
 * Same-origin /hrms-app/* rewrite targets the HRMS process in this container.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');
const root = path.resolve(frontphase2, '..');
const hrmsFe = path.join(root, 'frontphase3', 'hrms-frontend');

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
  if (!fs.existsSync(hrmsFe)) {
    console.warn('[start] frontphase3/hrms-frontend missing — /hrms-app will 500 until HRMS UI is deployed');
    return null;
  }
  if (await checkPort(HRMS_PORT)) {
    console.log(`[start] HRMS UI already on :${HRMS_PORT}`);
    return null;
  }

  const hasBuild = fs.existsSync(path.join(hrmsFe, '.next', 'BUILD_ID'));
  if (!hasBuild) {
    console.log('[start] Building HRMS frontend (first run) …');
    await new Promise((resolve, reject) => {
      const build = spawn(npm, ['run', 'build'], {
        cwd: hrmsFe,
        stdio: 'inherit',
        shell: isWin,
        env: {
          ...process.env,
          HRMS_BASE_PATH: '/hrms-app',
          NEXT_PUBLIC_API_BASE_URL: '',
        },
      });
      build.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`hrms fe build exited ${c}`))));
    });
  }

  console.log(`[start] Starting HRMS UI on :${HRMS_PORT} (basePath /hrms-app) …`);
  const child = spawn(npm, ['run', 'start', '--', '-H', '0.0.0.0', '-p', String(HRMS_PORT)], {
    cwd: hrmsFe,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      PORT: String(HRMS_PORT),
      HRMS_BASE_PATH: '/hrms-app',
      // Same-origin embed resolves API via window.location (see hrms api.ts)
      NEXT_PUBLIC_API_BASE_URL: '',
    },
  });
  child.on('exit', (code) => console.warn(`[start] HRMS UI exited (${code})`));

  for (let i = 0; i < 60; i++) {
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
console.log(`[start] Phase 2 on :${PHASE2_PORT} — /hrms-app → 127.0.0.1:${HRMS_PORT}/hrms-app`);
const phase2 = spawn(
  process.execPath,
  [nextBin, 'start', '-H', '0.0.0.0', '-p', String(PHASE2_PORT)],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(PHASE2_PORT),
      // Do NOT default HRMS_FE_ORIGIN to 127.0.0.1 — that breaks testing/prod
      // when FE and HRMS UI are not in the same container. Route handler uses API /api/hrms-ui.
      // Set HRMS_FE_FORCE_LOCAL=1 only for same-host local embeds.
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
