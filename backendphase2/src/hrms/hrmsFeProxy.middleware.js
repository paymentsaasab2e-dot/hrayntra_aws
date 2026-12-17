/**
 * /hrms-ui on the API is deprecated.
 * People/HRMS UI is served by frontendphase2 at same-origin /hrms-app.
 */
export function hrmsFeProxyMiddleware(req, res) {
  res.removeHeader?.('X-Frame-Options');
  if (res.headersSent) return;
  res.status(503).type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"/><title>HRMS UI on frontend</title></head>
<body style="font:14px system-ui;padding:2rem;background:#0b1220;color:#e2e8f0">
  <h1 style="font-size:1.1rem">People/HRMS UI is on frontendphase2</h1>
  <p style="opacity:.8">Open the employer app <code>/hrms</code> (proxies to <code>/hrms-app</code>). This API only serves <code>/api/hrms</code>.</p>
</body></html>`);
}
