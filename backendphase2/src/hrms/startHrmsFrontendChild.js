/**
 * Start Phase 3 HRMS Next UI as a child of Phase 2 API.
 * Phase 2 frontend rewrites /hrms-app → {API}/hrms-ui/hrms-app (same Docker network).
 */
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const phase2Root = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(phase2Root, '..');

const HRMS_FE_PORT = Number(process.env.HRMS_FE_PORT || 3002);

function resolveHrmsFeRoot() {
  // Prefer FE next to this API repo, then vendored Phase 2 front, then legacy frontphase3.
  const frontphase2 = path.join(repoRoot, 'frontphase2');
  const candidates = [
    process.env.HRMS_FRONTEND_PATH,
    path.join(frontphase2, 'hrms-frontend'),
    path.join(repoRoot, 'frontphase3', 'hrms-frontend'),
    path.join(phase2Root, 'hrms-frontend'),
    path.join(process.cwd(), 'hrms-frontend'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(path.join(resolved, 'package.json'))) return resolved;
  }
  return path.join(frontphase2, 'hrms-frontend');
}

function checkPort(port) {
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

export function getHrmsFrontendProxyTarget() {
  const configured = String(process.env.HRMS_FE_INTERNAL_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  return `http://127.0.0.1:${HRMS_FE_PORT}`;
}

/**
 * @returns {Promise<import('child_process').ChildProcess | null>}
 */
export async function startHrmsFrontendChild() {
  // Default: in-process Next under /hrms-ui (no :3002). Opt into child with HRMS_INLINE_FE=0.
  try {
    const { isHrmsFeInlineEnabled, prepareHrmsFrontendInline } = await import('./hrmsFeInline.js');
    if (isHrmsFeInlineEnabled()) {
      await prepareHrmsFrontendInline();
      console.log('[hrms-fe] Inline UI enabled — skipping :3002 child');
      return null;
    }
  } catch (err) {
    console.warn('[hrms-fe] inline prepare failed, falling back to child:', err?.message || err);
  }

  if (process.env.HRMS_SKIP_FE === '1') {
    console.log('[hrms-fe] HRMS_SKIP_FE=1 — not spawning HRMS UI');
    return null;
  }

  const hrmsFe = resolveHrmsFeRoot();
  if (!fs.existsSync(hrmsFe)) {
    console.warn('[hrms-fe] Missing frontphase3/hrms-frontend — /hrms-ui disabled');
    return null;
  }

  if (await checkPort(HRMS_FE_PORT)) {
    console.log(`[hrms-fe] HRMS UI already on :${HRMS_FE_PORT}`);
    return null;
  }

  const isWin = process.platform === 'win32';
  const npm = isWin ? 'npm.cmd' : 'npm';
  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.RUNNING_IN_DOCKER === '1';

  if (!fs.existsSync(path.join(hrmsFe, 'node_modules'))) {
    console.log('[hrms-fe] Installing HRMS frontend deps …');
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
  if (isProd && !hasBuild) {
    console.log('[hrms-fe] Building HRMS UI with basePath /hrms-app …');
    await new Promise((resolve, reject) => {
      const build = spawn(npm, ['run', 'build'], {
        cwd: hrmsFe,
        stdio: 'inherit',
        shell: isWin,
        env: {
          ...process.env,
          HRMS_BASE_PATH: '/hrms-app',
          NEXT_TELEMETRY_DISABLED: '1',
        },
      });
      build.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`hrms fe build ${c}`))));
    });
  }

  const startArgs = isProd
    ? ['run', 'start', '--', '-H', '0.0.0.0', '-p', String(HRMS_FE_PORT)]
    : ['run', 'dev', '--', '-H', '0.0.0.0', '-p', String(HRMS_FE_PORT)];

  console.log(`[hrms-fe] Starting HRMS UI on :${HRMS_FE_PORT} (${startArgs.join(' ')}) …`);
  const child = spawn(npm, startArgs, {
    cwd: hrmsFe,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
    env: {
      ...process.env,
      PORT: String(HRMS_FE_PORT),
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });

  const prefix = (buf) =>
    String(buf)
      .split(/\r?\n/)
      .filter(Boolean)
      .forEach((line) => console.log(`[hrms-fe] ${line}`));
  child.stdout?.on('data', prefix);
  child.stderr?.on('data', prefix);
  child.on('exit', (code) => console.warn(`[hrms-fe] exited (${code})`));

  for (let i = 0; i < 90; i++) {
    if (await checkPort(HRMS_FE_PORT)) {
      console.log(`[hrms-fe] ready on :${HRMS_FE_PORT}`);
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  return child;
}
