import { Router } from 'express';
import { DemoDataController } from './demo-data.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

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
