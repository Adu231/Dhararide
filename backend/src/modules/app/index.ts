import { type Router } from 'express';
import { type Logger } from '../../logs/logger';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import { type RideRedisStore } from '../rides/rideRedisStore';
import { MobileAppController } from './mobileApp.controller';
import { type MobileAppRepository } from './mobileApp.repository';
import {
  createAppComplaintsRouter,
  createAppConfigRouter,
  createAppNotificationsRouter,
} from './mobileApp.routes';
import { MobileAppService } from './mobileApp.service';

export interface MobileAppModule {
  mobileAppService: MobileAppService;
  appComplaintsRouter: Router;
  appNotificationsRouter: Router;
  appConfigRouter: Router;
}

export function createMobileAppModule(options: {
  repo: MobileAppRepository;
  rideRedisStore?: RideRedisStore;
  pushService?: PushNotificationService;
  authMiddleware: AuthMiddlewareHandlers;
  logger: Logger;
}): MobileAppModule {
  const mobileAppService = new MobileAppService({
    repo: options.repo,
    rideRedisStore: options.rideRedisStore,
    logger: options.logger,
  });

  const controller = new MobileAppController(
    mobileAppService,
    options.pushService,
  );

  return {
    mobileAppService,
    appComplaintsRouter: createAppComplaintsRouter(
      controller,
      options.authMiddleware,
    ),
    appNotificationsRouter: createAppNotificationsRouter(
      controller,
      options.authMiddleware,
    ),
    appConfigRouter: createAppConfigRouter(controller),
  };
}

