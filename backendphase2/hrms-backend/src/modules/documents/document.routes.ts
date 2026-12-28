import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { DocumentController } from './document.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';
import { requireTenantId } from '../../shared/tenant/tenant-scope';

const router = Router();

export const DOCUMENTS_UPLOAD_ROOT = path.join(__dirname, '..', '..', '..', 'uploads', 'documents');

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const tenantId = req.orgScope ? requireTenantId(req.orgScope) : 'default';
      const dir = path.join(DOCUMENTS_UPLOAD_ROOT, tenantId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    } catch (err: any) {
      cb(err, DOCUMENTS_UPLOAD_ROOT);
    }
  },
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.use(authMiddleware, orgScopeMiddleware);

router.get('/', DocumentController.getAll);
router.post('/upload', upload.single('file'), DocumentController.upload);
router.get('/:id/download', DocumentController.download);
router.get('/:id', DocumentController.getById);
router.post('/', DocumentController.create);
router.put('/:id', DocumentController.update);
router.patch('/:id/archive', DocumentController.archive);
router.delete('/:id', authorize(['ADMIN', 'HR']), DocumentController.delete);

export default router;
