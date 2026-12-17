import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * People/HRMS UI is served in-process by `frontphase2/server.mjs` under /hrms-app.
 * This App Router catch-all is only a safety net if someone runs `next start` without
 * the merged server (CRM-only). Prefer `npm start` / `pnpm dev` (merged).
 */
function unavailable() {
  return new NextResponse(
    `<!doctype html><html><body style="font:14px system-ui;padding:2rem">
      <h1>People/HRMS UI</h1>
      <p>Start Phase 2 with the merged server: <code>pnpm dev</code> or <code>npm start</code> (server.mjs on :3001 — no :3002).</p>
    </body></html>`,
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );
}

export async function GET() {
  return unavailable();
}
export async function POST() {
  return unavailable();
}
export async function PUT() {
  return unavailable();
}
export async function PATCH() {
  return unavailable();
}
export async function DELETE() {
  return unavailable();
}
export async function HEAD() {
  return unavailable();
}
export async function OPTIONS() {
  return unavailable();
}
