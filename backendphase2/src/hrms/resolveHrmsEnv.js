/**
 * Resolve HRMS runtime env from Phase 2 `.env` (single source of truth).
 * Database = same Atlas cluster as Phase 2, database name `hrms` (or HRMS_DATABASE_URL override).
 */

/** Swap `/dbname` in a Mongo URI while keeping query string. */
export function withMongoDatabase(mongoUrl, dbName) {
  if (!mongoUrl || !dbName) return mongoUrl || '';
  try {
    // mongodb+srv://user:pass@host/dbname?params  OR mongodb://host:port/dbname?params
    const cleaned = String(mongoUrl).trim().replace(/^"|"$/g, '');
    const qIndex = cleaned.indexOf('?');
    const base = qIndex >= 0 ? cleaned.slice(0, qIndex) : cleaned;
    const query = qIndex >= 0 ? cleaned.slice(qIndex) : '';
    const replaced = base.replace(/\/[^/]*$/, `/${dbName}`);
    // If URI had no path db segment, append
    if (replaced === base && !/\/[^/]+$/.test(base.replace(/\/$/, ''))) {
      return `${base.replace(/\/$/, '')}/${dbName}${query}`;
    }
    return `${replaced}${query}`;
  } catch {
    return mongoUrl;
  }
}

/**
 * Build env bag passed into the HRMS child process.
 * Prefer explicit HRMS_* overrides; otherwise inherit Phase 2 DATABASE_URL / secrets.
 */
export function resolveHrmsChildEnv(baseEnv = process.env) {
  const phase2Db = (baseEnv.DATABASE_URL || '').replace(/^"|"$/g, '');
  const hrmsDbExplicit = (baseEnv.HRMS_DATABASE_URL || '').replace(/^"|"$/g, '');

  // Always prefer Phase 2 cluster: HRMS_DATABASE_URL or rewrite DATABASE_URL → /hrms
  const databaseUrl =
    hrmsDbExplicit ||
    (phase2Db ? withMongoDatabase(phase2Db, baseEnv.HRMS_DB_NAME || 'hrms') : '') ||
    '';

  if (!databaseUrl) {
    throw new Error(
      '[hrms] No DATABASE_URL / HRMS_DATABASE_URL in Phase 2 .env — cannot start HRMS',
    );
  }

  const jwtSecret =
    baseEnv.HRMS_JWT_SECRET ||
    baseEnv.JWT_ACCESS_SECRET ||
    baseEnv.JWT_SECRET ||
    'hrms-local-dev-secret';

  const bridgeSecret =
    baseEnv.HRMS_BRIDGE_SECRET ||
    baseEnv.HRMS_JWT_SECRET ||
    jwtSecret;

  const port = String(baseEnv.HRMS_PORT || 5000);

  return {
    ...baseEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    HRMS_BRIDGE_SECRET: bridgeSecret,
    HRMS_APP_URL: baseEnv.HRMS_APP_URL || baseEnv.FRONTEND_URL || 'http://localhost:3001',
    // Share common Phase 2 integrations when present
    RESEND_API_KEY: baseEnv.RESEND_API_KEY || baseEnv.HRMS_RESEND_API_KEY || '',
    RESEND_FROM_EMAIL: baseEnv.RESEND_FROM_EMAIL || baseEnv.HRMS_RESEND_FROM_EMAIL || '',
    AWS_ACCESS_KEY_ID: baseEnv.AWS_ACCESS_KEY_ID || '',
    AWS_SECRET_ACCESS_KEY: baseEnv.AWS_SECRET_ACCESS_KEY || '',
    AWS_REGION: baseEnv.AWS_REGION || '',
    NODE_ENV: baseEnv.NODE_ENV || 'development',
  };
}
