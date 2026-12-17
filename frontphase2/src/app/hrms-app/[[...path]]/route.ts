import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isLoopbackUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '0.0.0.0';
  } catch {
    return /127\.0\.0\.1|localhost/i.test(value);
  }
}

function isDevRuntime(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.HRMS_FE_FORCE_LOCAL === '1';
}

function backendRoot(): string {
  const raw = (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api2.hryantra.com/api/v1'
  ).replace(/\/$/, '');

  // In Docker/testing without a sibling HRMS UI, avoid dead 127.0.0.1 proxies.
  // Local `pnpm dev` MUST keep loopback — rewriting to api2 caused iframe 401 NO_TOKEN.
  if (isLoopbackUrl(raw) && !isDevRuntime()) {
    return 'https://api2.hryantra.com';
  }

  return raw.replace(/\/api\/v1$/i, '').replace(/\/api$/i, '');
}

/**
 * Upstream bases to try (first success wins).
 * Dev / start-with-hrms: prefer sibling HRMS UI on :3002.
 * Production FE containers: prefer API-hosted /hrms-ui (not dead loopback).
 */
function hrmsUiBases(): string[] {
  const bases: string[] = [];
  const explicit = String(process.env.HRMS_FE_ORIGIN || '').trim().replace(/\/$/, '');
  const forceLocal = isDevRuntime();
  const localOrigin = `http://127.0.0.1:${process.env.HRMS_FE_PORT || 3002}`;

  // Local / same-container: HRMS UI is a sibling on :3002.
  if (forceLocal) {
    bases.push(`${(explicit && isLoopbackUrl(explicit) ? explicit : localOrigin)}/hrms-app`);
  }

  if (explicit && !isLoopbackUrl(explicit)) {
    if (explicit.includes('/hrms-ui')) {
      bases.push(`${explicit.replace(/\/hrms-app$/, '')}/hrms-app`);
      bases.push(`${explicit}/hrms-app`);
    } else {
      bases.push(`${explicit}/hrms-app`);
    }
  }

  const root = backendRoot();
  // API-hosted UI (backend also vendors/starts HRMS FE when present).
  if (!isLoopbackUrl(root) || forceLocal) {
    bases.push(`${root}/api/hrms-ui/hrms-app`);
    bases.push(`${root}/api/v1/hrms-ui/hrms-app`);
    bases.push(`${root}/hrms-ui/hrms-app`);
  }

  return [...new Set(bases.filter(Boolean))];
}

function unavailableHtml(tried: string[], detail: string) {
  return `<!doctype html>
<html><head><meta charset="utf-8"/><title>HRMS unavailable</title></head>
<body style="margin:0;font:14px/1.45 system-ui,sans-serif;background:#0b1220;color:#e2e8f0;padding:2rem">
  <h1 style="margin:0 0 .5rem;font-size:1.15rem">HRMS UI unavailable</h1>
  <p style="margin:0 0 .75rem;opacity:.85">Could not load the HRMS frontend from the API.</p>
  <p style="margin:0;opacity:.65;font-size:12px">${detail}</p>
  <p style="margin:1rem 0 .35rem;opacity:.65;font-size:12px">Tried:</p>
  <ul style="margin:0;padding-left:1.2rem;opacity:.65;font-size:12px">${tried
    .map((t) => `<li><code>${t}</code></li>`)
    .join('')}</ul>
  <p style="margin:1rem 0 0;opacity:.65;font-size:12px">Restart <strong>backendphase2</strong> on the latest branch so <code>/api/hrms-ui</code> and the HRMS UI child are live. Unset <code>HRMS_FE_ORIGIN=http://127.0.0.1:3002</code> on the frontend.</p>
</body></html>`;
}

async function proxy(req: NextRequest, pathParts: string[]) {
  const suffix = pathParts.length ? `/${pathParts.map(encodeURIComponent).join('/')}` : '';
  const search = req.nextUrl.search || '';
  const bases = hrmsUiBases();
  const tried: string[] = [];
  let lastDetail = 'No upstream configured';

  const method = req.method.toUpperCase();
  const hasBody = !['GET', 'HEAD'].includes(method);
  const body = hasBody ? await req.arrayBuffer() : undefined;

  for (const base of bases) {
    const target = `${base}${suffix}${search}`;
    tried.push(target);
    try {
      const headers = new Headers(req.headers);
      headers.delete('host');
      headers.delete('connection');
      headers.delete('content-length');

      const upstream = await fetch(target, {
        method,
        headers,
        body: body && body.byteLength > 0 ? body : undefined,
        redirect: 'manual',
      });

      // API JSON errors are not the HRMS UI — try the next candidate
      // (api2 without Phase 2 cookie used to surface as iframe "NO_TOKEN").
      const contentType = String(upstream.headers.get('content-type') || '');
      if (
        contentType.includes('application/json') &&
        (upstream.status === 401 ||
          upstream.status === 403 ||
          upstream.status === 404 ||
          upstream.status === 502 ||
          upstream.status === 503)
      ) {
        lastDetail = `Upstream ${upstream.status} JSON at ${target}`;
        continue;
      }

      const out = new Headers(upstream.headers);
      out.delete('content-encoding');
      out.delete('transfer-encoding');
      out.delete('content-length');
      out.delete('x-frame-options');
      out.delete('content-security-policy');

      return new NextResponse(upstream.body, {
        status: upstream.status,
        headers: out,
      });
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : String(err);
    }
  }

  return new NextResponse(unavailableHtml(tried, lastDetail), {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

type Ctx = { params: Promise<{ path?: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function PUT(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function HEAD(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
export async function OPTIONS(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  return proxy(req, path);
}
