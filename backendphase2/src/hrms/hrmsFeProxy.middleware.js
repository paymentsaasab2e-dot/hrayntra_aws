/**
 * Proxies /hrms-ui/* → Phase 3 HRMS Next (basePath /hrms-app).
 * Phase 2 frontend rewrites browser /hrms-app → {API}/hrms-ui/hrms-app.
 */
import http from 'http';
import { getHrmsFrontendProxyTarget } from './startHrmsFrontendChild.js';

export function hrmsFeProxyMiddleware(req, res) {
  const targetBase = getHrmsFrontendProxyTarget();
  const remainder = req.url || '/';
  const targetPath = remainder.startsWith('/') ? remainder : `/${remainder}`;
  const targetUrl = new URL(targetPath, targetBase.endsWith('/') ? targetBase : `${targetBase}/`);

  const headers = { ...req.headers, host: targetUrl.host };
  delete headers['accept-encoding'];

  const proxyReq = http.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || 80,
      path: targetUrl.pathname + targetUrl.search,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const outHeaders = { ...proxyRes.headers };
      // Allow embedding inside Phase 2 iframe on employers.* hosts.
      delete outHeaders['x-frame-options'];
      delete outHeaders['content-security-policy'];
      res.writeHead(proxyRes.statusCode || 502, outHeaders);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    console.error('[hrms-ui-proxy]', err.message);
    if (!res.headersSent) {
      res.status(503).type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"/><title>HRMS UI unavailable</title></head>
<body style="font:14px system-ui;padding:2rem;background:#0b1220;color:#e2e8f0">
  <h1 style="font-size:1.1rem">HRMS UI is starting</h1>
  <p style="opacity:.8">Phase 2 could not reach the HRMS frontend at <code>${targetBase}</code>.</p>
  <p style="opacity:.65;font-size:12px">${String(err.message || err)}</p>
  <p style="opacity:.65;font-size:12px">Start Phase 2 frontend with <code>pnpm dev</code> so HRMS UI is on :3002 (<code>frontphase2/hrms-frontend</code>), then retry.</p>
</body></html>`);
    }
  });

  req.pipe(proxyReq);
}
