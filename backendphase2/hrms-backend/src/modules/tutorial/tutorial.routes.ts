import { Router } from 'express';
import { TutorialController } from './tutorial.controller';
import { authMiddleware } from '../../shared/middleware/auth';

const router = Router();

router.use(authMiddleware);

router.get('/progress', TutorialController.getProgress);
router.put('/progress', TutorialController.saveProgress);
router.post('/verify/:stepId', TutorialController.verifyStep);
router.post('/reset', TutorialController.resetProgress);

export default router;
