import { Router } from 'express';
import { NotificationController } from './notification.controller';
import { authMiddleware, authorize } from '../../shared/middleware/auth';

const router = Router();

router.use(authMiddleware);

// Inbox (current user)
router.get('/', NotificationController.list);
router.post('/read-all', NotificationController.markAllRead);
router.post('/:id/read', NotificationController.markRead);

// Event catalog + per-user preferences
router.get('/events', NotificationController.events);
router.get('/preferences/me', NotificationController.getMyPreferences);
router.put('/preferences/me', NotificationController.updateMyPreferences);

// Tenant-level email / in-app switches (HR / Admin)
router.get('/settings', authorize(['ADMIN', 'HR', 'PLATFORM_OWNER']), NotificationController.getSettings);
router.put('/settings', authorize(['ADMIN', 'HR', 'PLATFORM_OWNER']), NotificationController.updateSettings);

export default router;
