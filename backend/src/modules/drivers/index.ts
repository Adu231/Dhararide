import { type Router } from 'express';
import { type EnvConfig } from '../../config/env';
import { type Logger } from '../../logs/logger';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { type PrivateStorageProvider } from '../../storage/privateStorage';
import { CloudflareR2StorageProvider } from '../../storage/r2StorageProvider';
import { type AuthRepository } from '../auth/auth.repository';
import { JwtService } from '../auth/jwtService';
import { type OtpStore } from '../auth/otpRedisStore';
import { DriverController } from './driver.controller';
import { type DriverRepository } from './driver.repository';
import {
  createAdminDriversRouter,
  createAppDriversRouter,
} from './driver.routes';
import { DriverService } from './driver.service';

export interface DriverModule {
  driverService: DriverService;
  appDriversRouter: Router;
  adminDriversRouter: Router;
}

export function createDriverModule(options: {
  env: EnvConfig;
  logger: Logger;
  driverRepo: DriverRepository;
  authRepo: AuthRepository;
  authMiddleware: AuthMiddlewareHandlers;
  otpStore: OtpStore;
  storageProvider?: PrivateStorageProvider;
}): DriverModule {
  const maxFileSizeBytes = options.env.kycMaxFileSizeBytes ?? 5 * 1024 * 1024;
  const signedUrlTtlSeconds = options.env.kycSignedUrlTtlSeconds ?? 120;

  const storageProvider =
    options.storageProvider ??
    new CloudflareR2StorageProvider({
      accountId: options.env.r2AccountId,
      bucketName: options.env.r2BucketKyc,
      accessKeyId: options.env.r2AccessKeyId,
      secretAccessKey: options.env.r2SecretAccessKey,
      endpoint: options.env.r2Endpoint,
      region: options.env.r2Region,
      defaultSignedUrlTtlSeconds: signedUrlTtlSeconds,
      logger: options.logger,
    });

  const jwtService = new JwtService({
    jwtAccessSecret: options.env.jwtAccessSecret,
    jwtRefreshSecret: options.env.jwtRefreshSecret,
    accessTokenTtlSeconds: options.env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: options.env.refreshTokenTtlSeconds,
  });

  const driverService = new DriverService({
    driverRepo: options.driverRepo,
    authRepo: options.authRepo,
    otpStore: options.otpStore,
    storageProvider,
    jwtService,
    logger: options.logger,
    config: {
      maxFileSizeBytes,
      signedUrlTtlSeconds,
    },
  });

  const controller = new DriverController({
    driverService,
    maxFileSizeBytes,
  });

  return {
    driverService,
    appDriversRouter: createAppDriversRouter(controller, options.authMiddleware),
    adminDriversRouter: createAdminDriversRouter(
      controller,
      options.authMiddleware,
    ),
  };
}

