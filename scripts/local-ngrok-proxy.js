/**
 * Local reverse proxy so ONE fixed ngrok domain serves Phase 2 (Zoom OAuth, Razorpay P2)
 * and Phase 1 Razorpay without changing the public URL.
 *
 *   /api/v1/*                 → Phase 2  (localhost:5001)  — Zoom, Facebook, Razorpay P2, etc.
 *   /api/payments/razorpay/*  → Phase 1  (localhost:5000)
 *   everything else           → Phase 2  (localhost:5001)
 *
 * Start:  pwsh scripts/start-local-ngrok.ps1
 */
const http = require('http');

const PROXY_PORT = Number(process.env.RAZORPAY_LOCAL_PROXY_PORT || process.env.LOCAL_NGROK_PROXY_PORT || 5055);
const PHASE1 = String(process.env.PHASE1_BACKEND_ORIGIN || 'http://127.0.0.1:5000').replace(/\/$/, '');
const PHASE2 = String(process.env.PHASE2_BACKEND_ORIGIN || 'http://127.0.0.1:5001').replace(/\/$/, '');

function pickUpstream(pathname) {
  if (pathname.startsWith('/api/payments/razorpay')) return PHASE1;
  if (pathname.startsWith('/api/v1/')) return PHASE2;
  return PHASE2;
}

const server = http.createServer(async (req, res) => {
  const pathname = String(req.url || '').split('?')[0];
  const upstreamBase = pickUpstream(pathname);

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const target = `${upstreamBase}${req.url}`;

  try {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];

    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(String(req.method || '').toUpperCase()) ? undefined : body,
      redirect: 'manual',
    });

    const responseHeaders = {};
    upstream.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'transfer-encoding') return;
      responseHeaders[key] = value;
    });

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, responseHeaders);
    res.end(buf);
    console.log(`[proxy] ${req.method} ${pathname} → ${upstreamBase} (${upstream.status})`);
  } catch (err) {
    console.error(`[proxy] ${req.method} ${pathname} failed:`, err?.message || err);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: err?.message || 'Upstream failed' }));
  }
});

server.listen(PROXY_PORT, '127.0.0.1', () => {
  console.log(`[local-ngrok-proxy] listening on http://127.0.0.1:${PROXY_PORT}`);
  console.log(`  Phase 2 → ${PHASE2}  (/api/v1/* including Zoom OAuth callback)`);
  console.log(`  Phase 1 → ${PHASE1}  (/api/payments/razorpay/*)`);
});
