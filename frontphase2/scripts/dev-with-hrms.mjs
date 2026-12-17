/**
 * Phase 2 frontend only on :3001.
 * HRMS UI is served same-origin via /hrms-app → Phase 2 API /hrms-ui (in-process, no :3002).
 * HRMS API is /api/hrms on :5001 (in-process, no :5002).
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = path.resolve(__dirname, '..');

console.log('[dev] Phase 2 frontend on :3001 — HRMS via same-origin /hrms-app (API in-process, no :3002/:5002)');

const nextBin = path.join(frontphase2, 'node_modules', 'next', 'dist', 'bin', 'next');
const phase2 = spawn(
  process.execPath,
  ['--max-old-space-size=8192', nextBin, 'dev', '-p', '3001'],
  {
    cwd: frontphase2,
    stdio: 'inherit',
    env: {
      ...process.env,
      // Same-origin embed — do not point at a separate :3002 process.
      NEXT_PUBLIC_HRMS_ORIGIN: '',
      HRMS_FE_FORCE_LOCAL: '1',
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
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

phase2.on('exit', (code) => {
  process.exit(code ?? 0);
});
