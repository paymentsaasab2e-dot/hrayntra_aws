import { Router } from 'express';
import { PerformanceController } from './performance.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

const HR = authorize(['ADMIN', 'HR']);

// Static paths must come before '/:id'
router.get('/config', PerformanceController.getConfig);
router.get('/my', PerformanceController.getMyReviews);
router.get('/analytics', authorize(['ADMIN', 'HR', 'MANAGER']), PerformanceController.getAnalytics);
router.post('/compute', authorize(['ADMIN', 'HR', 'MANAGER']), PerformanceController.compute);

// Goals / KRAs (access rules are enforced in the service: owner / reporting manager / HR)
router.get('/goals/team', PerformanceController.listGoalTeam);
router.get('/goals/sheet', PerformanceController.getGoalSheet);
router.post('/goals/sheets/:id/goals', PerformanceController.addGoal);
router.get('/goals/sheets/:id/tasks', PerformanceController.linkableTasks);
router.post('/goals/sheets/:id/submit', PerformanceController.submitSheet);
router.post('/goals/sheets/:id/approve', PerformanceController.approveSheet);
router.post('/goals/sheets/:id/request-changes', PerformanceController.requestSheetChanges);
router.put('/goals/:id/tasks', PerformanceController.setGoalTasks);
router.put('/goals/:id', PerformanceController.updateGoal);
router.delete('/goals/:id', PerformanceController.deleteGoal);

// Competency / value library and review templates (HR)
router.get('/library', HR, PerformanceController.listLibrary);
router.post('/library/seed', HR, PerformanceController.seedLibrary);
router.post('/library', HR, PerformanceController.saveLibraryItem);
router.put('/library/:id', HR, PerformanceController.saveLibraryItem);
router.delete('/library/:id', HR, PerformanceController.deleteLibraryItem);
router.get('/templates', HR, PerformanceController.listTemplates);
router.post('/templates', HR, PerformanceController.saveTemplate);
router.put('/templates/:id', HR, PerformanceController.saveTemplate);
router.post('/templates/:id/default', HR, PerformanceController.setDefaultTemplate);
router.delete('/templates/:id', HR, PerformanceController.deleteTemplate);

// Review cycles (HR only for changes)
router.get('/cycles', PerformanceController.listCycles);
router.post('/cycles', HR, PerformanceController.createCycle);
router.put('/cycles/:id', HR, PerformanceController.updateCycle);
router.delete('/cycles/:id', HR, PerformanceController.deleteCycle);
router.post('/cycles/:id/open-goals', HR, PerformanceController.openGoals);
router.post('/cycles/:id/start', HR, PerformanceController.startCycle);
router.get('/cycles/:id/summary', HR, PerformanceController.cycleSummary);
router.post('/cycles/:id/remind', HR, PerformanceController.remindCycle);
router.post('/cycles/:id/publish', HR, PerformanceController.publishCycle);
router.post('/cycles/:id/close', HR, PerformanceController.closeCycle);

router.get('/', PerformanceController.getAll);
router.get('/:id', PerformanceController.getById);

// Review steps: who may act is enforced in the service (owner / reporting manager / reviewer / HR)
router.patch('/:id/self-review', PerformanceController.submitSelfReview);
router.patch('/:id/manager-review', PerformanceController.submitManagerReview);
router.patch('/:id/reviewer-review', PerformanceController.submitReviewerReview);
router.post('/:id/acknowledge', PerformanceController.acknowledge);
router.post('/:id/skip-stage', HR, PerformanceController.skipStage);
router.post('/:id/calibrate', HR, PerformanceController.calibrate);

router.post('/', authorize(['ADMIN', 'HR', 'MANAGER']), PerformanceController.create);
router.put('/:id', authorize(['ADMIN', 'HR', 'MANAGER']), PerformanceController.update);
router.post('/:id/refresh', authorize(['ADMIN', 'HR', 'MANAGER']), PerformanceController.refresh);
router.delete('/:id', HR, PerformanceController.delete);

export default router;
