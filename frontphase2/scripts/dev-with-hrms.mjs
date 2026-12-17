/**
 * Single Phase 2 frontend command that also starts Phase 3 HRMS UI.
 * Browser uses same-origin /hrms-app/* (Next rewrite → :3002).
 * HRMS API goes through Phase 2 backend /api/hrms (no separate BE terminal).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');
const root = path.resolve(frontphase2, '..');
// Prefer vendored Phase 2 module, fall back to legacy frontphase3 path.
const hrmsFe = fs.existsSync(path.join(frontphase2, 'hrms-frontend', 'package.json'))
  ? path.join(frontphase2, 'hrms-frontend')
  : path.join(root, 'frontphase3', 'hrms-frontend');

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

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

function writeHrmsEnvLocal() {
  const envLocal = path.join(hrmsFe, '.env.local');
  // Talk to Phase 2 proxy — one API host for CRM + HRMS
  const body = `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:5001/api/hrms
`;
  fs.writeFileSync(envLocal, body, 'utf8');
}

async function startHrmsFe() {
  if (!fs.existsSync(hrmsFe)) {
    console.warn('[dev] frontphase3/hrms-frontend missing — HRMS UI not started');
    return null;
  }
  if (await checkPort(3002)) {
    console.log('[dev] HRMS UI already on :3002');
    return null;
  }
  if (!fs.existsSync(path.join(hrmsFe, 'node_modules'))) {
    console.log('[dev] Installing HRMS frontend deps …');
    await new Promise((resolve, reject) => {
      const install = spawn(npm, ['install'], { cwd: hrmsFe, stdio: 'inherit', shell: isWin });
      install.on('exit', (c) => (c === 0 ? resolve() : reject(new Error('hrms fe install failed'))));
    });
  }
  writeHrmsEnvLocal();
  console.log('[dev] Starting HRMS UI on :3002 with basePath /hrms-app …');
  // package.json already uses `next dev --webpack` (Turbopack/native SWC broken on this Windows host).
  const child = spawn(npm, ['run', 'dev', '--', '-p', '3002'], {
    cwd: hrmsFe,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:5001/api/hrms',
    },
  });
  child.on('exit', (code) => console.warn(`[dev] HRMS UI exited (${code})`));
  return child;
}

console.log('[dev] Phase 2 + HRMS (one command) — CRM :3001, HRMS embed /hrms-app → :3002');
const hrms = await startHrmsFe();

const nextBin = path.join(frontphase2, 'node_modules', 'next', 'dist', 'bin', 'next');
const phase2 = spawn(
  process.execPath,
  ['--max-old-space-size=8192', nextBin, 'dev', '-p', '3001'],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    env: {
      ...process.env,
      // Direct :3002 embed — avoids broken ws://3001/hrms-app/_next/webpack-hmr
      NEXT_PUBLIC_HRMS_ORIGIN: 'http://127.0.0.1:3002',
      NEXT_PUBLIC_HRMS_FE_PORT: '3002',
      HRMS_FE_FORCE_LOCAL: '1',
      HRMS_FE_ORIGIN: 'http://127.0.0.1:3002',
      HRMS_FE_PORT: '3002',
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
