/**
 * People/HRMS UI is part of frontphase2 — backend never starts a UI process.
 * Kept so server.js can still call startHrmsFrontendChild() safely.
 */

export function getHrmsFrontendProxyTarget() {
  const configured = String(process.env.HRMS_FE_INTERNAL_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  return `http://127.0.0.1:${Number(process.env.HRMS_FE_PORT || 3002)}`;
}

/**
 * @returns {Promise<null>}
 */
export async function startHrmsFrontendChild() {
  console.log('[hrms-fe] People/HRMS UI is served by frontendphase2 (/hrms-app) — API skips UI');
  return null;
}
