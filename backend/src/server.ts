import http from 'node:http';
import { createApp } from './app';
import { loadEnvConfig } from './config/env';
import { DatabaseConnectionManager } from './database/connectionManager';
import { createLogger, sanitizeLogString } from './logs/logger';
import { createAuthModule } from './modules/auth';
import { MongooseAuthRepository } from './modules/auth/auth.repository';
import { RedisOtpStore } from './modules/auth/otpRedisStore';
import { UnconfiguredSmsGatewayAdapter } from './modules/auth/smsGateway';
import { createDriverModule } from './modules/drivers';
import { MongooseDriverRepository } from './modules/drivers/driver.repository';
import { createRideModule } from './modules/rides';
import { MongooseProfileRideBridge } from './modules/rides/profileBridge';
import { MongooseRideRepository } from './modules/rides/ride.repository';
import { RideRedisStore } from './modules/rides/rideRedisStore';
import { RedisClientManager } from './redis/redisClient';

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
    smsGateway: new UnconfiguredSmsGatewayAdapter(),
  });

  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo: new MongooseDriverRepository(() =>
      databaseManager.getProfileConnection(),
    ),
    authRepo,
    authMiddleware: authModule.authMiddleware,
    otpStore,
  });

  const rideModule = createRideModule({
    env,
    logger,
    rideRepo: new MongooseRideRepository(() =>
      databaseManager.getRideConnection(),
    ),
    rideRedisStore: new RideRedisStore({
      getRedisClient: () => redisManager.getDispatchCommandClient(),
      logger,
    }),
    profileBridge: new MongooseProfileRideBridge(() =>
      databaseManager.getProfileConnection(),
    ),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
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
  });

  const server = http.createServer(app);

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

