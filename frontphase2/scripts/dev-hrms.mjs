/**
 * Starts Phase 3 HRMS frontend (port 3002) + backend (port 5000)
 * so Phase 2 can embed it under /hrms without a second manual terminal.
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import net from 'node:net';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const fe = path.join(root, 'frontphase3', 'hrms-frontend');
const be = path.join(root, 'backendphase3', 'hrms-backend');

function mustExist(dir, label) {
  if (!fs.existsSync(dir)) {
    console.error(`[dev-hrms] Missing ${label}: ${dir}`);
    process.exit(1);
  }
}

mustExist(fe, 'frontphase3/hrms-frontend');
mustExist(be, 'backendphase3/hrms-backend');

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

function installIfNeeded(cwd, label) {
  if (fs.existsSync(path.join(cwd, 'node_modules'))) return;
  console.log(`[dev-hrms] Installing dependencies for ${label} (first run) …`);
  const result = spawnSync(npm, ['install'], {
    cwd,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.status !== 0) {
    console.error(`[dev-hrms] npm install failed for ${label}`);
    process.exit(result.status || 1);
  }
}

function checkPort(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.setTimeout(1500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/** Start portable MongoDB on D:\mongo-hrms if DATABASE_URL is local and port is closed. */
async function ensureLocalMongo() {
  const envPath = path.join(be, '.env');
  if (!fs.existsSync(envPath)) return;
  const envText = fs.readFileSync(envPath, 'utf8');
  const match = envText.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
  const url = match?.[1] || '';
  const isLocal = url.includes('127.0.0.1') || url.includes('localhost');
  if (!isLocal) return;

  if (await checkPort('127.0.0.1', 27017)) {
    console.log('[dev-hrms] Local MongoDB already running on :27017');
    return;
  }

  const mongodCandidates = [
    path.join('D:', 'mongo-hrms', 'mongodb-win32-x86_64-windows-7.0.14', 'bin', 'mongod.exe'),
    path.join('D:', 'mongo-hrms', 'bin', 'mongod.exe'),
  ];
  const mongod = mongodCandidates.find((p) => fs.existsSync(p));
  if (!mongod) {
    console.warn(
      '[dev-hrms] Local MongoDB is not running and no portable mongod was found at D:\\mongo-hrms. Backend may fail.'
    );
    return;
  }

  const dataDir = path.join('D:', 'mongo-hrms', 'data');
  const logDir = path.join('D:', 'mongo-hrms', 'log');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });
  console.log('[dev-hrms] Starting portable MongoDB (replica set rs0) on :27017 …');
  spawn(
    mongod,
    [
      '--dbpath',
      dataDir,
      '--logpath',
      path.join(logDir, 'mongod.log'),
      '--port',
      '27017',
      '--bind_ip',
      '127.0.0.1',
      '--replSet',
      'rs0',
    ],
    { detached: true, stdio: 'ignore', windowsHide: true }
  ).unref();

  for (let i = 0; i < 20; i++) {
    if (await checkPort('127.0.0.1', 27017)) {
      console.log('[dev-hrms] MongoDB is ready');
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.warn('[dev-hrms] MongoDB did not become ready in time');
}

installIfNeeded(be, 'hrms-backend');
installIfNeeded(fe, 'hrms-frontend');
await ensureLocalMongo();

function run(cwd, args, name) {
  const child = spawn(npm, args, {
    cwd,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: name === 'hrms-fe' ? '3002' : process.env.PORT || '5000',
    },
    shell: isWin,
  });
  child.on('exit', (code) => {
    console.error(`[dev-hrms] ${name} exited with code ${code}`);
  });
  return child;
}

console.log('[dev-hrms] Starting Phase 3 backend on :5000 and frontend on :3002 …');
const backend = run(be, ['run', 'dev'], 'hrms-be');
const frontend = run(fe, ['run', 'dev', '--', '-p', '3002'], 'hrms-fe');

function shutdown() {
  backend.kill();
  frontend.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
