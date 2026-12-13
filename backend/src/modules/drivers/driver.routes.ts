import { Router } from 'express';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { validateBody } from '../../middleware/validateRequest';
import { type DriverController } from './driver.controller';
import {
  adminRejectDriverBodySchema,
  adminSuspendDriverBodySchema,
  registerDriverBodySchema,
  resubmitKycBodySchema,
  updateDriverAvailabilityBodySchema,
  updateDriverNameBodySchema,
} from './driver.validators';

export function createAppDriversRouter(
  controller: DriverController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.post(
    '/register',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(registerDriverBodySchema),
    controller.registerDriver,
  );

  router.get(
    '/me',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.getMyProfile,
  );

  router.patch(
    '/me',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(updateDriverNameBodySchema),
    controller.updateMyDisplayName,
  );

  router.patch(
    '/me/availability',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(updateDriverAvailabilityBodySchema),
    controller.updateMyAvailability,
  );

  router.post(
    '/kyc/documents',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.uploadKycDocument,
  );

  router.get(
    '/kyc/status',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.getMyKycStatus,
  );

  router.post(
    '/kyc/resubmit',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(resubmitKycBodySchema),
    controller.resubmitKyc,
  );

  return router;
}

export function createAdminDriversRouter(
  controller: DriverController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.use(
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
  );

  router.get('/', controller.adminListDrivers);
  router.get('/:driverId', controller.adminGetDriverDetails);

  router.get(
    '/:driverId/kyc/documents/:documentType',
    middleware.requireRecentStepUp,
    controller.adminGetSignedKycDocument,
  );

  router.post(
    '/:driverId/approve',
    middleware.requireRecentStepUp,
    controller.adminApproveDriver,
  );

  router.post(
    '/:driverId/reject',
    middleware.requireRecentStepUp,
    validateBody(adminRejectDriverBodySchema),
    controller.adminRejectDriver,
  );

  router.post(
    '/:driverId/suspend',
    middleware.requireRecentStepUp,
    validateBody(adminSuspendDriverBodySchema),
    controller.adminSuspendDriver,
  );

  router.post(
    '/:driverId/reactivate',
    middleware.requireRecentStepUp,
    controller.adminReactivateDriver,
  );

  return router;
}

