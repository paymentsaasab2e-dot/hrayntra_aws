import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import type { FileFilterCallback } from 'multer';

export type UploadBucket = 'documents' | 'policies' | 'country-packs' | 'letters' | 'misc';

/**
 * Single source of truth for HRMS uploaded files.
 * Uses HRMS_UPLOAD_ROOT when set (recommended for Docker volumes), otherwise
 * resolves to <hrms-backend>/uploads regardless of process.cwd() when mounted
 * in-process inside backendphase2.
 */
export function getHrmsUploadRoot(): string {
  const configured = String(process.env.HRMS_UPLOAD_ROOT || '').trim();
  if (configured) return path.resolve(configured);
  return path.resolve(__dirname, '..', '..', '..', 'uploads');
}

export function getBucketUploadRoot(bucket: UploadBucket): string {
  return path.join(getHrmsUploadRoot(), bucket);
}

export function sanitizeSegment(value: string, fallback = 'default'): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || fallback;
}

export function sanitizeFilename(originalName: string): string {
  const base = path.basename(String(originalName || 'file'));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || 'file';
}

export function getTenantUploadDir(bucket: UploadBucket, tenantId?: string | null): string {
  const dir = path.join(getBucketUploadRoot(bucket), sanitizeSegment(String(tenantId || 'default')));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resolve a stored `/uploads/<bucket>/<tenantId>/<filename>` path safely,
 * falling back to legacy `process.cwd()/uploads/<bucket>/...` so previously
 * uploaded policy/country-pack files remain readable after unifying roots.
 */
export function resolveSafeUploadedFile(
  bucket: UploadBucket,
  tenantId: string,
  filename: string
): string | null {
  const safeTenant = sanitizeSegment(tenantId);
  const safeName = path.basename(filename);

  const primaryRoot = path.resolve(getBucketUploadRoot(bucket));
  const primaryPath = path.resolve(primaryRoot, safeTenant, safeName);
  if (primaryPath.startsWith(primaryRoot + path.sep) && fs.existsSync(primaryPath)) {
    return primaryPath;
  }

  // Fallback for legacy files written under backendphase2/uploads/*
  const legacyRoot = path.resolve(process.cwd(), 'uploads', bucket);
  const legacyPath = path.resolve(legacyRoot, safeTenant, safeName);
  if (legacyPath.startsWith(legacyRoot + path.sep) && fs.existsSync(legacyPath)) {
    return legacyPath;
  }

  return null;
}

export function removeUploadedFileByUrl(bucket: UploadBucket, rawUrl?: string | null): void {
  const url = String(rawUrl || '').trim();
  const re = new RegExp(`/uploads/${bucket}/([^/]+)/([^/?#]+)$`);
  const match = url.match(re);
  if (!match) return;
  const resolved = resolveSafeUploadedFile(bucket, match[1], match[2]);
  if (resolved) {
    fs.unlink(resolved, () => {});
  }
}

export const DOCUMENT_ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
]);

export const DOCUMENT_ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
  'application/octet-stream', // fallback when browser omits mime; extension still checked
]);

export const MAX_DOCUMENT_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function createDocumentFileFilter() {
  return (_req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (DOCUMENT_ALLOWED_EXTENSIONS.has(ext) && (!mime || DOCUMENT_ALLOWED_MIMES.has(mime))) {
      cb(null, true);
      return;
    }
    cb(
      new Error(
        `Unsupported file type (${ext || mime || 'unknown'}). Allowed: PDF, JPG, JPEG, PNG, WEBP, GIF, DOC, DOCX, XLS, XLSX, CSV, TXT.`
      )
    );
  };
}
