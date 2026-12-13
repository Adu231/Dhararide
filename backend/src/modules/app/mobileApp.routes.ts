import { Router } from 'express';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { validateBody } from '../../middleware/validateRequest';
import { type MobileAppController } from './mobileApp.controller';
import {
  fcmTokenBodySchema,
  submitComplaintBodySchema,
  updateNotificationSettingsBodySchema,
} from './mobileApp.validators';

export function createAppComplaintsRouter(
  controller: MobileAppController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.post(
    '/',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(submitComplaintBodySchema),
    controller.submitComplaint,
  );

  router.get(
    '/',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.listMyComplaints,
  );

  return router;
}

export function createAppNotificationsRouter(
  controller: MobileAppController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.get(
    '/',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.listMyNotifications,
  );

  router.get(
    '/unread-count',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.getUnreadCount,
  );

  router.get(
    '/settings',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.getNotificationSettings,
  );

  router.put(
    '/settings',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(updateNotificationSettingsBodySchema),
    controller.updateNotificationSettings,
  );

  router.patch(
    '/read-all',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.markAllNotificationsRead,
  );

  router.post(
    '/fcm/register',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(fcmTokenBodySchema),
    controller.fcmUnconfigured,
  );

  router.delete(
    '/fcm/unregister',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.fcmUnconfigured,
  );

  router.patch(
    '/:notificationId/read',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.markNotificationRead,
  );

  return router;
}

export function createAppConfigRouter(controller: MobileAppController): Router {
  const router = Router();
  router.get('/app-update', controller.getPublicAppUpdateConfig);
  return router;
}

