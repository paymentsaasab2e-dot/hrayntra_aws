import { Router } from 'express';
import multer from 'multer';
import { OnboardingController } from './onboarding.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';
import { createDocumentFileFilter, MAX_DOCUMENT_UPLOAD_BYTES } from '../../shared/storage/upload-paths';

const router = Router();
const offerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_UPLOAD_BYTES },
  fileFilter: createDocumentFileFilter(),
});

router.use(authMiddleware);

router.get('/', OnboardingController.getAll);
router.get('/placement-candidates', OnboardingController.getPlacementCandidates);
router.get('/:id', OnboardingController.getById);

// HR/Admin only
router.post(
  '/parse-offer-letter',
  authorize(['ADMIN', 'HR']),
  offerUpload.single('file'),
  OnboardingController.parseOfferLetter
);
router.post('/bulk', authorize(['ADMIN', 'HR']), OnboardingController.bulkCreate);
router.post('/', authorize(['ADMIN', 'HR']), OnboardingController.create);
router.post('/:id/complete', authorize(['ADMIN', 'HR']), OnboardingController.complete);
router.put('/:id', authorize(['ADMIN', 'HR']), OnboardingController.update);
router.patch('/:id/task', authorize(['ADMIN', 'HR']), OnboardingController.updateTask);
router.delete('/:id', authorize(['ADMIN', 'HR']), OnboardingController.delete);

export default router;
