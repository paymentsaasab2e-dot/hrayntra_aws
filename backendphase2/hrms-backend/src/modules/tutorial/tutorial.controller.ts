import { Request, Response } from 'express';
import { TutorialService } from './tutorial.service';

export class TutorialController {
  static async getProgress(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = user?.tenantId;
      const userId = user?.id;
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
      const user = (req as any).user;
      const tenantId = user?.tenantId;
      const userId = user?.id;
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
      const user = (req as any).user;
      const tenantId = user?.tenantId;
      const userId = user?.id;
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
      const user = (req as any).user;
      const tenantId = user?.tenantId;
      const userId = user?.id;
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
