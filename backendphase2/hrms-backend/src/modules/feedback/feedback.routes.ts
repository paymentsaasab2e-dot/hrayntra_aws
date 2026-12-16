import { Router } from 'express';
import { FeedbackController } from './feedback.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

// Continuous feed: kudos / peer / notes
router.post('/demo/seed', authorize(['ADMIN', 'HR']), FeedbackController.seedDemo);
router.get('/feed', FeedbackController.listFeed);
router.post('/feed', FeedbackController.createFeedItem);

// 1:1 meetings
router.get('/one-on-ones', FeedbackController.listOneOnOnes);
router.post('/one-on-ones', authorize(['ADMIN', 'HR', 'MANAGER']), FeedbackController.scheduleOneOnOne);
router.patch('/one-on-ones/:id', FeedbackController.updateOneOnOne);

// 360 / multi-rater
router.get('/360/cycles', authorize(['ADMIN', 'HR', 'MANAGER']), FeedbackController.list360Cycles);
router.post('/360/cycles', authorize(['ADMIN', 'HR']), FeedbackController.create360Cycle);
router.post('/360/cycles/:id/open', authorize(['ADMIN', 'HR']), FeedbackController.open360Cycle);
router.post('/360/cycles/:id/close', authorize(['ADMIN', 'HR']), FeedbackController.close360Cycle);
router.post('/360/cycles/:id/assignments', authorize(['ADMIN', 'HR', 'MANAGER']), FeedbackController.add360Assignments);
router.get('/360/cycles/:id/summary', authorize(['ADMIN', 'HR', 'MANAGER']), FeedbackController.cycle360Summary);
router.get('/360/mine', FeedbackController.my360Assignments);
router.post('/360/assignments/:id/submit', FeedbackController.submit360Response);

export default router;
