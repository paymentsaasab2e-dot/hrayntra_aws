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

function normalizeMongoDatabaseUrl(rawUrl: string): string {
  const value = String(rawUrl || '').trim();
  if (!value) return value;
  if (!/^mongodb(\+srv)?:\/\//i.test(value)) return value;
  try {
    const parsed = new URL(value);
    if (!parsed.searchParams.has('serverSelectionTimeoutMS')) {
      parsed.searchParams.set('serverSelectionTimeoutMS', '20000');
    }
    if (!parsed.searchParams.has('connectTimeoutMS')) {
      parsed.searchParams.set('connectTimeoutMS', '20000');
    }
    return parsed.toString();
  } catch {
    return value;
  }
}

function buildTenantDatabaseUrl(tenantDbName: string): string {
  const normalized = String(tenantDbName || '').trim();
  if (!normalized) return '';
  const baseUrl = process.env.DATABASE_URL || '';
  if (!baseUrl) return '';
  try {
    const parsed = new URL(normalizeMongoDatabaseUrl(baseUrl));
    parsed.pathname = `/${normalized}`;
    return parsed.toString();
  } catch {
    return '';
  }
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
