/**
 * Proxies /api/hrms/* and /api/v1/hrms-proxy/* → vendored HRMS backend /api/*
 * Mount with: app.use('/api/hrms', hrmsProxyMiddleware)
 *
 * Upstream is the HRMS child in the same process tree (Docker: same container).
 * Override with HRMS_INTERNAL_URL / HRMS_PROXY_TARGET when HRMS runs elsewhere.
 */
import http from 'http';
import { getHrmsProxyTarget } from './startHrmsChild.js';

const MAX_CONNECT_ATTEMPTS = 4;
const RETRY_DELAY_MS = 350;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableConnectError(err) {
  const code = err?.code || '';
  const message = String(err?.message || '');
  return (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    /ECONNREFUSED|ECONNRESET|ETIMEDOUT/i.test(message)
  );
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function proxyOnce(req, targetBase, bodyBuf) {
  const remainder = req.url || '/';
  const targetPath = `/api${remainder.startsWith('/') ? remainder : `/${remainder}`}`;
  const targetUrl = new URL(targetPath, targetBase);

  const headers = {
    ...req.headers,
    host: targetUrl.host,
  };
  if (req.user?.tenantDbName && !headers['x-tenant-db-name']) {
    headers['x-tenant-db-name'] = req.user.tenantDbName;
  }
  headers['content-length'] = String(bodyBuf.length);
  delete headers['transfer-encoding'];

  return new Promise((resolve, reject) => {
    const proxyReq = http.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || 80,
        path: targetUrl.pathname + targetUrl.search,
        method: req.method,
        headers,
      },
      (proxyRes) => resolve(proxyRes),
    );
    proxyReq.on('error', reject);
    if (bodyBuf.length) proxyReq.write(bodyBuf);
    proxyReq.end();
  });
}

export async function hrmsProxyMiddleware(req, res) {
  const targetBase = getHrmsProxyTarget();

  let bodyBuf;
  try {
    bodyBuf = await readRequestBody(req);
  } catch (err) {
    console.error('[hrms-proxy] failed to read request body', err?.message || err);
    if (!res.headersSent) {
      res.status(502).json({
        error: 'HRMS proxy failed to read request body',
        detail: err?.message || String(err),
      });
    }
    return;
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_CONNECT_ATTEMPTS; attempt += 1) {
    try {
      const proxyRes = await proxyOnce(req, targetBase, bodyBuf);
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
      return;
    } catch (err) {
      lastErr = err;
      if (!isRetryableConnectError(err) || attempt >= MAX_CONNECT_ATTEMPTS) break;
      console.warn(
        `[hrms-proxy] ${err.message} → ${targetBase} (attempt ${attempt}/${MAX_CONNECT_ATTEMPTS}, retrying)`,
      );
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }

  console.error('[hrms-proxy]', lastErr?.message || lastErr, `→ ${targetBase}`);
  if (!res.headersSent) {
    res.status(502).json({
      error: 'HRMS backend unreachable',
      detail: lastErr?.message || String(lastErr),
      target: targetBase,
      hint:
        'HRMS runs as a child of Phase 2 on HRMS_PORT (default 5002) inside the same host/container. ' +
        'Set HRMS_INTERNAL_URL if HRMS is external. Ensure the HRMS child started (check logs for [hrms]).',
    });
  }
}
