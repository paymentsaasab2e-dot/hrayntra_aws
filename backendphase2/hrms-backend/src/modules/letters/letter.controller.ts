import { Request, Response } from 'express';
import prisma from '../../shared/prisma';
import { LetterService } from './letter.service';

const HR_ROLES = ['ADMIN', 'HR', 'PLATFORM_OWNER'];

export class LetterController {
  static async catalog(req: Request, res: Response) {
    try {
      const data = await LetterService.getCatalog(req.orgScope!);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listTemplates(req: Request, res: Response) {
    try {
      const data = await LetterService.listTemplates(req.orgScope!);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async seedTemplates(req: Request, res: Response) {
    try {
      const data = await LetterService.seedDefaultTemplates(req.orgScope!);
      res.json({ success: true, data, message: `Added ${data.added} standard letter template(s)` });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async resetTemplate(req: Request, res: Response) {
    try {
      const data = await LetterService.resetTemplateToDefault(req.orgScope!, String(req.params.id));
      res.json({ success: true, data, message: 'Template restored to system default' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async saveTemplate(req: Request, res: Response) {
    try {
      const scope = req.orgScope!;
      const tenantId = scope.tenantId;
      if (!tenantId) throw new Error('Tenant context required');
      const body = req.body || {};
      const config = LetterService.validateConfig(body.config);
      const name = String(body.name || '').trim();
      const code = String(body.code || '').toUpperCase().trim().replace(/[^A-Z0-9_-]/g, '-');
      if (!name) throw new Error('Template name is required');

      const id = req.params.id ? String(req.params.id) : null;
      if (id) {
        const existing = await prisma.hrTemplate.findFirst({ where: { id, tenantId, type: 'LETTER' } });
        if (!existing) throw new Error('Letter template not found');
        const updated = await prisma.hrTemplate.update({
          where: { id },
          data: {
            name,
            description: body.description ?? existing.description,
            isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
            config: config as any,
          },
        });
        return res.json({ success: true, data: updated });
      }

      if (!code) throw new Error('Template code is required');
      const dup = await prisma.hrTemplate.findFirst({ where: { tenantId, type: 'LETTER', code } });
      if (dup) throw new Error(`A letter template with code "${code}" already exists`);
      const created = await prisma.hrTemplate.create({
        data: {
          tenantId,
          type: 'LETTER',
          name,
          code,
          description: body.description || null,
          isDefault: false,
          config: config as any,
        },
      });
      res.status(201).json({ success: true, data: created });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async preview(req: Request, res: Response) {
    try {
      const data = await LetterService.preview(req.orgScope!, req.body || {});
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async issue(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const dbUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { id: true, displayName: true, email: true },
      });
      const data = await LetterService.issue(
        req.orgScope!,
        { id: user.id, displayName: dbUser?.displayName, email: dbUser?.email },
        req.body || {}
      );
      res.status(201).json({ success: true, data, message: 'Letter issued' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message, missing: error.missing });
    }
  }

  static async listIssued(req: Request, res: Response) {
    try {
      const data = await LetterService.listIssued(req.orgScope!, {
        employeeId: req.query.employeeId as string | undefined,
        letterType: req.query.letterType as string | undefined,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async listMine(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await LetterService.listMine(req.orgScope!, user.employeeId);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async getIssued(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const data = await LetterService.getIssued(req.orgScope!, String(req.params.id), {
        isHr: HR_ROLES.includes(user.role),
        employeeId: user.employeeId,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(404).json({ success: false, message: error.message });
    }
  }

  static async resendEmail(req: Request, res: Response) {
    try {
      const data = await LetterService.resendEmail(req.orgScope!, String(req.params.id));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }
}
