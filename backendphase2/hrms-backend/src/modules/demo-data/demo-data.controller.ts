import { Request, Response } from 'express';
import { DemoDataService } from './demo-data.service';

export class DemoDataController {
  static async clear(req: Request, res: Response) {
    try {
      // @ts-ignore
      const tenantId = req.user?.tenantId;
      if (!tenantId) {
        return res.status(400).json({ success: false, message: 'Tenant context is required' });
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
      // @ts-ignore
      const tenantId = req.user?.tenantId;
      // @ts-ignore
      const actorUserId = req.user?.id || null;
      if (!tenantId) {
        return res.status(400).json({ success: false, message: 'Tenant context is required' });
      }
      const result = await DemoDataService.loadCameroonDemoData(tenantId, actorUserId);
      return res.status(200).json({
        success: true,
        message: `Loaded Cameroon demo data (${result.created.employees} employees, ${result.created.holidays} holidays, XAF payroll & Africa/Douala shifts).`,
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
