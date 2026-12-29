import { Router } from 'express';
import { DemoDataController } from './demo-data.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';

const router = Router();

router.use(authMiddleware);

router.post(
  '/clear',
  authorize(['ADMIN', 'HR', 'SUPERADMIN', 'PLATFORM_OWNER']),
  DemoDataController.clear
);

router.post(
  '/load-cameroon',
  authorize(['ADMIN', 'HR', 'SUPERADMIN', 'PLATFORM_OWNER']),
  DemoDataController.loadCameroon
);

export default router;
