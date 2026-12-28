/**
 * Merged Phase 2 frontend server — ONE port (:3001).
 *   - Employer CRM Next (this package)
 *   - People/HRMS UI Next (./hrms-frontend) under /hrms-app
 *
 * No :3002. No separate HRMS FE product process.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parse as parseUrl } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontphase2 = __dirname;
const hrmsUi = path.join(frontphase2, 'hrms-frontend');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOSTNAME || '0.0.0.0';
const dev = process.env.NODE_ENV !== 'production';

function loadNext(pkgRoot) {
  const requireFrom = createRequire(path.join(pkgRoot, 'package.json'));
  return requireFrom('next');
}

async function main() {
  if (!fs.existsSync(path.join(hrmsUi, 'package.json'))) {
    throw new Error(`[server] Missing People/HRMS UI module at ${hrmsUi}`);
  }

  // hrms-frontend next.config reads this for basePath/assetPrefix.
  process.env.HRMS_BASE_PATH = '/hrms-app';
  if (!process.env.NEXT_PUBLIC_API_BASE_URL) {
    process.env.NEXT_PUBLIC_API_BASE_URL = '/api/hrms';
  }

  const nextCrm = loadNext(frontphase2);
  const nextHrms = loadNext(hrmsUi);

  // Force webpack — Next 16 defaults to Turbopack, which fails on WASM-only Windows SWC.
  delete process.env.TURBOPACK;
  delete process.env.__NEXT_TURBOPACK;

  const hrmsBuildId = path.join(hrmsUi, '.next', 'BUILD_ID');
  if (!fs.existsSync(hrmsBuildId)) {
    throw new Error(
      `[server] People/HRMS UI build missing (${hrmsBuildId}). Run: npm run build (frontphase2)`,
    );
  }

  // CRM can run in Next dev; People UI uses its production build in-process
  // (Next 16 custom-server + HRMS basePath in "dev" looks for .next/dev/* and 500s).
  const crmApp = nextCrm({
    dev,
    dir: frontphase2,
    hostname: HOST === '0.0.0.0' ? 'localhost' : HOST,
    port: PORT,
    webpack: true,
  });

  const createHrmsApp = () =>
    nextHrms({
      dev: false,
      dir: hrmsUi,
      conf: {
        basePath: '/hrms-app',
        assetPrefix: '/hrms-app',
      },
      hostname: HOST === '0.0.0.0' ? 'localhost' : HOST,
      port: PORT,
      webpack: true,
    });

  const readHrmsBuildId = () => {
    try {
      return fs.readFileSync(hrmsBuildId, 'utf8').trim();
    } catch {
      return '';
    }
  };

  let hrmsApp = createHrmsApp();
  let loadedHrmsBuildId = readHrmsBuildId();
  let hrmsReloadPromise = null;

  console.log(
    `[server] Preparing merged FE on :${PORT} — CRM ${dev ? 'dev' : 'prod'} + People/HRMS prod (no :3002) …`,
  );
  await Promise.all([crmApp.prepare(), hrmsApp.prepare()]);

  const crmHandle = crmApp.getRequestHandler();
  let hrmsHandle = hrmsApp.getRequestHandler();

  // Auto-reload HRMS Next.js instance when `.next/BUILD_ID` changes on disk (no manual restart needed).
  const ensureFreshHrms = async () => {
    const diskBuildId = readHrmsBuildId();
    if (!diskBuildId || diskBuildId === loadedHrmsBuildId) return;
    if (hrmsReloadPromise) {
      await hrmsReloadPromise;
      return;
    }
    hrmsReloadPromise = (async () => {
      try {
        console.log(`[server] Detected new HRMS build (${loadedHrmsBuildId} -> ${diskBuildId}); reloading in-process…`);
        const nextInstance = createHrmsApp();
        await nextInstance.prepare();
        hrmsApp = nextInstance;
        hrmsHandle = nextInstance.getRequestHandler();
        loadedHrmsBuildId = diskBuildId;
        console.log(`[server] HRMS reloaded on BUILD_ID ${diskBuildId}`);
      } catch (err) {
        console.error('[server] HRMS auto-reload failed:', err?.message || err);
      } finally {
        hrmsReloadPromise = null;
      }
    })();
    await hrmsReloadPromise;
  };

  const server = http.createServer(async (req, res) => {
    const parsed = parseUrl(req.url || '/', true);
    const pathname = parsed.pathname || '/';

    // People/HRMS UI — same process, no :3002
    if (pathname === '/hrms-app' || pathname.startsWith('/hrms-app/')) {
      await ensureFreshHrms();
      return hrmsHandle(req, res, parsed);
    }

    return crmHandle(req, res, parsed);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[server] Phase 2 FE ready http://localhost:${PORT}`);
    console.log(`[server] CRM: /   · People/HRMS: /hrms → /hrms-app   · (no :3002)`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] failed:', err?.message || err);
  process.exit(1);
});
