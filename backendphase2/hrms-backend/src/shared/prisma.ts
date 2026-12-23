/**
 * Tenant-scoped Prisma — same model as Phase 2 CRM / Recruitment.
 *
 * When AsyncLocalStorage has `tenantDbName`, queries hit that Mongo database
 * on the shared cluster (physical tenant isolation). Otherwise uses DATABASE_URL.
 */
import { AsyncLocalStorage } from 'async_hooks';
// Isolated client (prisma/schema.prisma → node_modules/.prisma/hrms-client).
// Do NOT import from '@prisma/client' here — that resolves to Phase 2 CRM's generated client.
import { PrismaClient } from '.prisma/hrms-client';

type TenantStore = { tenantDbName: string };

const tenantContext = new AsyncLocalStorage<TenantStore>();
const clientsByUrl = new Map<string, PrismaClient>();

function splitMongoUrl(rawUrl: string): { base: string; query: string } {
  const value = String(rawUrl || '').trim();
  const qIndex = value.indexOf('?');
  if (qIndex < 0) return { base: value, query: '' };
  return { base: value.slice(0, qIndex), query: value.slice(qIndex + 1) };
}

function withMongoQueryParam(rawUrl: string, key: string, value: string): string {
  const { base, query } = splitMongoUrl(rawUrl);
  const params = new URLSearchParams(query);
  if (!params.has(key)) params.set(key, value);
  const next = params.toString();
  return next ? `${base}?${next}` : base;
}

/** Keep seed-list hosts intact — `new URL()` breaks mongodb://h1,h2 URIs. */
function normalizeMongoDatabaseUrl(rawUrl: string): string {
  const value = String(rawUrl || '').trim();
  if (!value) return value;
  if (!/^mongodb(\+srv)?:\/\//i.test(value)) return value;
  return withMongoQueryParam(
    withMongoQueryParam(value, 'serverSelectionTimeoutMS', '20000'),
    'connectTimeoutMS',
    '20000',
  );
}

function withMongoDatabase(mongoUrl: string, dbName: string): string {
  const cleaned = String(mongoUrl || '').trim();
  if (!cleaned || !dbName) return cleaned;
  const { base, query } = splitMongoUrl(cleaned);
  const schemeIdx = base.indexOf('://');
  const pathStart = schemeIdx >= 0 ? base.indexOf('/', schemeIdx + 3) : base.indexOf('/');
  const withDb =
    pathStart >= 0 ? `${base.slice(0, pathStart)}/${dbName}` : `${base.replace(/\/$/, '')}/${dbName}`;
  return query ? `${withDb}?${query}` : withDb;
}

function buildTenantDatabaseUrl(tenantDbName: string): string {
  const normalized = String(tenantDbName || '').trim();
  if (!normalized) return '';
  const baseUrl = process.env.DATABASE_URL || '';
  if (!baseUrl) return '';
  return withMongoDatabase(normalizeMongoDatabaseUrl(baseUrl), normalized);
}

function getClientForUrl(url: string): PrismaClient {
  const normalizedUrl = normalizeMongoDatabaseUrl(url);
  let client = clientsByUrl.get(normalizedUrl);
  if (!client) {
    client = new PrismaClient({
      datasources: { db: { url: normalizedUrl } },
    });
    clientsByUrl.set(normalizedUrl, client);
  }
  return client;
}

const defaultUrl = normalizeMongoDatabaseUrl(process.env.DATABASE_URL || '');
const defaultClient = defaultUrl ? getClientForUrl(defaultUrl) : new PrismaClient();

function getScopedClient(): PrismaClient {
  const tenantDbName = String(tenantContext.getStore()?.tenantDbName || '').trim();
  if (tenantDbName) {
    const tenantDbUrl = buildTenantDatabaseUrl(tenantDbName);
    if (tenantDbUrl) return getClientForUrl(tenantDbUrl);
  }
  return defaultClient;
}

export function runWithTenantContext<T>(tenantDbName: string | null | undefined, fn: () => T): T {
  const name = String(tenantDbName || '').trim();
  if (!name) return fn();
  return tenantContext.run({ tenantDbName: name }, fn);
}

export function getActiveTenantDbName(): string {
  return String(tenantContext.getStore()?.tenantDbName || '').trim();
}

const prisma = new Proxy(defaultClient, {
  get(_target, property) {
    const client = getScopedClient();
    const value = (client as any)[property];
    if (typeof value === 'function') {
      return value.bind(client);
    }
    return value;
  },
});

export default prisma;
