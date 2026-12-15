import http from 'node:http';
import { createApp } from './app';
import { loadEnvConfig } from './config/env';
import { DatabaseConnectionManager } from './database/connectionManager';
import { createLogger, sanitizeLogString } from './logs/logger';
import { createAuthModule } from './modules/auth';
import { MongooseAuthRepository } from './modules/auth/auth.repository';
import { RedisOtpStore } from './modules/auth/otpRedisStore';
import { createSmsGatewayFromConfig } from './modules/auth/smsGateway';
import { createDriverModule } from './modules/drivers';
import { MongooseDriverRepository } from './modules/drivers/driver.repository';
import { createAdminPanelModule } from './modules/admin';
import { MongooseAdminRepository } from './modules/admin/admin.repository';
import { createMobileAppModule } from './modules/app';
import { MongooseMobileAppRepository } from './modules/app/mobileApp.repository';
import {
  BackupService,
  MongooseAtlasBackupAdapter,
  MongooseBackupRepository,
} from './modules/backup';
import {
  createFcmGatewayFromConfig,
  MongoosePushNotificationRepository,
  PushNotificationService,
} from './modules/notifications';
import { CloudflareR2StorageProvider } from './storage/r2StorageProvider';
import { createRideModule } from './modules/rides';
import { MongooseProfileRideBridge } from './modules/rides/profileBridge';
import { MongooseRideRepository } from './modules/rides/ride.repository';
import { RideRedisStore } from './modules/rides/rideRedisStore';
import { createRealtimeAdapterProvider } from './realtime/redisAdapter';
import {
  DharRideSocketServer,
  SocketRealtimeRideNotifier,
} from './realtime/socketServer';
import { RedisClientManager } from './redis/redisClient';
import { RideBackgroundWorkers } from './workers/rideWorkers';

async function bootstrap(): Promise<void> {
  const env = loadEnvConfig();
  const logger = createLogger(env.logLevel);

  const databaseManager = new DatabaseConnectionManager({
    profileMongoUri: env.profileMongoUri,
    rideMongoUri: env.rideMongoUri,
    logger,
  });

  const redisManager = new RedisClientManager({
    restUrl: env.upstashRedisRestUrl,
    restToken: env.upstashRedisRestToken,
    logger,
  });

  const authRepo = new MongooseAuthRepository(() =>
    databaseManager.getProfileConnection(),
  );
  const otpStore = new RedisOtpStore({
    getRedisClient: () => redisManager.getCommandClient(),
    logger,
  });

  const authModule = createAuthModule({
    env,
    logger,
    authRepo,
    otpStore,
    smsGateway: createSmsGatewayFromConfig({
      smsGatewayEnabled: env.smsGatewayEnabled,
      smsgateBaseUrl: env.smsgateBaseUrl,
      smsgateDispatchSecret: env.smsgateDispatchSecret,
      smsgateTimeoutMs: env.smsgateTimeoutMs,
      logger,
    }),
  });

  const driverRepo = new MongooseDriverRepository(() =>
    databaseManager.getProfileConnection(),
  );

  const kycStorageProvider = new CloudflareR2StorageProvider({
    accountId: env.r2AccountId,
    bucketName: env.r2BucketKyc,
    accessKeyId: env.r2AccessKeyId,
    secretAccessKey: env.r2SecretAccessKey,
    endpoint: env.r2Endpoint,
    region: env.r2Region,
    defaultSignedUrlTtlSeconds: env.kycSignedUrlTtlSeconds,
    logger,
  });

  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo,
    authRepo,
    authMiddleware: authModule.authMiddleware,
    otpStore,
    storageProvider: kycStorageProvider,
  });

  const backupStorageProvider = new CloudflareR2StorageProvider({
    accountId: env.r2AccountId,
    bucketName: env.r2BucketBackups,
    accessKeyId: env.r2AccessKeyId,
    secretAccessKey: env.r2SecretAccessKey,
    endpoint: env.r2Endpoint,
    region: env.r2Region,
    defaultSignedUrlTtlSeconds: 60,
    logger,
  });
  const rideRepo = new MongooseRideRepository(() =>
    databaseManager.getRideConnection(),
  );
  const rideRedisStore = new RideRedisStore({
    getRedisClient: () => redisManager.getDispatchCommandClient(),
    logger,
  });
  const backupRepo = new MongooseBackupRepository(() =>
    databaseManager.getProfileConnection(),
  );
  const backupDataAdapter = new MongooseAtlasBackupAdapter({
    getProfileConnection: () => databaseManager.getProfileConnection(),
    getRideConnection: () => databaseManager.getRideConnection(),
    kycStorageProvider,
    logger,
  });
  const backupService = new BackupService({
    backupRepo,
    backupStorage: backupStorageProvider,
    dataAdapter: backupDataAdapter,
    policy: {
      enabled: Boolean(env.backupEnabled),
      environment: env.nodeEnv,
      profileIntervalHours: env.backupProfileIntervalHours ?? 12,
      rideIntervalHours: env.backupRideIntervalHours ?? 24,
      kycIntervalHours: env.backupKycIntervalHours ?? 48,
      retentionDays: env.backupRetentionDays ?? 30,
      retentionMinKeep: env.backupRetentionMinKeep ?? 3,
      maxAttempts: env.backupMaxAttempts ?? 3,
      retryBaseDelayMs: env.backupRetryBaseDelayMs ?? 5000,
    },
    encryptionKeyRaw: env.backupEncryptionKey,
    rideRedisStore,
    logger,
  });
  const realtimeNotifier = new SocketRealtimeRideNotifier(logger);

  const mobileAppRepo = new MongooseMobileAppRepository({
    getProfileConnection: () => databaseManager.getProfileConnection(),
    getRideConnection: () => databaseManager.getRideConnection(),
  });
  const pushRepo = new MongoosePushNotificationRepository(() =>
    databaseManager.getProfileConnection(),
  );
  const fcmGateway = createFcmGatewayFromConfig({
    config: {
      enabled: Boolean(env.fcmEnabled),
      projectId: env.firebaseProjectId,
      clientEmail: env.firebaseClientEmail,
      privateKey: env.firebasePrivateKey,
      serviceAccountPath: env.firebaseServiceAccountPath,
    },
    logger,
  });
  const pushService = new PushNotificationService({
    pushRepo,
    fcmGateway,
    createPersistentNotification: (input) =>
      mobileAppRepo.createNotification(input),
    logger,
    maxAttempts: env.fcmPushMaxAttempts,
    retryBaseDelayMs: env.fcmPushRetryBaseDelayMs,
  });
  const mobileAppModule = createMobileAppModule({
    repo: mobileAppRepo,
    rideRedisStore,
    pushService,
    authMiddleware: authModule.authMiddleware,
    logger,
  });

  const rideModule = createRideModule({
    env,
    logger,
    rideRepo,
    rideRedisStore,
    profileBridge: new MongooseProfileRideBridge(() =>
      databaseManager.getProfileConnection(),
    ),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    realtimeNotifier,
    userNotificationRecorder: (input) => mobileAppRepo.createNotification(input),
    pushService,
  });

  const adminModule = createAdminPanelModule({
    adminRepo: new MongooseAdminRepository({
      getProfileConnection: () => databaseManager.getProfileConnection(),
      getRideConnection: () => databaseManager.getRideConnection(),
    }),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    logger,
    pushService,
    userNotificationRecorder: (input) => mobileAppRepo.createNotification(input),
    backupService,
  });

  const app = createApp({
    env,
    logger,
    healthDependencyProvider: {
      getDatabaseHealthSnapshots: () => databaseManager.getHealthSnapshots(),
      verifyRedisConnection: () => redisManager.verifyConnection(),
    },
    authModule,
    driverModule,
    rideModule,
    mobileAppModule,
    adminModule,
  });

  const server = http.createServer(app);
  const socketAdapterProvider = createRealtimeAdapterProvider({
    mode: env.socketAdapterMode,
    upstashRestUrl: env.upstashRedisRestUrl,
    redisPubSubUrl: env.redisPubSubUrl,
    logger,
  });
  const socketServer = new DharRideSocketServer({
    httpServer: server,
    corsAllowedOrigins: env.corsAllowedOrigins,
    authMiddleware: authModule.authMiddleware,
    rideRepo,
    rideRedisStore,
    rideService: rideModule.rideService,
    notifier: realtimeNotifier,
    findDriverByUserId: (userId) => driverRepo.findDriverByUserId(userId),
    adapterProvider: socketAdapterProvider,
    logger,
    secretForArrivalCodeDecryption: env.otpHashSecret,
  });
  await socketServer.initialize();

  driverModule.driverService.setDriverUnavailableHook(async ({ driverId, userId, reason }) => {
    try {
      await rideRedisStore.setDriverOffline(driverId);
    } catch (error) {
      logger.warn('Failed to clear driver Redis presence during availability/suspension update', {
        driverId,
        reason,
        error: error instanceof Error ? sanitizeLogString(error.message) : 'Redis cleanup error',
      });
    }
    if (reason === 'suspended') {
      await socketServer.disconnectUser(userId, 'ACCOUNT_SUSPENDED');
    }
  });

  authModule.authService.setSessionInvalidatedHook(async ({ userId, sessionId, reason }) => {
    if (reason === 'logout_all_devices' && userId) {
      await pushService.deactivateAllTokensForUserOnLogout(userId, reason);
    }
    if (sessionId) {
      await socketServer.disconnectSession(sessionId, reason);
      return;
    }
    if (userId) {
      await socketServer.disconnectUser(userId, reason);
    }
  });

  adminModule.adminService.setSessionRevokedHook(async ({ userId, sessionId, reason }) => {
    if (sessionId) {
      await socketServer.disconnectSession(sessionId, reason);
      return;
    }
    if (userId) {
      await socketServer.disconnectUser(userId, reason);
    }
  });

  const rideWorkers = new RideBackgroundWorkers({
    rideService: rideModule.rideService,
    pushService,
    backupService,
    logger,
    dispatchSweepIntervalMs: env.dispatchSweepIntervalMs,
    outboxSweepIntervalMs: env.outboxSweepIntervalMs,
    outboxMaxAttempts: env.outboxMaxAttempts,
    outboxRetryBaseDelayMs: env.outboxRetryBaseDelayMs,
    outboxLockTtlMs: env.outboxLockTtlMs,
    pushSweepIntervalMs: env.fcmPushSweepIntervalMs,
    backupSweepIntervalMs: env.backupSweepIntervalMs,
    isInfrastructureReady: () =>
      databaseManager.getRideConnection()?.readyState === 1 &&
      databaseManager.getProfileConnection()?.readyState === 1 &&
      redisManager.getDispatchCommandClient() !== null,
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info('Graceful shutdown initiated', { signal });

    const forceExitTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    await rideWorkers.stop();
    await socketServer.close();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    await databaseManager.closeAll();
    clearTimeout(forceExitTimer);
    logger.info('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  process.on('unhandledRejection', (reason: unknown) => {
    const safeReason =
      reason instanceof Error ? sanitizeLogString(reason.message) : 'Unhandled rejection';
    logger.error('Unhandled promise rejection', { reason: safeReason });
  });

  process.on('uncaughtException', (error: Error) => {
    logger.error('Uncaught exception', {
      reason: sanitizeLogString(error.message),
    });
    void shutdown('uncaughtException');
  });

  await Promise.allSettled([
    databaseManager.connectAll(),
    redisManager.verifyConnection(),
  ]);

  rideWorkers.start();

  server.listen(env.port, () => {
    logger.info('DharRide backend server started', {
      port: env.port,
      environment: env.nodeEnv,
      apiPrefix: env.apiPrefix,
    });
  });
}

bootstrap().catch((error: unknown) => {
  const safeMessage =
    error instanceof Error ? sanitizeLogString(error.message) : 'Startup failed';
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'dharride-backend',
      message: 'Failed to start backend server',
      reason: safeMessage,
    })}\n`,
  );
  process.exit(1);
});

