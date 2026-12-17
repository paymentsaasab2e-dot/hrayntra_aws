/**
 * Serves /hrms-ui/* → HRMS Next (basePath /hrms-app).
 * Default: in-process (no :3002). Set HRMS_INLINE_FE=0 to proxy a FE child.
 * Phase 2 frontend uses same-origin /hrms-app → API /hrms-ui/hrms-app.
 */
import http from 'http';
import { getHrmsFrontendProxyTarget } from './startHrmsFrontendChild.js';
import { hrmsFeInlineMiddleware, isHrmsFeInlineEnabled } from './hrmsFeInline.js';

export function hrmsFeProxyMiddleware(req, res) {
  if (isHrmsFeInlineEnabled()) {
    // Allow embedding inside Phase 2 iframe on employers.* hosts.
    res.removeHeader?.('X-Frame-Options');
    return hrmsFeInlineMiddleware(req, res);
  }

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
  <p style="opacity:.65;font-size:12px">Inline mode is default (HRMS_INLINE_FE=1). For child mode set HRMS_INLINE_FE=0 and ensure the FE child is up.</p>
</body></html>`);
    }
  });

  req.pipe(proxyReq);
}
