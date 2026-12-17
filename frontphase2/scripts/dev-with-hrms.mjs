/**
 * Local merged FE — CRM + People/HRMS on :3001 only (no :3002).
 * People UI is served from hrms-frontend/.next (run build once if missing).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');
const hrmsUi = path.join(frontphase2, 'hrms-frontend');
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

function run(cmd, args, cwd, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit', shell: isWin, env: { ...process.env, ...env } });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(' ')} → ${code}`))));
    child.on('error', reject);
  });
}

if (!fs.existsSync(path.join(hrmsUi, '.next', 'BUILD_ID'))) {
  console.log('[dev] Building People/HRMS UI once (needed for merged :3001 server) …');
  await run(npm, ['run', 'build'], hrmsUi, {
    HRMS_BASE_PATH: '/hrms-app',
    NEXT_PUBLIC_API_BASE_URL: '/api/hrms',
    NEXT_TELEMETRY_DISABLED: '1',
  });
}

console.log('[dev] Merged frontphase2 on :3001 (CRM + People/HRMS, no :3002)');

const child = spawn(
  process.execPath,
  ['--max-old-space-size=8192', path.join(frontphase2, 'server.mjs')],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: process.env.PORT || '3001',
      HOSTNAME: process.env.HOSTNAME || '0.0.0.0',
      NEXT_PUBLIC_HRMS_ORIGIN: '',
      HRMS_FE_ORIGIN: '',
      HRMS_BASE_PATH: '/hrms-app',
      NEXT_PUBLIC_API_BASE_URL: '/api/hrms',
    },
    shell: false,
  },
);

function shutdown() {
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
child.on('exit', (code) => process.exit(code ?? 0));
