import { type Router } from 'express';
import { type EnvConfig } from '../../config/env';
import { type Logger } from '../../logs/logger';
import {
  type AuthMiddlewareHandlers,
  createAuthMiddleware,
} from '../../middleware/authMiddleware';
import { AuthController } from './auth.controller';
import { type AuthRepository } from './auth.repository';
import { createAdminAuthRouter, createAppAuthRouter } from './auth.routes';
import { AuthService } from './auth.service';
import { JwtService } from './jwtService';
import { type OtpStore } from './otpRedisStore';
import {
  type SmsGatewayAdapter,
  UnconfiguredSmsGatewayAdapter,
} from './smsGateway';

export interface AuthModule {
  authService: AuthService;
  authMiddleware: AuthMiddlewareHandlers;
  appAuthRouter: Router;
  adminAuthRouter: Router;
}

export function createAuthModule(options: {
  env: EnvConfig;
  logger: Logger;
  authRepo: AuthRepository;
  otpStore: OtpStore;
  smsGateway?: SmsGatewayAdapter;
}): AuthModule {
  const jwtService = new JwtService({
    jwtAccessSecret: options.env.jwtAccessSecret,
    jwtRefreshSecret: options.env.jwtRefreshSecret,
    accessTokenTtlSeconds: options.env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: options.env.refreshTokenTtlSeconds,
  });

  const smsGateway = options.smsGateway ?? new UnconfiguredSmsGatewayAdapter();

  const authService = new AuthService({
    authRepo: options.authRepo,
    otpStore: options.otpStore,
    smsGateway,
    jwtService,
    logger: options.logger,
    policy: {
      otpHashSecret: options.env.otpHashSecret,
      otpTtlSeconds: options.env.otpTtlSeconds,
      otpResendCooldownSeconds: options.env.otpResendCooldownSeconds,
      otpMaxAttempts: options.env.otpMaxAttempts,
      refreshTokenTtlSeconds: options.env.refreshTokenTtlSeconds,
      adminStepUpTtlSeconds: options.env.adminStepUpTtlSeconds,
    },
  });

  const authMiddleware = createAuthMiddleware({
    jwtService,
    authRepo: options.authRepo,
    adminStepUpTtlSeconds: options.env.adminStepUpTtlSeconds,
  });

  const authController = new AuthController({
    authService,
    secureCookies: options.env.nodeEnv === 'production' || Boolean(options.env.cookieSecure),
    accessTokenTtlSeconds: options.env.accessTokenTtlSeconds,
  });

  return {
    authService,
    authMiddleware,
    appAuthRouter: createAppAuthRouter(authController, authMiddleware),
    adminAuthRouter: createAdminAuthRouter(authController, authMiddleware),
  };
}

