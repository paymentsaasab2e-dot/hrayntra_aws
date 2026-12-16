/**
 * Proxies /api/hrms/* → Phase 3 HRMS backend /api/*
 * Mount with: app.use('/api/hrms', hrmsProxyMiddleware)
 */
import http from 'http';
import { getHrmsProxyTarget } from './startHrmsChild.js';

export function hrmsProxyMiddleware(req, res) {
  const targetBase = getHrmsProxyTarget();
  // When mounted at /api/hrms, Express strips the mount path from req.url
  const remainder = req.url || '/';
  const targetPath = `/api${remainder.startsWith('/') ? remainder : `/${remainder}`}`;
  const targetUrl = new URL(targetPath, targetBase);

  // Forward tenant context so HRMS can scope data like CRM/Recruitment.
  const headers = {
    ...req.headers,
    host: targetUrl.host,
  };
  if (req.user?.tenantDbName && !headers['x-tenant-db-name']) {
    headers['x-tenant-db-name'] = req.user.tenantDbName;
  }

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
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', (err) => {
    console.error('[hrms-proxy]', err.message);
    if (!res.headersSent) {
      res.status(502).json({
        error: 'HRMS backend unreachable',
        detail: err.message,
        hint: 'Phase 2 auto-starts HRMS using DATABASE_URL. Ensure Mongo is reachable and HRMS child is running.',
      });
    }
  });

  req.pipe(proxyReq);
}
