import { Router } from 'express';
import { AnalyticsController } from './analytics.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

router.get('/home-pulse', AnalyticsController.homePulse);
router.get(
  '/people',
  authorize(['ADMIN', 'HR', 'MANAGER']),
  AnalyticsController.peopleDashboard
);

export default router;
