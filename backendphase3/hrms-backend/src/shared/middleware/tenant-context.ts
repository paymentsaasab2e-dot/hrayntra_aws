import { Request, Response, NextFunction } from 'express';
import { runWithTenantContext } from '../prisma';

/**
 * Scope HRMS Prisma to the employer tenant DB (CRM / Recruitment pattern).
 * Prefer JWT claim, then x-tenant-db-name header.
 */
export function tenantContextMiddleware(req: Request, _res: Response, next: NextFunction) {
  const fromUser = String((req as any).user?.tenantDbName || '').trim();
  const fromHeader = String(
    req.headers['x-tenant-db-name'] || req.headers['x-tenant'] || '',
  ).trim();
  const tenantDbName = fromUser || fromHeader;
  if (!tenantDbName) return next();
  return runWithTenantContext(tenantDbName, () => next());
}
