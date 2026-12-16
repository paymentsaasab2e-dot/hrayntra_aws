import { Request, Response } from 'express';
import { AnalyticsService } from './analytics.service';

function viewer(req: Request) {
  return { id: (req as any).user?.id as string, role: (req as any).user?.role as string };
}

export class AnalyticsController {
  static async peopleDashboard(req: Request, res: Response) {
    try {
      const tenantId = req.orgScope?.tenantId;
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant scope required' });
      const data = await AnalyticsService.getPeopleDashboard(tenantId, {
        department: (req.query.department as string) || undefined,
        months: req.query.months ? Number(req.query.months) : 12,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message || 'Failed to load analytics' });
    }
  }

  static async homePulse(req: Request, res: Response) {
    try {
      const tenantId = req.orgScope?.tenantId;
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant scope required' });
      const data = await AnalyticsService.getHomePulse(tenantId, viewer(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message || 'Failed to load home pulse' });
    }
  }
}
