import { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { DocumentService } from './document.service';
import { removeUploadedFileByUrl, resolveSafeUploadedFile } from '../../shared/storage/upload-paths';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export class DocumentController {
  static async getAll(req: Request, res: Response) {
    try {
      const filters: any = {};
      if (req.query.category) filters.category = req.query.category;
      if (req.query.employeeId) filters.employeeId = req.query.employeeId;
      if (req.query.status) filters.status = req.query.status;
      const docs = await DocumentService.getAll(req.orgScope!, filters);
      res.status(200).json({ success: true, data: docs });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getById(req: Request, res: Response) {
    try {
      const doc = await DocumentService.getById(req.orgScope!, String(req.params.id));
      if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });
      res.status(200).json({ success: true, data: doc });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async upload(req: Request, res: Response) {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ success: false, message: 'Please attach a file to upload' });
      }
      const user = (req as any).user;
      const uploadedBy = user?.displayName || user?.email || user?.id || 'SYSTEM';
      const tenantId = req.orgScope?.tenantId || 'default';

      let tags: string[] = [];
      if (typeof req.body.tags === 'string' && req.body.tags.trim()) {
        try {
          const parsed = JSON.parse(req.body.tags);
          tags = Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
        } catch {
          tags = req.body.tags.split(',').map((t: string) => t.trim()).filter(Boolean);
        }
      } else if (Array.isArray(req.body.tags)) {
        tags = req.body.tags.map(String).filter(Boolean);
      }

      const ext = path.extname(file.originalname).replace(/^\./, '').toUpperCase() || 'FILE';
      const doc = await DocumentService.create(req.orgScope!, {
        name: String(req.body.name || file.originalname.replace(/\.[^.]+$/, '')).trim(),
        type: String(req.body.type || ext.slice(0, 12)).trim(),
        category: String(req.body.category || 'Employee').trim(),
        employeeId: req.body.employeeId ? String(req.body.employeeId).trim() : null,
        uploadedBy,
        size: formatBytes(file.size),
        url: `/api/hrms/uploads/documents/${tenantId}/${file.filename}`,
        tags,
      });

      res.status(201).json({ success: true, data: doc });
    } catch (error: any) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlink(req.file.path, () => {});
      }
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async replace(req: Request, res: Response) {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ success: false, message: 'Please attach a replacement file' });
      }
      const id = String(req.params.id);
      const existing = await DocumentService.getById(req.orgScope!, id);
      if (!existing) {
        if (file.path && fs.existsSync(file.path)) fs.unlink(file.path, () => {});
        return res.status(404).json({ success: false, message: 'Document not found' });
      }
      const tenantId = req.orgScope?.tenantId || 'default';
      const user = (req as any).user;
      const uploadedBy = user?.displayName || user?.email || user?.id || existing.uploadedBy;
      const ext = path.extname(file.originalname).replace(/^\./, '').toUpperCase() || 'FILE';
      const newUrl = `/api/hrms/uploads/documents/${tenantId}/${file.filename}`;

      const oldUrl = existing.url;
      const updated = await DocumentService.update(req.orgScope!, id, {
        name: req.body?.name ? String(req.body.name).trim() : existing.name,
        type: req.body?.type ? String(req.body.type).trim() : ext.slice(0, 12),
        size: formatBytes(file.size),
        url: newUrl,
        uploadedBy,
        uploadedAt: new Date(),
      });

      if (oldUrl && oldUrl !== newUrl) {
        removeUploadedFileByUrl('documents', oldUrl);
      }

      return res.status(200).json({ success: true, data: updated, message: 'Document file replaced successfully' });
    } catch (error: any) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlink(req.file.path, () => {});
      }
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  static async download(req: Request, res: Response) {
    try {
      const doc = await DocumentService.getById(req.orgScope!, String(req.params.id));
      if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

      const rawUrl = String(doc.url || '').trim();
      const match = rawUrl.match(/\/uploads\/documents\/([^/]+)\/([^/?#]+)$/);
      if (!match) {
        return res.status(404).json({
          success: false,
          message: 'No file binary is attached to this older document. Please replace or re-upload it.',
        });
      }

      const filePath = resolveSafeUploadedFile('documents', match[1], match[2]);
      if (!filePath) {
        return res.status(404).json({
          success: false,
          message: 'Uploaded file could not be found on the server. Please replace or re-upload it.',
        });
      }

      const ext = path.extname(filePath);
      const safeDownloadName = `${String(doc.name || 'document').replace(/[^a-zA-Z0-9._ -]/g, '_')}${ext && !String(doc.name || '').toLowerCase().endsWith(ext.toLowerCase()) ? ext : ''}`;
      if (req.query.inline === '1') {
        res.setHeader('Content-Disposition', `inline; filename="${safeDownloadName}"`);
        return res.sendFile(filePath);
      }
      return res.download(filePath, safeDownloadName);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async create(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      const uploadedBy = user?.displayName || user?.email || user?.id || 'SYSTEM';
      const doc = await DocumentService.create(req.orgScope!, { ...req.body, uploadedBy });
      res.status(201).json({ success: true, data: doc });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async update(req: Request, res: Response) {
    try {
      const doc = await DocumentService.update(req.orgScope!, String(req.params.id), req.body);
      res.status(200).json({ success: true, data: doc });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async archive(req: Request, res: Response) {
    try {
      const doc = await DocumentService.archive(req.orgScope!, String(req.params.id));
      res.status(200).json({ success: true, data: doc, message: 'Document archived' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  }

  static async delete(req: Request, res: Response) {
    try {
      await DocumentService.delete(req.orgScope!, String(req.params.id));
      res.status(200).json({ success: true, message: 'Document deleted' });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
}
