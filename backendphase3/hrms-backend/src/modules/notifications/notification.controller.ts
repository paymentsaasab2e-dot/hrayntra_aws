import { Request, Response } from 'express';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import { NotificationService } from './notification.service';
import { NOTIFICATION_EVENTS } from './notification-events';

export class NotificationController {
  static async list(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await NotificationService.listForUser(user.id, {
        unreadOnly: req.query.unread === 'true',
        limit: req.query.limit ? parseInt(String(req.query.limit), 10) : undefined,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async markRead(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await NotificationService.markRead(user.id, String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async markAllRead(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await NotificationService.markAllRead(user.id);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async events(_req: Request, res: Response) {
    res.json({ success: true, data: NOTIFICATION_EVENTS });
  }

  static async getSettings(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await NotificationService.getTenantSettings(tenantId);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async updateSettings(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      if (!tenantId) return res.status(400).json({ success: false, message: 'Tenant context required' });
      const data = await NotificationService.updateTenantSettings(tenantId, user.id, req.body || {});
      res.json({ success: true, data, message: 'Notification settings saved' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async getMyPreferences(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      const data = await NotificationService.getUserPreferences(user.id, tenantId);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async updateMyPreferences(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const tenantId = await resolveTenantId(user);
      const data = await NotificationService.updateUserPreferences(user.id, tenantId, req.body || {});
      res.json({ success: true, data, message: 'Preferences saved' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
}
