import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  resolveOpenAiChatModel,
  ALLOWED_OPENAI_CHAT_MODEL,
} from './openaiModel.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');
const envFilePath = path.join(projectRoot, '.env');

dotenv.config({ path: envFilePath });

function firstNonEmptyEnvValue(key) {
  const live = String(process.env[key] || '').trim();
  if (live && live !== 'undefined') return live;
  try {
    const file = fs.readFileSync(envFilePath, 'utf8');
    const matches = [...file.matchAll(new RegExp(`^${key}\\s*=\\s*(.*)$`, 'gm'))];
    for (const match of matches) {
      let value = String(match[1] || '').trim();
      if (!value || value.startsWith('#')) continue;
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1).trim();
      }
      if (value && value !== 'undefined') return value;
    }
  } catch {
    // .env may be absent when vars are injected by the host.
  }
  return '';
}

function isLoopbackHost(value) {
  return /localhost|127\.0\.0\.1/i.test(String(value || ''));
}

const OPENAI_CHAT_MODEL = resolveOpenAiChatModel();

/** Ensure invite / email links always include http:// or https:// (Gmail ignores bare host:port hrefs). */
export function normalizePublicUrl(value, fallback = '') {
  let base = String(value ?? fallback ?? '').trim();
  if (!base) return String(fallback || '').trim();
  // Strip accidental inline comments from .env (e.g. "localhost:3001 # note")
  const hashIdx = base.indexOf('#');
  if (hashIdx > 0 && !/^https?:\/\//i.test(base.slice(0, hashIdx))) {
    base = base.slice(0, hashIdx).trim();
  }
  base = base.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    base = `http://${base.replace(/^\/+/, '')}`;
  }
  return base;
}

export function isLoopbackPublicUrl(url) {
  try {
    const host = new URL(normalizePublicUrl(url)).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return true;
  }
}

/**
 * Personal Outlook.com / Hotmail accounts cannot sign in against a single-tenant GUID.
 * Azure "Any Entra ID tenant + personal Microsoft accounts" requires the `common` endpoint.
 */
export function resolveMicrosoftOAuthTenant(raw = process.env.MICROSOFT_TENANT_ID || process.env.MS_TENANT_ID) {
  const value = String(raw || 'common').trim().toLowerCase();
  if (!value || value === 'organizations') return 'common';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) {
    return 'common';
  }
  if (value === 'consumers' || value === 'common') return value;
  return 'common';
}

/**
 * Live Microsoft OAuth settings. Personal Outlook.com accounts need tenant `common`
 * and an Azure app that allows personal Microsoft accounts.
 */
export function getMicrosoftOAuthConfig() {
  const clientId = firstNonEmptyEnvValue('MICROSOFT_CLIENT_ID') || firstNonEmptyEnvValue('MS_CLIENT_ID');
  const clientSecret =
    firstNonEmptyEnvValue('MICROSOFT_CLIENT_SECRET') || firstNonEmptyEnvValue('MS_CLIENT_SECRET');
  const tenant = resolveMicrosoftOAuthTenant(
    firstNonEmptyEnvValue('MICROSOFT_TENANT_ID') || firstNonEmptyEnvValue('MS_TENANT_ID') || 'common'
  );
  let redirectUri = firstNonEmptyEnvValue('MICROSOFT_REDIRECT_URI');
  const production = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  if (!redirectUri || (production && isLoopbackHost(redirectUri))) {
    redirectUri = `${publicBackendUrl}/api/v1/oauth/microsoft/callback`;
  }
  if (!clientId) {
    throw new Error(
      'Outlook is not configured on this server. Set MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID=common, and MICROSOFT_REDIRECT_URI on the Phase 2 API.'
    );
  }
  if (!clientSecret) {
    throw new Error(
      'Outlook is not configured on this server. Set MICROSOFT_CLIENT_SECRET on the Phase 2 API.'
    );
  }
  return { clientId, clientSecret, tenant, redirectUri };
}

/**
 * Google OAuth callback URL.
 * Production never uses localhost — even if GOOGLE_REDIRECT_URI was copied from local .env.
 */
export function resolveGoogleRedirectUri() {
  const production = isProductionNodeEnv();
  const configured = firstNonEmptyEnvValue('GOOGLE_REDIRECT_URI');
  if (configured && !(production && isLoopbackHost(configured))) {
    return normalizePublicUrl(configured);
  }
  return `${publicBackendUrl}/api/v1/oauth/google/callback`;
}

const PRODUCTION_EMPLOYERS_HOST = /(?:^https?:\/\/)?(?:www\.)?(?:employers?\.hryantra\.com|phase2\.hryantra\.com|frontendphase2\.vercel\.app)/i;

function isProductionNodeEnv() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

/**
 * Base URL for the employers SPA (emails, invite links, client-review).
 * Development uses FRONTEND_URL (localhost:3001) even if a production host is
 * also set in the environment. Production never emits localhost links.
 */
export function resolvePublicFrontendUrl() {
  const production = isProductionNodeEnv();
  const keys = production
    ? [
        'EMPLOYERS_APP_URL',
        'PHASE2_FRONTEND_URL',
        'FRONTEND_URL',
        'CLIENT_URL',
        'NEXT_PUBLIC_APP_URL',
        'APP_PUBLIC_URL',
        'PUBLIC_APP_URL',
      ]
    : [
        'FRONTEND_URL',
        'CLIENT_URL',
        'PHASE2_FRONTEND_URL',
        'NEXT_PUBLIC_APP_URL',
        'APP_PUBLIC_URL',
        'PUBLIC_APP_URL',
        'EMPLOYERS_APP_URL',
      ];

  for (const key of keys) {
    const v = firstNonEmptyEnvValue(key);
    if (!v) continue;
    const url = normalizePublicUrl(v);
    if (!url) continue;
    if (production && isLoopbackHost(url)) continue;
    if (!production && PRODUCTION_EMPLOYERS_HOST.test(url)) continue;
    return url;
  }

  return production ? 'https://employers.hryantra.com' : 'http://localhost:3001';
}

/**
 * Absolute frontend base for email redirects (approve/reject landing page).
 * Never returns localhost when NODE_ENV=production.
 */
export function resolveSessionTransferRedirectBase() {
  const production = isProductionNodeEnv();
  const candidates = [
    process.env.SESSION_TRANSFER_EMAIL_PUBLIC_URL,
    process.env.EMPLOYERS_APP_URL,
    process.env.PHASE2_FRONTEND_URL,
    process.env.FRONTEND_URL,
    process.env.CLIENT_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_PUBLIC_URL,
    process.env.PUBLIC_APP_URL,
  ];
  for (const raw of candidates) {
    const url = normalizePublicUrl(raw || '');
    if (!url) continue;
    if (isLoopbackHost(url)) continue;
    return url;
  }
  return production ? 'https://employers.hryantra.com' : 'http://localhost:3001';
}

/** Rewrite leftover production client-review hosts when this API is running in development. */
export function rewriteClientReviewEmailHtml(html, frontendBase) {
  const source = String(html || '');
  if (!source || isProductionNodeEnv()) return source;
  const base = String(frontendBase || publicFrontendUrl || 'http://localhost:3001').replace(/\/+$/, '');
  return source.replace(
    /https?:\/\/(?:www\.)?(?:employers\.hryantra\.com|phase2\.hryantra\.com|frontendphase2\.vercel\.app|app\.hryantra\.com)(\/client-review\/)/gi,
    `${base}$1`,
  );
}

const publicFrontendUrl = resolvePublicFrontendUrl();
const rawPublicBackendUrl = process.env.BACKEND_PUBLIC_URL || process.env.PUBLIC_BACKEND_URL;
const publicBackendUrl = normalizePublicUrl(
  process.env.NODE_ENV === 'production' && isLoopbackHost(rawPublicBackendUrl)
    ? ''
    : rawPublicBackendUrl,
  process.env.NODE_ENV === 'production'
    ? 'https://api2.hryantra.com'
    : `http://localhost:${parseInt(process.env.PORT || '5001', 10)}`,
);

/**
 * OAuth callbacks must hit THIS API host, not a copied production URL.
 * Test (`test-api2`) must not send LinkedIn to `api2.hryantra.com`.
 */
export function resolveOauthCallbackOnThisApi(configured, callbackPath) {
  const path = String(callbackPath || '').startsWith('/')
    ? String(callbackPath)
    : `/${String(callbackPath || '')}`;
  const backend = String(publicBackendUrl || '').replace(/\/$/, '');
  const derived = backend ? `${backend}${path}` : '';
  const configuredUrl = normalizePublicUrl(String(configured || '').trim());
  if (!configuredUrl) return derived;
  if (!backend) return configuredUrl;
  try {
    const configuredHost = new URL(configuredUrl).host.toLowerCase();
    const backendHost = new URL(backend).host.toLowerCase();
    if (configuredHost !== backendHost) return derived;
  } catch {
    return derived || configuredUrl;
  }
  return configuredUrl;
}

/** Prefer .env PORT=5001 when shell PORT was wrongly set for a legacy People process. */
function resolvePhase2Port() {
  const legacyPeoplePorts = new Set(['5002', '3002']);
  let port = String(process.env.PORT || '').trim();
  if (!port || legacyPeoplePorts.has(port)) {
    try {
      const file = fs.readFileSync(envFilePath, 'utf8');
      const match = file.match(/^PORT\s*=\s*["']?(\d+)/m);
      if (match?.[1] && !legacyPeoplePorts.has(match[1])) port = match[1];
    } catch {
      /* .env may be absent when the host injects vars */
    }
  }
  if (!port || legacyPeoplePorts.has(port)) port = '5001';
  process.env.PORT = port;
  return parseInt(port, 10);
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: resolvePhase2Port(),
  DATABASE_URL: process.env.DATABASE_URL,
  HEADQUARTERS_DATABASE_URL: process.env.HEADQUARTERS_DATABASE_URL,
  /** Global Candidate Index list path for /hq/candidates. Default off — legacy merge serves until Phase 4. */
  HQ_GCI_ENABLED: process.env.HQ_GCI_ENABLED === '1',
  /** Tenant Candidate Directory list path for GET /candidates. Default off — legacy getAll serves until TCD Phase 4. */
  TCD_ENABLED: process.env.TCD_ENABLED === '1',
  /** Tenant Job Directory list path for GET /jobs. Default off — slim Prisma getAll serves until TJD prove. */
  TJD_ENABLED: process.env.TJD_ENABLED === '1',
  /**
   * Dashboard tile cache for CRM/Recruitment overview payloads.
   * Default off — raw rebuilds serve until testing prove; L1 = set 0 + recreate.
   */
  DASHBOARD_CACHE_ENABLED: process.env.DASHBOARD_CACHE_ENABLED === '1',
  /**
   * Slim Clients list: skip duplicate-company merge + list-time recruitment backfill writes,
   * and skip Activity last-updater lookup. Default off — L1 = set 0 + recreate.
   */
  CLIENTS_SLIM_ENABLED: process.env.CLIENTS_SLIM_ENABLED === '1',
  /**
   * Slim Leads list: skip Activity last-updater scan on GET /leads (keep assignee hydrate).
   * Duplicate-company merge is already off the list path. Default off — L1 = set 0 + recreate.
   */
  LEADS_SLIM_ENABLED: process.env.LEADS_SLIM_ENABLED === '1',
  /**
   * Slim Placements list: lighter includes + skip Activity audit scan.
   * Default off — L1 = set 0 + recreate.
   */
  PLACEMENTS_SLIM_ENABLED: process.env.PLACEMENTS_SLIM_ENABLED === '1',
  /**
   * Slim Interviews list: lean includes (no panel/feedback/notes/activityLogs on list)
   * + skip Activity audit scan. Default off — L1 = set 0 + recreate.
   */
  INTERVIEWS_SLIM_ENABLED: process.env.INTERVIEWS_SLIM_ENABLED === '1',
  /**
   * Slim Pipeline/Matches list: skip unbounded candidate Activity hydrate on GET /matches.
   * Pipeline stages endpoint is already fast. Default off — L1 = set 0 + recreate.
   */
  PIPELINE_SLIM_ENABLED: process.env.PIPELINE_SLIM_ENABLED === '1',
  /**
   * Job drawer Candidates tab: skip prune-on-list + full applied pool (portal + CV enrich)
   * on GET /matches?source=applied list reads. Run-pipeline still uses the full pool.
   * Default off — L1 = set 0 + recreate.
   */
  JOB_DRAWER_CANDIDATES_FAST_ENABLED: process.env.JOB_DRAWER_CANDIDATES_FAST_ENABLED === '1',
  /**
   * Slim Billing summary: skip Activity audit hydrate, leaner client/placement includes,
   * short in-process TTL cache. Default off — L1 = set 0 + recreate.
   */
  BILLING_SLIM_ENABLED: process.env.BILLING_SLIM_ENABLED === '1',
  /**
   * Slim Contacts list: skip all-company dedupe writes + Activity last-updater on GET /contacts.
   * Default off — L1 = set 0 + recreate.
   */
  CONTACTS_SLIM_ENABLED: process.env.CONTACTS_SLIM_ENABLED === '1',
  /**
   * Lean Job drawer getById: lighter includes for GET /jobs/:id. Default off — L1 = set 0 + recreate.
   */
  JOB_DRAWER_LEAN_ENABLED: process.env.JOB_DRAWER_LEAN_ENABLED === '1',
  /**
   * Lean Candidate drawer getById: lighter includes for GET /candidates/:id.
   * Default off — L1 = set 0 + recreate.
   */
  CANDIDATE_DRAWER_LEAN_ENABLED: process.env.CANDIDATE_DRAWER_LEAN_ENABLED === '1',
  /**
   * Slim Reports summary: skip heavy fan-out pieces / short TTL cache on GET /reports/summary.
   * Default off — L1 = set 0 + recreate.
   */
  REPORTS_SLIM_ENABLED: process.env.REPORTS_SLIM_ENABLED === '1',
  /**
   * Testing A/B only: force pre-slim Jobs list (nested Prisma `_count` include).
   * Ignored when TJD_ENABLED=1. Never set on live.
   */
  JOBS_LIST_HEAVY: process.env.JOBS_LIST_HEAVY === '1',
  /** Job portal Mongo URL (applications + portal candidates). Falls back to DATABASE_URL when unset. */
  JOB_PORTAL_DATABASE_URL: process.env.JOB_PORTAL_DATABASE_URL,
  /**
   * Shared Phase 1 candidate snapshots (`candidatecommon` Mongo DB).
   * Falls back to same host as DATABASE_URL with db name `candidatecommon`.
   */
  CANDIDATE_COMMON_DATABASE_URL: process.env.CANDIDATE_COMMON_DATABASE_URL,
  /** Shared secret for POST /api/v1/internal/sync-portal-application */
  PHASE2_PORTAL_SYNC_SECRET: process.env.PHASE2_PORTAL_SYNC_SECRET,
  /**
   * Base URL of backend1 (the job portal API). Used to push candidate-facing
   * bell notifications (interview scheduled, candidate rejected, etc.) back
   * into the portal via POST /api/internal/portal-notification. Falls back
   * to the typical local-dev port so a fresh clone "just works".
   */
  JOB_PORTAL_API_URL:
    process.env.JOB_PORTAL_API_URL ||
    process.env.BACKEND1_API_URL ||
    process.env.PORTAL_API_URL ||
    'http://localhost:5000',
  
  // JWT — short-lived access + rotatable refresh (never multi-year defaults)
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  JWT_ACCESS_EXPIRES: process.env.JWT_ACCESS_EXPIRES || '30m',
  JWT_REFRESH_EXPIRES: process.env.JWT_REFRESH_EXPIRES || '7d',

  /** Enterprise single active session (one login per user). */
  SINGLE_ACTIVE_SESSION_ENABLED:
    process.env.SINGLE_ACTIVE_SESSION_ENABLED !== 'false' &&
    process.env.SINGLE_ACTIVE_SESSION_ENABLED !== '0',
  /**
   * Inactivity auto-logout / warning. Off by default for now —
   * set SESSION_INACTIVITY_ENABLED=true to re-enable.
   */
  SESSION_INACTIVITY_ENABLED:
    process.env.SESSION_INACTIVITY_ENABLED === 'true' ||
    process.env.SESSION_INACTIVITY_ENABLED === '1',
  SESSION_INACTIVITY_MS: parseInt(process.env.SESSION_INACTIVITY_MS || String(30 * 60 * 1000), 10),
  SESSION_INACTIVITY_WARNING_MS: parseInt(
    process.env.SESSION_INACTIVITY_WARNING_MS || String(2 * 60 * 1000),
    10,
  ),
  SESSION_TRANSFER_TTL_MS: parseInt(process.env.SESSION_TRANSFER_TTL_MS || String(5 * 60 * 1000), 10),
  
  // Legacy JWT support (for backward compatibility)
  JWT_SECRET: process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES || process.env.JWT_EXPIRES_IN || '30m',
  REFRESH_TOKEN_SECRET: process.env.JWT_REFRESH_SECRET || process.env.REFRESH_TOKEN_SECRET,
  REFRESH_TOKEN_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES || process.env.REFRESH_TOKEN_EXPIRES_IN || '7d',

  /**
   * HQ Super Admin bootstrap (POST /api/v1/hq/setup).
   * Fail closed: secret required; production also needs HQ_SETUP_ENABLED=true.
   * Leave HQ_SETUP_ENABLED unset/false after first bootstrap.
   */
  HQ_SETUP_SECRET: String(process.env.HQ_SETUP_SECRET || '').trim(),
  HQ_SETUP_ENABLED: process.env.HQ_SETUP_ENABLED,

  // Resend Email
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM,
  RESEND_TEMPLATE_AUTH_OTP: process.env.RESEND_TEMPLATE_AUTH_OTP,
  EMAIL_FROM: process.env.RESEND_FROM_EMAIL || process.env.EMAIL_FROM || 'onboarding@resend.dev',
  EMAIL_FROM_AUTH: process.env.EMAIL_FROM_AUTH,
  EMAIL_FROM_WELCOME: process.env.EMAIL_FROM_WELCOME,
  EMAIL_FROM_TEAM: process.env.EMAIL_FROM_TEAM,
  EMAIL_FROM_OPERATIONS: process.env.EMAIL_FROM_OPERATIONS,
  EMAIL_FROM_CAREERS: process.env.EMAIL_FROM_CAREERS,
  EMAIL_FROM_EMPLOYERS: process.env.EMAIL_FROM_EMPLOYERS,
  EMAIL_FROM_BILLING: process.env.EMAIL_FROM_BILLING,
  
  // Frontend (invite emails, OAuth UI redirects — must match deployed employers app URL in production)
  FRONTEND_URL: publicFrontendUrl,
  CLIENT_URL: publicFrontendUrl,
  BACKEND_PUBLIC_URL: publicBackendUrl,
  
  // AWS S3 (uploads — replaces Cloudinary)
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
  AWS_REGION: process.env.AWS_REGION,
  AWS_BUCKET_NAME: process.env.AWS_BUCKET_NAME,
  /** Optional MinIO / custom S3 endpoint (UAT). When set, SDK uses path-style. */
  AWS_S3_ENDPOINT: process.env.AWS_S3_ENDPOINT || '',
  /**
   * First segment after `uploads/` (default `phase2`). Keys: uploads/{phase}/tenants/{tenant}/jobportal/…
   * Tenant comes from JWT / x-tenant-db-name / request context — not from this env var.
   */
  AWS_S3_APP_FOLDER: process.env.AWS_S3_APP_FOLDER || 'phase2',
  /** Optional object ACL (e.g. public-read); use `none` to omit (BucketOwnerEnforced + bucket policy). */
  AWS_S3_UPLOAD_ACL: process.env.AWS_S3_UPLOAD_ACL || '',

  // Gemini API
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  
  // Anthropic Claude API
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  
  // Social Media APIs — personal profile app (Share on LinkedIn)
  LINKEDIN_CLIENT_ID: process.env.LINKEDIN_CLIENT_ID,
  LINKEDIN_CLIENT_SECRET: process.env.LINKEDIN_CLIENT_SECRET,
  LINKEDIN_REDIRECT_URI: resolveOauthCallbackOnThisApi(
    process.env.LINKEDIN_REDIRECT_URI,
    '/api/v1/linkedin/auth/linkedin/callback',
  ),
  LINKEDIN_OAUTH_SCOPES: (
    process.env.LINKEDIN_OAUTH_SCOPES || 'openid profile email w_member_social'
  )
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
  // Community Management API app (Company Pages) — optional second LinkedIn app
  LINKEDIN_CMA_CLIENT_ID: process.env.LINKEDIN_CMA_CLIENT_ID || '',
  LINKEDIN_CMA_CLIENT_SECRET: process.env.LINKEDIN_CMA_CLIENT_SECRET || '',
  LINKEDIN_CMA_REDIRECT_URI: resolveOauthCallbackOnThisApi(
    process.env.LINKEDIN_CMA_REDIRECT_URI || process.env.LINKEDIN_REDIRECT_URI,
    '/api/v1/linkedin/auth/linkedin/callback',
  ),
  LINKEDIN_CMA_OAUTH_SCOPES: (
    process.env.LINKEDIN_CMA_OAUTH_SCOPES ||
    'r_organization_social w_organization_social rw_organization_admin'
  )
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
  TWITTER_API_KEY: process.env.TWITTER_API_KEY,
  TWITTER_API_SECRET: process.env.TWITTER_API_SECRET,
  FACEBOOK_APP_ID: process.env.FACEBOOK_APP_ID,
  FACEBOOK_APP_SECRET: process.env.FACEBOOK_APP_SECRET,
  FACEBOOK_CLIENT_ID: process.env.FACEBOOK_CLIENT_ID || process.env.FACEBOOK_APP_ID,
  FACEBOOK_CLIENT_SECRET: process.env.FACEBOOK_CLIENT_SECRET || process.env.FACEBOOK_APP_SECRET,
  TWITTER_CLIENT_ID: process.env.TWITTER_CLIENT_ID || process.env.TWITTER_API_KEY,
  TWITTER_CLIENT_SECRET: process.env.TWITTER_CLIENT_SECRET || process.env.TWITTER_API_SECRET,
  TWITTER_OAUTH_SCOPES: (
    process.env.TWITTER_OAUTH_SCOPES || 'tweet.read tweet.write users.read offline.access'
  )
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
  
  // Encryption
  ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,

  // OAuth state JWT (fallback: JWT_ACCESS_SECRET)
  OAUTH_STATE_SECRET: process.env.OAUTH_STATE_SECRET || process.env.NEXTAUTH_SECRET,

  // Google OAuth (Gmail + Calendar) — production ignores localhost redirect from .env
  GOOGLE_REDIRECT_URI: resolveGoogleRedirectUri(),

  // Microsoft OAuth (Outlook + Teams). Always tenant "common" for personal + work accounts.
  MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID || process.env.MS_CLIENT_ID,
  MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET || process.env.MS_CLIENT_SECRET,
  MICROSOFT_TENANT_ID: resolveMicrosoftOAuthTenant(),
  MICROSOFT_REDIRECT_URI:
    process.env.MICROSOFT_REDIRECT_URI || `${publicBackendUrl}/api/v1/oauth/microsoft/callback`,

  // LinkedIn OAuth (register this callback URL in LinkedIn app)
  LINKEDIN_OAUTH_REDIRECT_URI: resolveOauthCallbackOnThisApi(
    process.env.LINKEDIN_OAUTH_REDIRECT_URI,
    '/api/v1/oauth/linkedin/callback',
  ),

  // Interview meeting providers
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN: process.env.GOOGLE_REFRESH_TOKEN,
  ZOOM_ACCOUNT_ID: process.env.ZOOM_ACCOUNT_ID,
  ZOOM_CLIENT_ID: process.env.ZOOM_CLIENT_ID,
  ZOOM_CLIENT_SECRET: process.env.ZOOM_CLIENT_SECRET,
  ZOOM_REDIRECT_URI:
    process.env.ZOOM_REDIRECT_URI ||
    `http://localhost:${parseInt(process.env.PORT || '5001', 10)}/api/v1/auth/zoom/callback`,
  MS_TENANT_ID: process.env.MS_TENANT_ID,
  MS_CLIENT_ID: process.env.MS_CLIENT_ID,
  MS_CLIENT_SECRET: process.env.MS_CLIENT_SECRET,
  TWITTER_REDIRECT_URI:
    process.env.TWITTER_REDIRECT_URI ||
    `http://localhost:${parseInt(process.env.PORT || '5001', 10)}/api/v1/auth/twitter/callback`,
  FACEBOOK_REDIRECT_URI:
    process.env.FACEBOOK_REDIRECT_URI ||
    `http://localhost:${parseInt(process.env.PORT || '5001', 10)}/api/v1/auth/facebook/callback`,

  TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER,

  // SMTP / notifications
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,

  /**
   * Comma-separated emails allowed for all HQ APIs (list tenants, provision, assign plan, delete).
   * Defaults to the seeded HRYANTRA platform super admin. Override to add more operators, or set
   * explicitly in .env for staging/production.
   */
  HRAYNTRA_PLATFORM_PROVISION_EMAILS:
    process.env.HRAYNTRA_PLATFORM_PROVISION_EMAILS || 'admin@gmail.com',

  // AI — OpenAI primary model comes from OPENAI_CHAT_MODEL; Mistral fallback when OpenAI fails.
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  /** Optional cap for smart-search tenant snapshots. Empty/0 = load all accessible rows. */
  SMART_SEARCH_MAX_LEADS_CONTEXT: process.env.SMART_SEARCH_MAX_LEADS_CONTEXT || '',
  /** Resolved chat model from OPENAI_CHAT_MODEL / OPENAI_ASSISTANT_MODEL (defaults to gpt-4.1). */
  OPENAI_CHAT_MODEL,
  OPENAI_ASSISTANT_MODEL: OPENAI_CHAT_MODEL,
  /** Fast model for Smart Search parse only. Override with SMART_SEARCH_CHAT_MODEL. */
  SMART_SEARCH_CHAT_MODEL:
    String(process.env.SMART_SEARCH_CHAT_MODEL || '').trim() || 'gpt-4.1-mini',
  ALLOWED_OPENAI_CHAT_MODEL,
  MISTRAL_API_KEY: process.env.MISTRAL_API_KEY,
  MISTRAL_CHAT_MODEL: process.env.MISTRAL_CHAT_MODEL || 'mistral-small-latest',
  MISTRAL_API_BASE_URL: process.env.MISTRAL_API_BASE_URL || 'https://api.mistral.ai/v1',
  /**
   * CV parse provider preference:
   * - auto (default): try OpenAI first, fallback to Mistral
   * - openai: force OpenAI-first behavior
   * - mistral: prefer Mistral first (useful for high-throughput bulk parsing)
   */
  CV_PARSE_PROVIDER_PREFERENCE: String(process.env.CV_PARSE_PROVIDER_PREFERENCE || 'auto')
    .trim()
    .toLowerCase(),
  /**
   * Max resume characters sent to the LLM. Lower = faster AI. Default 12000.
   */
  CV_PARSE_TEXT_MAX_CHARS: (() => {
    const n = parseInt(String(process.env.CV_PARSE_TEXT_MAX_CHARS || '').trim(), 10);
    return Number.isFinite(n) && n >= 2000 ? n : 12000;
  })(),
  /** OCR only for scanned PDFs; keep this small. Default 2 pages. */
  CV_PARSE_OCR_MAX_PAGES: (() => {
    const n = parseInt(String(process.env.CV_PARSE_OCR_MAX_PAGES || '').trim(), 10);
    return Number.isFinite(n) && n >= 1 ? Math.min(8, n) : 2;
  })(),
  /** Set CV_PARSE_ENABLE_OCR=false to skip Tesseract OCR entirely during high-speed bulk runs. */
  CV_PARSE_ENABLE_OCR: (() => {
    const raw = process.env.CV_PARSE_ENABLE_OCR;
    if (raw == null || String(raw).trim() === '') return true;
    const v = String(raw).trim().toLowerCase();
    return v !== 'false' && v !== '0' && v !== 'no';
  })(),
  /** Per-request timeout (ms) for CV parsing LLM calls before falling back. Default 18000ms. */
  CV_PARSE_LLM_TIMEOUT_MS: (() => {
    const n = parseInt(String(process.env.CV_PARSE_LLM_TIMEOUT_MS || '').trim(), 10);
    return Number.isFinite(n) && n >= 3000 ? n : 18000;
  })(),
  /** Default timeout (ms) for general LLM calls. Default 25000ms. */
  LLM_REQUEST_TIMEOUT_MS: (() => {
    const n = parseInt(String(process.env.LLM_REQUEST_TIMEOUT_MS || '').trim(), 10);
    return Number.isFinite(n) && n >= 3000 ? n : 25000;
  })(),
  /**
   * Verbose per-file CV pipeline logs (stage banners, full AI JSON dump, section logs).
   * Disable for high-throughput bulk runs to reduce console I/O overhead.
   */
  CV_PARSE_VERBOSE_LOGS: (() => {
    const raw = process.env.CV_PARSE_VERBOSE_LOGS;
    if (raw == null || String(raw).trim() === '') return true;
    const v = String(raw).trim().toLowerCase();
    return v !== 'false' && v !== '0' && v !== 'no';
  })(),
  /** If "true", assistant DB tools ignore role scoping (single-tenant / demo only). */
  ASSISTANT_FULL_DB_ACCESS: process.env.ASSISTANT_FULL_DB_ACCESS,

  /**
   * Max upload size for resume/CV routes (parse-resume, bulk-cv, candidate resume file).
   * Default 25MB. Set RESUME_MAX_FILE_BYTES in .env to override (bytes).
   */
  RESUME_MAX_FILE_BYTES: (() => {
    const raw = process.env.RESUME_MAX_FILE_BYTES;
    if (raw != null && String(raw).trim() !== '') {
      const n = parseInt(String(raw).trim(), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 25 * 1024 * 1024;
  })(),

  /** Max CV count per bulk session (ZIP expand or client queue). Default 5000. */
  BULK_CV_MAX_FILES: (() => {
    const raw = process.env.BULK_CV_MAX_FILES;
    if (raw != null && String(raw).trim() !== '') {
      const n = parseInt(String(raw).trim(), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 5000;
  })(),

  /**
   * When true (default), CV parse stores summary/skills/jobs/education in the CV language (es/fr/en…).
   * Set CV_PARSE_PRESERVE_SOURCE_LANGUAGE=false to normalize free-text to English via the LLM.
   */
  CV_PARSE_PRESERVE_SOURCE_LANGUAGE: (() => {
    const raw = process.env.CV_PARSE_PRESERVE_SOURCE_LANGUAGE;
    if (raw == null || String(raw).trim() === '') return true;
    const v = String(raw).trim().toLowerCase();
    return v !== 'false' && v !== '0' && v !== 'no';
  })(),

  /**
   * Adzuna Search API (app_id + app_key). These cannot post jobs.
   * Organic listings use the public XML feed: GET /api/v1/jobs/adzuna.xml
   */
  ADZUNA_APP_ID: String(process.env.ADZUNA_APP_ID || '').trim(),
  ADZUNA_APP_KEY: String(process.env.ADZUNA_APP_KEY || '').trim(),
  ADZUNA_COUNTRY: String(process.env.ADZUNA_COUNTRY || 'in').trim().toLowerCase() || 'in',
  ADZUNA_FEED_TOKEN: String(process.env.ADZUNA_FEED_TOKEN || '').trim(),
  ADZUNA_FEED_INCLUDE_ALL: (() => {
    const v = String(process.env.ADZUNA_FEED_INCLUDE_ALL || '').trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'yes';
  })(),

  /**
   * Careerjet Job Feed (OUR jobs → Careerjet). Not the Search API.
   * Canonical XML: backend1 GET /api/careerjet/jobs.xml
   */
  CAREERJET_FEED_INCLUDE_ALL: (() => {
    const v = String(process.env.CAREERJET_FEED_INCLUDE_ALL || '').trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'yes';
  })(),

  /** Max ZIP upload size for bulk CV archive. Default 2GB. */
  BULK_CV_MAX_ZIP_BYTES: (() => {
    const raw = process.env.BULK_CV_MAX_ZIP_BYTES;
    if (raw != null && String(raw).trim() !== '') {
      const n = parseInt(String(raw).trim(), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 2 * 1024 * 1024 * 1024;
  })(),

  /**
   * Freemium job-publish quota: max first-publishes per company per calendar
   * month. Default 10 (free tier). Set <= 0 for unlimited (premium tenants)
   * until HQ plans wire a per-plan monthly cap.
   */
  JOB_PUBLISH_MONTHLY_LIMIT: String(process.env.JOB_PUBLISH_MONTHLY_LIMIT || '').trim(),
};

export { OPENAI_CHAT_MODEL, ALLOWED_OPENAI_CHAT_MODEL };
