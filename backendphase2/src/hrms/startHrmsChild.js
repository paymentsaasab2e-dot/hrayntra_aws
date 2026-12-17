/**
 * People/HRMS API bootstrap for Phase 2 backend.
 * Always mounts in-process under /api/hrms — no :5002 child, no env flags.
 */
/** @type {Promise<null> | null} */
let startInFlight = null;

/**
 * @returns {Promise<null>}
 */
export async function startHrmsChild() {
  if (startInFlight) return startInFlight;
  startInFlight = (async () => {
    try {
      const { ensureHrmsInline } = await import('./hrmsInline.js');
      await ensureHrmsInline();
      console.log('[hrms] People/HRMS API mounted in-process under /api/hrms');
    } catch (err) {
      console.error('[hrms] failed to mount People/HRMS API:', err?.message || err);
    }
    return null;
  })().finally(() => {
    startInFlight = null;
  });
  return startInFlight;
}

/**
 * Ensure in-process People/HRMS API is ready (used by proxy fallbacks).
 * @returns {Promise<boolean>}
 */
export async function ensureHrmsRunning() {
  try {
    const { ensureHrmsInline } = await import('./hrmsInline.js');
    await ensureHrmsInline();
    return true;
  } catch (err) {
    console.warn('[hrms] ensureHrmsRunning failed:', err?.message || err);
    return false;
  }
}

export function getHrmsProxyTarget() {
  // Unused when in-process; kept for any legacy import sites.
  const configured = String(
    process.env.HRMS_INTERNAL_URL || process.env.HRMS_PROXY_TARGET || '',
  )
    .trim()
    .replace(/\/$/, '');
  if (configured) return configured;
  return 'http://127.0.0.1:5002';
}
