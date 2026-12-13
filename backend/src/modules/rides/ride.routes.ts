import { Router } from 'express';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { validateBody } from '../../middleware/validateRequest';
import { type RideController } from './ride.controller';
import {
  acceptRideBodySchema,
  cancelRideBodySchema,
  createRideBodySchema,
  submitRideRatingBodySchema,
  updateDriverLocationBodySchema,
  verifyArrivalCodeBodySchema,
} from './ride.validators';

export function createAppRidesRouter(
  controller: RideController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.post(
    '/',
    middleware.requireAuth,
    middleware.requireRole('customer'),
    validateBody(createRideBodySchema),
    controller.createRide,
  );

  router.get(
    '/',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.listMyRides,
  );

  router.get(
    '/active',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.getActiveRide,
  );

  router.get(
    '/:rideId',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    controller.getRideById,
  );

  router.post(
    '/:rideId/cancel',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(cancelRideBodySchema),
    controller.cancelRide,
  );

  router.post(
    '/:rideId/accept',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(acceptRideBodySchema),
    controller.acceptRide,
  );

  router.post(
    '/:rideId/decline',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.declineRide,
  );

  router.post(
    '/:rideId/arrived',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.markArrived,
  );

  router.post(
    '/:rideId/verify-arrival-code',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(verifyArrivalCodeBodySchema),
    controller.verifyArrivalCode,
  );

  router.post(
    '/:rideId/start',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.startRide,
  );

  router.post(
    '/:rideId/complete',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.completeRide,
  );

  router.post(
    '/:rideId/rating',
    middleware.requireAuth,
    middleware.requireRole('customer'),
    validateBody(submitRideRatingBodySchema),
    controller.submitRating,
  );

  return router;
}

export function createDriverDispatchRouter(
  controller: RideController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.get(
    '/me/ride-requests',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    controller.getDriverRideRequests,
  );

  router.patch(
    '/me/location',
    middleware.requireAuth,
    middleware.requireRole('driver'),
    validateBody(updateDriverLocationBodySchema),
    controller.updateDriverLocation,
  );

  return router;
}

