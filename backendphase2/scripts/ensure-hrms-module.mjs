/**
 * People/HRMS is part of backendphase2 — one prepare step with the rest of the API.
 * Installs deps, generates prisma client, compiles with hrms-backend's own TypeScript.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hrmsRoot = path.join(root, 'hrms-backend');
const hrmsClient = path.join(root, 'node_modules', '.prisma', 'hrms-client');

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, NODE_ENV: process.env.HRMS_PREPARE_NODE_ENV || 'development' },
  });
  if (r.status !== 0) {
    process.exit(r.status || 1);
  }
}

if (!fs.existsSync(path.join(hrmsRoot, 'package.json'))) {
  console.log('[hrms] skip — hrms-backend not present');
  process.exit(0);
}

console.log('[hrms] preparing People module…');
run('npm', ['install', '--legacy-peer-deps', '--include=dev'], hrmsRoot);
run('npx', ['prisma', 'generate'], hrmsRoot);

if (!fs.existsSync(hrmsClient)) {
  console.error(`[hrms] prisma client missing after generate: ${hrmsClient}`);
  process.exit(1);
}

const distServer = path.join(hrmsRoot, 'dist', 'server.js');
const srcServer = path.join(hrmsRoot, 'src', 'server.ts');
const localTsc = path.join(hrmsRoot, 'node_modules', 'typescript', 'bin', 'tsc');

if (fs.existsSync(srcServer)) {
  if (!fs.existsSync(localTsc)) {
    console.error('[hrms] typescript missing in hrms-backend — npm install failed?');
    process.exit(1);
  }
  // Always use People module's own tsc (not Phase 2's older typescript).
  run(process.execPath, [localTsc, '-p', 'tsconfig.json'], hrmsRoot);
  if (!fs.existsSync(distServer)) {
    console.error('[hrms] compile finished but dist/server.js missing');
    process.exit(1);
  }
}

console.log('[hrms] People module ready (mounted by Phase 2 under /api/hrms)');
