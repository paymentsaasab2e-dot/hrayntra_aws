import { Request, Response } from 'express';
import { TimesheetService } from './timesheet.service';

function viewer(req: Request) {
  return { id: (req as any).user?.id as string, role: (req as any).user?.role as string };
}

export class TimesheetController {
  static async list(req: Request, res: Response) {
    try {
      const data = await TimesheetService.list(req.orgScope!, viewer(req), {
        from: req.query.from as string | undefined,
        to: req.query.to as string | undefined,
        status: req.query.status as string | undefined,
        projectId: req.query.projectId as string | undefined,
        employeeId: req.query.employeeId as string | undefined,
        pendingApproval: req.query.pendingApproval === '1' || req.query.pendingApproval === 'true',
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async create(req: Request, res: Response) {
    try {
      const data = await TimesheetService.create(req.orgScope!, viewer(req), req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async update(req: Request, res: Response) {
    try {
      const data = await TimesheetService.update(req.orgScope!, viewer(req), String(req.params.id), req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async remove(req: Request, res: Response) {
    try {
      const data = await TimesheetService.delete(req.orgScope!, viewer(req), String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async submit(req: Request, res: Response) {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : req.body?.id ? [req.body.id] : [];
      const data = await TimesheetService.submit(req.orgScope!, viewer(req), ids);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async review(req: Request, res: Response) {
    try {
      const data = await TimesheetService.review(req.orgScope!, viewer(req), String(req.params.id), req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async reviewBulk(req: Request, res: Response) {
    try {
      const data = await TimesheetService.reviewBulk(req.orgScope!, viewer(req), req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async utilisation(req: Request, res: Response) {
    try {
      const data = await TimesheetService.utilisation(req.orgScope!, viewer(req), {
        from: req.query.from as string | undefined,
        to: req.query.to as string | undefined,
        projectId: req.query.projectId as string | undefined,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async seedDemo(req: Request, res: Response) {
    try {
      const tenantId = req.orgScope?.tenantId;
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await TimesheetService.seedDemo(tenantId, viewer(req).id);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
}
