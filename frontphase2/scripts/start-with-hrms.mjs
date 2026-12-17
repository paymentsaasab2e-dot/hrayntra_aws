/**
 * Production merged FE — CRM + People/HRMS on :3001 only (no :3002).
 * Run `npm run build` first (builds both Next apps).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');
const hrmsUi = path.join(frontphase2, 'hrms-frontend');

if (!fs.existsSync(path.join(frontphase2, '.next', 'BUILD_ID'))) {
  console.error('[start] Missing frontphase2 .next — run npm run build');
  process.exit(1);
}
if (!fs.existsSync(path.join(hrmsUi, '.next', 'BUILD_ID'))) {
  console.error('[start] Missing hrms-frontend .next — run npm run build');
  process.exit(1);
}

console.log('[start] Merged frontphase2 on :3001 (CRM + People/HRMS, no :3002)');

const child = spawn(process.execPath, [path.join(frontphase2, 'server.mjs')], {
  cwd: frontphase2,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: process.env.PORT || '3001',
    HOSTNAME: process.env.HOSTNAME || '0.0.0.0',
    NEXT_PUBLIC_HRMS_ORIGIN: '',
    HRMS_FE_ORIGIN: '',
    HRMS_BASE_PATH: '/hrms-app',
    NEXT_PUBLIC_API_BASE_URL: '/api/hrms',
  },
  shell: false,
});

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
