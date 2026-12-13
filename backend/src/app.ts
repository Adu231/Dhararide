import cors, { type CorsOptions } from 'cors';
import express, { type Express } from 'express';
import { type EnvConfig } from './config/env';
import { type Logger } from './logs/logger';
import { createErrorHandler } from './middleware/errorHandler';
import { notFoundHandler } from './middleware/notFoundHandler';
import { requestIdMiddleware } from './middleware/requestId';
import { createRequestLoggerMiddleware } from './middleware/requestLogger';
import { type AuthModule } from './modules/auth';
import { type DriverModule } from './modules/drivers';
import { type HealthDependencyProvider } from './modules/health/health.types';
import { type AdminPanelModule } from './modules/admin';
import { type MobileAppModule } from './modules/app';
import { type RideModule } from './modules/rides';
import { createApiV1Router } from './routes';
import { AppError } from './utils/appError';

export interface CreateAppOptions {
  env: EnvConfig;
  logger: Logger;
  healthDependencyProvider: HealthDependencyProvider;
  authModule?: AuthModule;
  driverModule?: DriverModule;
  rideModule?: RideModule;
  mobileAppModule?: MobileAppModule;
  adminModule?: AdminPanelModule;
}

export function createApp(options: CreateAppOptions): Express {
  const {
    env,
    logger,
    healthDependencyProvider,
    authModule,
    driverModule,
    rideModule,
    mobileAppModule,
    adminModule,
  } = options;
  const app = express();

  app.disable('x-powered-by');
  if (env.trustProxyHops > 0) {
    app.set('trust proxy', env.trustProxyHops);
  }

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(requestIdMiddleware);
  app.use(createRequestLoggerMiddleware(logger, env.requestLoggingEnabled));

  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (env.corsAllowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(
        new AppError(
          'Origin is not allowed by CORS policy',
          403,
          'CORS_ORIGIN_NOT_ALLOWED',
        ),
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-Id',
      'X-Device-Fingerprint',
      'Idempotency-Key',
    ],
    exposedHeaders: ['X-Request-Id'],
  };

  app.use(cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use(
    env.apiPrefix,
    createApiV1Router({
      environment: env.nodeEnv,
      apiVersion: env.apiVersion,
      healthDependencyProvider,
      authModule,
      driverModule,
      rideModule,
      mobileAppModule,
    }),
  );

  // Admin Panel compatibility mounts (/api/admin/auth/* then protected /api/admin/*)
  if (authModule) {
    app.use(`${env.apiBasePath}/admin/auth`, authModule.adminAuthRouter);
  }
  if (adminModule) {
    app.use(`${env.apiBasePath}/admin`, adminModule.adminRouter);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}

