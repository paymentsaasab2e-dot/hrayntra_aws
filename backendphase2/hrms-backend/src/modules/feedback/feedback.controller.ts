import { Request, Response } from 'express';
import { FeedbackService } from './feedback.service';

function viewer(req: Request) {
  return { id: (req as any).user?.id as string, role: (req as any).user?.role as string };
}

export class FeedbackController {
  static async listFeed(req: Request, res: Response) {
    try {
      const data = await FeedbackService.listFeed(req.orgScope!, viewer(req), {
        kind: req.query.kind as string | undefined,
        employeeId: req.query.employeeId as string | undefined,
        mine: req.query.mine === '1' || req.query.mine === 'true',
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async createFeedItem(req: Request, res: Response) {
    try {
      const data = await FeedbackService.createFeedItem(req.orgScope!, viewer(req), req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listOneOnOnes(req: Request, res: Response) {
    try {
      const data = await FeedbackService.listOneOnOnes(req.orgScope!, viewer(req), {
        employeeId: req.query.employeeId as string | undefined,
        status: req.query.status as string | undefined,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async scheduleOneOnOne(req: Request, res: Response) {
    try {
      const data = await FeedbackService.scheduleOneOnOne(req.orgScope!, viewer(req), req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async updateOneOnOne(req: Request, res: Response) {
    try {
      const data = await FeedbackService.updateOneOnOne(req.orgScope!, viewer(req), String(req.params.id), req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async list360Cycles(req: Request, res: Response) {
    try {
      const data = await FeedbackService.list360Cycles(req.orgScope!);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async create360Cycle(req: Request, res: Response) {
    try {
      const data = await FeedbackService.create360Cycle(req.orgScope!, viewer(req), req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async open360Cycle(req: Request, res: Response) {
    try {
      const data = await FeedbackService.open360Cycle(req.orgScope!, viewer(req), String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async close360Cycle(req: Request, res: Response) {
    try {
      const data = await FeedbackService.close360Cycle(req.orgScope!, viewer(req), String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async add360Assignments(req: Request, res: Response) {
    try {
      const data = await FeedbackService.add360Assignments(req.orgScope!, viewer(req), String(req.params.id), req.body || {});
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async my360Assignments(req: Request, res: Response) {
    try {
      const data = await FeedbackService.my360Assignments(req.orgScope!, viewer(req));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async submit360Response(req: Request, res: Response) {
    try {
      const data = await FeedbackService.submit360Response(
        req.orgScope!,
        viewer(req),
        String(req.params.id),
        req.body || {}
      );
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async cycle360Summary(req: Request, res: Response) {
    try {
      const data = await FeedbackService.cycle360Summary(req.orgScope!, viewer(req), String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async seedDemo(req: Request, res: Response) {
    try {
      const tenantId = req.orgScope?.tenantId;
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await FeedbackService.seedDemo(tenantId, viewer(req).id);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
}
