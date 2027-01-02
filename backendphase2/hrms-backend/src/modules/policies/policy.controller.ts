import { Request, Response } from 'express';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import { PolicyService } from './policy.service';

export class PolicyController {
  static async list(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const region = req.query.region ? String(req.query.region) : undefined;
      const data = await PolicyService.listDocuments(tenantId, region);
      res.status(200).json({ data });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  static async listRegions(_req: Request, res: Response) {
    res.status(200).json({ data: PolicyService.listRegions() });
  }

  static async listPacks(req: Request, res: Response) {
    const region = req.query.region ? String(req.query.region) : undefined;
    res.status(200).json({ data: PolicyService.listDemoPacks(region) });
  }

  static async listRegulations(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const region = req.query.region ? String(req.query.region) : undefined;
      const data = await PolicyService.listRegulations(tenantId, region);
      res.status(200).json({ data });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  static async applyPack(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const packKey = String(req.body.packKey || '');
      const publish = Boolean(req.body.publish);
      const data = await PolicyService.applyDemoPack(tenantId, user.id, packKey, { publish });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async createIntentional(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.createIntentional(tenantId, user.id, req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async getById(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.getDocument(String(req.params.id), tenantId);
      res.status(200).json({ data });
    } catch (error: any) {
      res.status(error.message === 'Policy document not found' ? 404 : 500).json({ message: error.message });
    }
  }

  static async upload(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const title = String(req.body.title || 'Leave & Attendance Policy');
      const region = req.body.region ? String(req.body.region) : 'IN';
      let regulationIds: string[] = [];
      if (req.body.regulationIds) {
        try {
          regulationIds = Array.isArray(req.body.regulationIds)
            ? req.body.regulationIds
            : JSON.parse(String(req.body.regulationIds));
        } catch {
          regulationIds = [];
        }
      }
      const data = await PolicyService.createFromUpload(tenantId, user.id, {
        title,
        region,
        file: req.file,
        regulationIds,
      });
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async createManual(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      // Prefer intentional create when region / regulations are supplied
      if (req.body?.region || req.body?.regulationIds || req.body?.regulationCodes) {
        const data = await PolicyService.createIntentional(tenantId, user.id, req.body || {});
        return res.status(201).json({ success: true, data });
      }
      const data = await PolicyService.createManual(
        tenantId,
        user.id,
        req.body.title || 'Leave & Attendance Policy',
        { region: req.body.region }
      );
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async updateRules(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.updateDraftRules(String(req.params.id), tenantId, req.body.rules || req.body);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async publish(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.publish(String(req.params.id), tenantId, user.id);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async getActive(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.getActive(tenantId);
      res.status(200).json({ data });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  static async updateActive(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.updateActiveRules(tenantId, user.id, req.body.rules || req.body);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async acknowledge(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await PolicyService.acknowledge(String(req.params.versionId), user.id);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async listMine(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.listForEmployee(tenantId, user?.id);
      res.status(200).json({ data });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  static async duplicate(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const targetCountry = String(req.body?.targetCountry || '').trim();
      if (!targetCountry) return res.status(400).json({ message: 'targetCountry is required' });
      const data = await PolicyService.duplicateDocument(String(req.params.id), tenantId, user.id, {
        targetCountry,
        title: req.body?.title,
      });
      res.status(201).json({ success: true, message: `Duplicated policy to ${data.region}`, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async assign(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.assignDocument(String(req.params.id), tenantId, req.body || {});
      res.status(200).json({ success: true, message: `Updated assignment for "${data.title}"`, data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async remove(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ message: 'Tenant not found' });
      const data = await PolicyService.deleteDocument(String(req.params.id), tenantId);
      res.status(200).json({ success: true, message: 'Policy deleted', data });
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }
}
