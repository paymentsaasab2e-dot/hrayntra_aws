import { Router } from 'express';
import { TutorialController } from './tutorial.controller';
import { authMiddleware } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

router.get('/progress', TutorialController.getProgress);
router.put('/progress', TutorialController.saveProgress);
router.post('/verify/:stepId', TutorialController.verifyStep);
router.post('/reset', TutorialController.resetProgress);

export default router;
