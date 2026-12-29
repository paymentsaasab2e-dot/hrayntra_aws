import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { DocumentController } from './document.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';
import { requireTenantId } from '../../shared/tenant/tenant-scope';
import {
  MAX_DOCUMENT_UPLOAD_BYTES,
  createDocumentFileFilter,
  getBucketUploadRoot,
  getTenantUploadDir,
  sanitizeFilename,
} from '../../shared/storage/upload-paths';

const router = Router();

export const DOCUMENTS_UPLOAD_ROOT = getBucketUploadRoot('documents');

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const tenantId = req.orgScope ? requireTenantId(req.orgScope) : 'default';
      cb(null, getTenantUploadDir('documents', tenantId));
    } catch (err: any) {
      cb(err, DOCUMENTS_UPLOAD_ROOT);
    }
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${sanitizeFilename(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_DOCUMENT_UPLOAD_BYTES },
  fileFilter: createDocumentFileFilter(),
});

function handleSingleUpload(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: any) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, message: 'File size exceeds the 10 MB limit.' });
    }
    return res.status(400).json({ success: false, message: err.message || 'Invalid file upload' });
  });
}

router.use(authMiddleware, orgScopeMiddleware);

router.get('/', DocumentController.getAll);
router.post('/upload', handleSingleUpload, DocumentController.upload);
router.post('/:id/replace', handleSingleUpload, DocumentController.replace);
router.get('/:id/download', DocumentController.download);
router.get('/:id', DocumentController.getById);
router.post('/', DocumentController.create);
router.put('/:id', DocumentController.update);
router.patch('/:id/archive', DocumentController.archive);
router.delete('/:id', authorize(['ADMIN', 'HR']), DocumentController.delete);

export default router;
