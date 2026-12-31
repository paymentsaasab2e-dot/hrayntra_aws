import { Request, Response } from 'express';
import prisma from '../../shared/prisma';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import { TutorialService } from './tutorial.service';

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

async function resolveContext(req: Request): Promise<{ tenantId: string | null; userId: string | null }> {
  const user = (req as any).user || {};
  const userId = user?.id ? String(user.id) : null;
  let tenantId = req.orgScope?.tenantId || (await resolveTenantId(user).catch(() => null));

  if (!tenantId && userId && OBJECT_ID_RE.test(userId)) {
    const dbUser = await prisma.user
      .findUnique({ where: { id: userId }, select: { tenantId: true } })
      .catch(() => null);
    if (dbUser?.tenantId) tenantId = dbUser.tenantId;
  }
  if (!tenantId && user?.email) {
    const dbUser = await prisma.user
      .findFirst({ where: { email: String(user.email).toLowerCase() }, select: { tenantId: true } })
      .catch(() => null);
    if (dbUser?.tenantId) tenantId = dbUser.tenantId;
  }
  if (!tenantId) {
    const tenantDbName = String(
      user?.tenantDbName || req.headers['x-tenant-db-name'] || req.headers['x-tenant'] || ''
    ).trim();
    if (tenantDbName) {
      const slug = tenantDbName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const t = await prisma.tenant
        .findFirst({ where: { OR: [{ phase2TenantDbName: tenantDbName }, { slug }] }, select: { id: true } })
        .catch(() => null);
      if (t?.id) tenantId = t.id;
    }
  }
  return { tenantId, userId };
}

export class TutorialController {
  static async getProgress(req: Request, res: Response) {
    try {
      const { tenantId, userId } = await resolveContext(req);
      if (!tenantId || !userId) {
        return res.status(400).json({ success: false, message: 'User and tenant context required' });
      }
      const track = String(req.query.track || 'full-workflow');
      const data = await TutorialService.getProgress(tenantId, userId, track);
      return res.status(200).json({ success: true, data });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error?.message || 'Failed to load tutorial progress' });
    }
  }

  static async saveProgress(req: Request, res: Response) {
    try {
      const { tenantId, userId } = await resolveContext(req);
      if (!tenantId || !userId) {
        return res.status(400).json({ success: false, message: 'User and tenant context required' });
      }
      const data = await TutorialService.saveProgress(tenantId, userId, req.body || {});
      return res.status(200).json({ success: true, data });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error?.message || 'Failed to save tutorial progress' });
    }
  }

  static async verifyStep(req: Request, res: Response) {
    try {
      const { tenantId, userId } = await resolveContext(req);
      if (!tenantId || !userId) {
        return res.status(400).json({ success: false, message: 'User and tenant context required' });
      }
      const stepId = String(req.params.stepId || '').trim();
      const track = String(req.body?.track || req.query.track || 'full-workflow');
      const data = await TutorialService.verifyStep(tenantId, userId, stepId, track);
      return res.status(200).json({ success: true, data });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error?.message || 'Failed to verify step' });
    }
  }

  static async resetProgress(req: Request, res: Response) {
    try {
      const { tenantId, userId } = await resolveContext(req);
      if (!tenantId || !userId) {
        return res.status(400).json({ success: false, message: 'User and tenant context required' });
      }
      const track = String(req.body?.track || req.query.track || 'full-workflow');
      const data = await TutorialService.resetProgress(tenantId, userId, track);
      return res.status(200).json({ success: true, data });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error?.message || 'Failed to reset tutorial progress' });
    }
  }
}
