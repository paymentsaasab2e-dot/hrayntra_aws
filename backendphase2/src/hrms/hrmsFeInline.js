/**
 * People/HRMS UI is owned by frontphase2 — API never hosts the Next UI.
 * Kept as stubs so old /hrms-ui mounts do not crash.
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { parse as parseUrl } from 'url';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const phase2Root = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(phase2Root, '..');

/** @type {((req: any, res: any, parsed?: any) => void) | null} */
let requestHandler = null;
/** @type {Promise<typeof requestHandler> | null} */
let preparePromise = null;

export function isHrmsFeInlineEnabled() {
  // Hardcoded off: UI lives in frontendphase2 (/hrms-app), not on the API.
  return false;
}

function resolveHrmsFeRoot() {
  const frontphase2 = path.join(repoRoot, 'frontphase2');
  const candidates = [
    process.env.HRMS_FRONTEND_PATH,
    path.join(phase2Root, 'hrms-frontend'),
    path.join(frontphase2, 'hrms-frontend'),
    path.join(repoRoot, 'frontphase3', 'hrms-frontend'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(path.join(resolved, 'package.json'))) return resolved;
  }
  return path.join(frontphase2, 'hrms-frontend');
}

/**
 * Prepare Next for HRMS (basePath /hrms-app). Call once before listen.
 */
export async function prepareHrmsFrontendInline() {
  // UI is owned by frontendphase2 — never prepare Next on the API.
  if (!isHrmsFeInlineEnabled()) return null;
  if (requestHandler) return requestHandler;
  if (preparePromise) return preparePromise;

  preparePromise = (async () => {
    const hrmsFe = resolveHrmsFeRoot();
    if (!fs.existsSync(path.join(hrmsFe, 'package.json'))) {
      console.warn('[hrms-fe-inline] HRMS frontend missing — /hrms-ui disabled');
      return null;
    }

    process.env.HRMS_BASE_PATH = '/hrms-app';
    // Same-origin API via Phase 2 proxy paths when the UI runs embedded.
    if (!process.env.NEXT_PUBLIC_API_BASE_URL) {
      process.env.NEXT_PUBLIC_API_BASE_URL = '';
    }
    // This Windows host only has WASM SWC — avoid Turbopack (needs native bindings).
    // Do not set TURBOPACK=0 alongside --webpack (Next treats that as conflicting flags).
    delete process.env.TURBOPACK;
    delete process.env.__NEXT_TURBOPACK;

    const requireFromHrms = createRequire(path.join(hrmsFe, 'package.json'));
    const next = requireFromHrms('next');
    const buildIdPath = path.join(hrmsFe, '.next', 'BUILD_ID');
    const hasBuild = fs.existsSync(buildIdPath);
    // Prefer prebuilt UI (stable). Dev mode needs webpack and is fragile on this host.
    const forceDev = String(process.env.HRMS_FE_INLINE_DEV || '').trim() === '1';
    const dev =
      forceDev ||
      (process.env.NODE_ENV !== 'production' &&
        process.env.HRMS_FE_PROD !== '1' &&
        !hasBuild);

    if (!dev && !hasBuild) {
      throw new Error(
        `[hrms-fe-inline] Missing ${buildIdPath}. Build HRMS UI once: ` +
          `cd frontphase2/hrms-frontend && set HRMS_BASE_PATH=/hrms-app&& npm run build`,
      );
    }

    const nxt = next({
      dev,
      dir: hrmsFe,
      conf: {
        basePath: '/hrms-app',
        assetPrefix: '/hrms-app',
      },
    });
    await nxt.prepare();
    requestHandler = nxt.getRequestHandler();
    console.log(
      `[hrms-fe-inline] HRMS UI ready in-process under /hrms-ui/hrms-app (${dev ? 'dev' : 'prod'}, no :3002)`,
    );
    return requestHandler;
  })().catch((err) => {
    preparePromise = null;
    console.error('[hrms-fe-inline] prepare failed:', err?.message || err);
    throw err;
  });

  return preparePromise;
}

/**
 * Mounted at /hrms-ui — req.url is already stripped (e.g. /hrms-app/employees).
 */
export async function hrmsFeInlineMiddleware(req, res) {
  try {
    const handle = requestHandler || (await prepareHrmsFrontendInline());
    if (!handle) {
      if (!res.headersSent) {
        res.status(503).type('html').send(
          '<!doctype html><html><body style="font:14px system-ui;padding:2rem"><h1>HRMS UI unavailable</h1><p>Inline frontend failed to start.</p></body></html>',
        );
      }
      return;
    }
    const parsed = parseUrl(req.url || '/', true);
    return handle(req, res, parsed);
  } catch (err) {
    console.error('[hrms-fe-inline]', err?.message || err);
    if (!res.headersSent) {
      res.status(503).json({
        error: 'HRMS UI inline failed',
        detail: err?.message || String(err),
      });
    }
  }
}
