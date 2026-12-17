/**
 * Phase 2 frontend build = employer CRM UI + People/HRMS UI module.
 * HRMS is not a separate product deploy — it ships inside frontphase2.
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
    const child = spawn(cmd, args, {
      cwd,
      stdio: 'inherit',
      shell: isWin,
      env: { ...process.env, ...env },
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} → ${code}`))));
    child.on('error', reject);
  });
}

console.log('[build] Phase 2 employer UI …');
await run(process.execPath, ['--max-old-space-size=6144', './node_modules/next/dist/bin/next', 'build'], frontphase2);

if (!fs.existsSync(path.join(hrmsUi, 'package.json'))) {
  console.warn('[build] hrms-frontend module missing — People/HRMS UI will be unavailable');
  process.exit(0);
}

if (!fs.existsSync(path.join(hrmsUi, 'node_modules'))) {
  console.log('[build] Installing People/HRMS UI module deps …');
  await run(npm, ['ci'], hrmsUi);
}

console.log('[build] People/HRMS UI module (basePath /hrms-app) …');
await run(npm, ['run', 'build'], hrmsUi, {
  HRMS_BASE_PATH: '/hrms-app',
  NEXT_PUBLIC_API_BASE_URL: '/api/hrms',
  NEXT_TELEMETRY_DISABLED: '1',
  NODE_ENV: 'production',
});

if (!fs.existsSync(path.join(hrmsUi, '.next', 'BUILD_ID'))) {
  throw new Error('[build] People/HRMS UI build missing .next/BUILD_ID');
}

console.log('[build] Phase 2 frontend complete (CRM + People/HRMS)');
