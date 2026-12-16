import { Router } from 'express';
import { AuthController } from './auth.controller';
import { authMiddleware } from '../../shared/middleware/auth';

const router = Router();

router.post('/login', AuthController.login);
router.post('/register', AuthController.register);
router.post('/phase2-bridge', AuthController.phase2Bridge);
router.get('/profile', authMiddleware, AuthController.getProfile);

export default router;
