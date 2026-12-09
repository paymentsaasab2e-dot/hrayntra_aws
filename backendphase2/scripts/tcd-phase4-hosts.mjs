for (const k of [
  'HEADQUARTERS_DATABASE_URL',
  'DATABASE_URL',
  'CANDIDATE_COMMON_DATABASE_URL',
  'JOB_PORTAL_DATABASE_URL',
]) {
  const raw = process.env[k] || '';
  try {
    const u = new URL(raw);
    console.log(k, u.hostname, u.pathname);
  } catch {
    console.log(k, 'missing');
  }
}
