import { Router } from 'express';
import multer from 'multer';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { PolicyController } from './policy.controller';
import { resolveTenantId } from '../../shared/tenant/resolve-tenant';
import {
  getBucketUploadRoot,
  getTenantUploadDir,
  sanitizeFilename,
} from '../../shared/storage/upload-paths';

const router = Router();

const uploadRoot = getBucketUploadRoot('policies');

const storage = multer.diskStorage({
  destination: async (req, _file, cb) => {
    try {
      const user = (req as any).user;
      const tenantId = (await resolveTenantId(user)) || 'default';
      cb(null, getTenantUploadDir('policies', tenantId));
    } catch (err: any) {
      cb(err, uploadRoot);
    }
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${sanitizeFilename(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'];
    if (allowed.includes(file.mimetype) || file.originalname.endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, Word, or text files are allowed'));
    }
  },
});

router.use(authMiddleware);

router.get('/active', PolicyController.getActive);
router.get('/my', PolicyController.listMine);
router.patch('/active', authorize(['ADMIN', 'HR']), PolicyController.updateActive);
router.get('/regions', authorize(['ADMIN', 'HR']), PolicyController.listRegions);
router.get('/packs', authorize(['ADMIN', 'HR']), PolicyController.listPacks);
router.get('/regulations', authorize(['ADMIN', 'HR']), PolicyController.listRegulations);
router.post('/packs/apply', authorize(['ADMIN', 'HR']), PolicyController.applyPack);
router.post('/intentional', authorize(['ADMIN', 'HR']), PolicyController.createIntentional);
router.get('/', authorize(['ADMIN', 'HR']), PolicyController.list);
router.post('/upload', authorize(['ADMIN', 'HR']), upload.single('file'), PolicyController.upload);
router.post('/', authorize(['ADMIN', 'HR']), PolicyController.createManual);
router.get('/:id', authorize(['ADMIN', 'HR']), PolicyController.getById);
router.patch('/:id/rules', authorize(['ADMIN', 'HR']), PolicyController.updateRules);
router.post('/:id/publish', authorize(['ADMIN', 'HR']), PolicyController.publish);
router.post('/:id/duplicate', authorize(['ADMIN', 'HR']), PolicyController.duplicate);
router.post('/:id/assign', authorize(['ADMIN', 'HR']), PolicyController.assign);
router.delete('/:id', authorize(['ADMIN', 'HR']), PolicyController.remove);
router.post('/versions/:versionId/acknowledge', PolicyController.acknowledge);

export default router;
