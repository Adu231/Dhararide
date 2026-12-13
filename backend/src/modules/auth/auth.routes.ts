import { Router } from 'express';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { validateBody } from '../../middleware/validateRequest';
import { type AuthController } from './auth.controller';
import {
  adminLoginStep1BodySchema,
  adminResendOtpBodySchema,
  adminStepUpRequestBodySchema,
  adminStepUpVerifyBodySchema,
  adminVerifyOtpBodySchema,
  logoutBodySchema,
  refreshTokenBodySchema,
  registerCustomerBodySchema,
  sendOtpBodySchema,
  updateAppProfileBodySchema,
  verifyAppOtpBodySchema,
} from './auth.validators';

export function createAppAuthRouter(
  controller: AuthController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.post('/otp/send', validateBody(sendOtpBodySchema), controller.sendAppOtp);
  router.post('/otp/verify', validateBody(verifyAppOtpBodySchema), controller.verifyAppOtp);
  router.post(
    '/customer/register',
    validateBody(registerCustomerBodySchema),
    controller.registerCustomer,
  );
  router.post('/refresh', validateBody(refreshTokenBodySchema), controller.refreshTokens);

  router.post(
    '/logout',
    middleware.optionalAuth,
    validateBody(logoutBodySchema),
    controller.logout,
  );
  router.post('/logout-all', middleware.requireAuth, controller.logoutAll);

  router.get(
    '/me',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver', 'admin'),
    controller.getAppMe,
  );

  router.patch(
    '/me',
    middleware.requireAuth,
    middleware.requireRole('customer', 'driver'),
    validateBody(updateAppProfileBodySchema),
    controller.updateAppMe,
  );

  return router;
}

export function createAdminAuthRouter(
  controller: AuthController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.post('/login', controller.adminDirectLoginRejected);
  router.post(
    '/login-step1',
    validateBody(adminLoginStep1BodySchema),
    controller.adminLoginStep1,
  );
  router.post(
    '/verify-otp',
    validateBody(adminVerifyOtpBodySchema),
    controller.adminVerifyOtp,
  );
  router.post(
    '/resend-otp',
    validateBody(adminResendOtpBodySchema),
    controller.adminResendOtp,
  );

  router.get(
    '/me',
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
    controller.getAdminMe,
  );

  router.post(
    '/step-up/request',
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
    validateBody(adminStepUpRequestBodySchema),
    controller.adminRequestStepUp,
  );

  router.post(
    '/step-up/verify',
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
    validateBody(adminStepUpVerifyBodySchema),
    controller.adminVerifyStepUp,
  );

  router.post(
    '/logout',
    middleware.optionalAuth,
    validateBody(logoutBodySchema),
    controller.logout,
  );

  router.post(
    '/logout-all',
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
    middleware.requireRecentStepUp,
    controller.logoutAll,
  );

  return router;
}

