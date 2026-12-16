import { Router } from 'express';
import { TimesheetController } from './timesheet.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

router.get('/utilisation', TimesheetController.utilisation);
router.get('/utilization', TimesheetController.utilisation);
router.post('/demo/seed', authorize(['ADMIN', 'HR']), TimesheetController.seedDemo);
router.get('/', TimesheetController.list);
router.post('/submit', TimesheetController.submit);
router.post('/review-bulk', authorize(['ADMIN', 'HR', 'MANAGER']), TimesheetController.reviewBulk);
router.post('/', TimesheetController.create);
router.post('/:id/review', authorize(['ADMIN', 'HR', 'MANAGER']), TimesheetController.review);
router.put('/:id', TimesheetController.update);
router.delete('/:id', TimesheetController.remove);

export default router;
