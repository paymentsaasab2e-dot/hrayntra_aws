import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function backendRoot(): string {
  return (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api2.hryantra.com/api/v1'
  )
    .replace(/\/$/, '')
    .replace(/\/api\/v1$/i, '');
}

function hrmsUiBase(): string {
  const explicit = String(process.env.HRMS_FE_ORIGIN || '').trim().replace(/\/$/, '');
  if (explicit) {
    // Local/dev absolute Next origin (with basePath /hrms-app).
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(explicit)) {
      return `${explicit}/hrms-app`;
    }
    // Already a full /hrms-ui base from API, or custom host.
    if (explicit.includes('/hrms-ui')) return `${explicit.replace(/\/$/, '')}/hrms-app`;
    return `${explicit}/hrms-app`;
  }
  // Production default: Phase 2 API hosts the HRMS UI child + /hrms-ui proxy.
  return `${backendRoot()}/hrms-ui/hrms-app`;
}

async function proxy(req: NextRequest, pathParts: string[]) {
  const suffix = pathParts.length ? `/${pathParts.map(encodeURIComponent).join('/')}` : '';
  const target = `${hrmsUiBase()}${suffix}${req.nextUrl.search}`;

  try {
    const headers = new Headers(req.headers);
    headers.delete('host');
    headers.delete('connection');
    headers.delete('content-length');

    const method = req.method.toUpperCase();
    const hasBody = !['GET', 'HEAD'].includes(method);
    const body = hasBody ? await req.arrayBuffer() : undefined;

    const upstream = await fetch(target, {
      method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: 'manual',
    });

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
    const detail = err instanceof Error ? err.message : String(err);
    const html = `<!doctype html>
<html><head><meta charset="utf-8"/><title>HRMS unavailable</title></head>
<body style="margin:0;font:14px/1.45 system-ui,sans-serif;background:#0b1220;color:#e2e8f0;padding:2rem">
  <h1 style="margin:0 0 .5rem;font-size:1.15rem">HRMS UI unavailable</h1>
  <p style="margin:0 0 .75rem;opacity:.85">Could not reach <code>${target}</code></p>
  <p style="margin:0;opacity:.65;font-size:12px">${detail}</p>
  <p style="margin:1rem 0 0;opacity:.65;font-size:12px">API must serve /hrms-ui (HRMS frontend child). Restart backendphase2 after pulling latest.</p>
</body></html>`;
    return new NextResponse(html, {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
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
