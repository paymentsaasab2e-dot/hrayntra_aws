/**
 * People/HRMS is part of backendphase2 — one prepare step with the rest of the API.
 * Installs deps, generates prisma client, compiles TS → dist (used in-process).
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hrmsRoot = path.join(root, 'hrms-backend');

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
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
run('npm', ['install', '--legacy-peer-deps'], hrmsRoot);
run('npx', ['prisma', 'generate'], hrmsRoot);

const distServer = path.join(hrmsRoot, 'dist', 'server.js');
const srcServer = path.join(hrmsRoot, 'src', 'server.ts');
if (fs.existsSync(srcServer)) {
  run('npx', ['tsc', '-p', 'tsconfig.json'], hrmsRoot);
  if (!fs.existsSync(distServer)) {
    console.error('[hrms] compile finished but dist/server.js missing');
    process.exit(1);
  }
}

console.log('[hrms] People module ready (mounted by Phase 2 under /api/hrms)');
