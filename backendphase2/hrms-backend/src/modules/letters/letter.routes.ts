import { Router } from 'express';
import { LetterController } from './letter.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { orgScopeMiddleware } from '../../shared/middleware/org-scope';

const router = Router();

router.use(authMiddleware, orgScopeMiddleware);

// Everyone: own letters
router.get('/mine', LetterController.listMine);

// HR / Admin: authoring & issuing
router.get('/catalog', authorize(['ADMIN', 'HR']), LetterController.catalog);
router.get('/templates', authorize(['ADMIN', 'HR']), LetterController.listTemplates);
router.post('/templates/seed-standards', authorize(['ADMIN', 'HR']), LetterController.seedTemplates);
router.post('/templates/:id/reset-default', authorize(['ADMIN', 'HR']), LetterController.resetTemplate);
router.post('/templates', authorize(['ADMIN', 'HR']), LetterController.saveTemplate);
router.put('/templates/:id', authorize(['ADMIN', 'HR']), LetterController.saveTemplate);
router.post('/preview', authorize(['ADMIN', 'HR']), LetterController.preview);
router.post('/issue', authorize(['ADMIN', 'HR']), LetterController.issue);
router.get('/issued', authorize(['ADMIN', 'HR']), LetterController.listIssued);
router.post('/issued/:id/send-email', authorize(['ADMIN', 'HR']), LetterController.resendEmail);

// Owner or HR (checked in service)
router.get('/issued/:id', LetterController.getIssued);

export default router;
