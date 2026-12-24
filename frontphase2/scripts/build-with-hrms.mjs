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
await run(process.execPath, ['--max-old-space-size=3072', './node_modules/next/dist/bin/next', 'build'], frontphase2);

// Next runtime does not need the webpack cache. Drop it before the People UI install/build.
fs.rmSync(path.join(frontphase2, '.next', 'cache'), { recursive: true, force: true });

if (!fs.existsSync(path.join(hrmsUi, 'package.json'))) {
  console.warn('[build] hrms-frontend module missing — People/HRMS UI will be unavailable');
  process.exit(0);
}

const hrmsNextBin = path.join(hrmsUi, 'node_modules', 'next', 'dist', 'bin', 'next');
if (!fs.existsSync(hrmsNextBin)) {
  console.log('[build] Installing People/HRMS UI module deps …');
  try {
    await run(npm, ['ci', '--include=dev', '--no-audit', '--no-fund'], hrmsUi, {
      NODE_ENV: 'development',
      npm_config_production: 'false',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `${message}. If the log says ENOSPC, the server disk is full. Free Docker space with: docker system prune -af && docker builder prune -af`,
    );
  }
  await run(npm, ['cache', 'clean', '--force'], hrmsUi).catch(() => undefined);
}

console.log('[build] People/HRMS UI module (basePath /hrms-app) …');
await run(npm, ['run', 'build'], hrmsUi, {
  HRMS_BASE_PATH: '/hrms-app',
  NEXT_PUBLIC_API_BASE_URL: '/api/hrms',
  NEXT_TELEMETRY_DISABLED: '1',
  NODE_ENV: 'production',
});
fs.rmSync(path.join(hrmsUi, '.next', 'cache'), { recursive: true, force: true });

if (!fs.existsSync(path.join(hrmsUi, '.next', 'BUILD_ID'))) {
  throw new Error('[build] People/HRMS UI build missing .next/BUILD_ID');
}

console.log('[build] Phase 2 frontend complete (CRM + People/HRMS)');
