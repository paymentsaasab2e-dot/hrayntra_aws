import { Request, Response } from 'express';
import prisma from '../../shared/prisma';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import { DemoDataService } from './demo-data.service';

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

async function resolveCallerTenantId(req: Request): Promise<string | null> {
  if (req.orgScope?.tenantId) return req.orgScope.tenantId;
  const user = (req as any).user || {};

  const viaHelper = await resolveTenantId(user).catch(() => null);
  if (viaHelper) return viaHelper;

  if (user?.id && OBJECT_ID_RE.test(String(user.id))) {
    const dbUser = await prisma.user
      .findUnique({ where: { id: String(user.id) }, select: { tenantId: true, orgUnitId: true } })
      .catch(() => null);
    if (dbUser?.tenantId) return dbUser.tenantId;
    if (dbUser?.orgUnitId) {
      const ou = await prisma.orgUnit
        .findUnique({ where: { id: dbUser.orgUnitId }, select: { tenantId: true } })
        .catch(() => null);
      if (ou?.tenantId) return ou.tenantId;
    }
  }

  if (user?.email) {
    const dbUser = await prisma.user
      .findFirst({ where: { email: String(user.email).toLowerCase() }, select: { tenantId: true } })
      .catch(() => null);
    if (dbUser?.tenantId) return dbUser.tenantId;
  }

  const tenantDbName = String(
    user?.tenantDbName ||
      req.headers['x-tenant-db-name'] ||
      req.headers['x-tenant'] ||
      ''
  ).trim();
  if (tenantDbName) {
    const slug = tenantDbName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const t = await prisma.tenant
      .findFirst({
        where: { OR: [{ phase2TenantDbName: tenantDbName }, { slug }] },
        select: { id: true },
      })
      .catch(() => null);
    if (t?.id) return t.id;
  }

  return null;
}

export class DemoDataController {
  static async clear(req: Request, res: Response) {
    try {
      const tenantId = await resolveCallerTenantId(req);
      if (!tenantId) {
        return res.status(400).json({
          success: false,
          message: 'Could not determine your workspace tenant. Please log out and sign back into HRMS.',
        });
      }
      const result = await DemoDataService.clearTenantHrmsData(tenantId);
      return res.status(200).json({
        success: true,
        message: `Cleared ${result.totalDeleted} HRMS record(s) for this workspace.`,
        data: result,
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Failed to clear HRMS data',
      });
    }
  }

  static async loadCameroon(req: Request, res: Response) {
    try {
      const tenantId = await resolveCallerTenantId(req);
      // @ts-ignore
      const actorUserId = req.user?.id || null;
      if (!tenantId) {
        return res.status(400).json({
          success: false,
          message: 'Could not determine your workspace tenant. Please log out and sign back into HRMS.',
        });
      }
      const result = await DemoDataService.loadCameroonDemoData(tenantId, actorUserId);
      return res.status(200).json({
        success: true,
        message: `Loaded Cameroon demo data (${result.created.employees} employees, ${result.created.holidays} holidays, ${result.created.letterTemplates} letter templates, XAF payroll & Africa/Douala shifts).`,
        data: result,
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        message: error?.message || 'Failed to load Cameroon demo data',
      });
    }
  }
}
