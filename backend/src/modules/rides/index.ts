import { type Router } from 'express';
import { type EnvConfig } from '../../config/env';
import { type Logger } from '../../logs/logger';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { type DriverService } from '../drivers/driver.service';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import {
  type AdminAlertNotifier,
  type ProfileRideBridge,
  RideAdminAlertNotifier,
} from './profileBridge';
import { RideController } from './ride.controller';
import { type RideRepository } from './ride.repository';
import {
  createAppRidesRouter,
  createDriverDispatchRouter,
} from './ride.routes';
import { type RideRedisStore } from './rideRedisStore';
import { type RealtimeRideNotifier } from '../../realtime/socketEvents';
import {
  RideService,
  type RideServiceConfig,
  type UserNotificationRecorder,
} from './ride.service';

export interface RideModule {
  rideService: RideService;
  appRidesRouter: Router;
  driverDispatchRouter: Router;
}

export function createRideModule(options: {
  env: EnvConfig;
  logger: Logger;
  rideRepo: RideRepository;
  rideRedisStore: RideRedisStore;
  profileBridge: ProfileRideBridge;
  driverService: DriverService;
  authMiddleware: AuthMiddlewareHandlers;
  adminAlertNotifier?: AdminAlertNotifier;
  realtimeNotifier?: RealtimeRideNotifier;
  userNotificationRecorder?: UserNotificationRecorder;
  pushService?: PushNotificationService;
  configOverrides?: Partial<RideServiceConfig>;
}): RideModule {
  const adminAlertNotifier =
    options.adminAlertNotifier ??
    new RideAdminAlertNotifier({
      rideRepo: options.rideRepo,
      logger: options.logger,
    });

  const rideService = new RideService({
    rideRepo: options.rideRepo,
    rideRedisStore: options.rideRedisStore,
    profileBridge: options.profileBridge,
    driverService: options.driverService,
    adminAlertNotifier,
    realtimeNotifier: options.realtimeNotifier,
    userNotificationRecorder: options.userNotificationRecorder,
    pushService: options.pushService,
    logger: options.logger,
    config: {
      otpHashSecret: options.env.otpHashSecret,
      locationBroadcastIntervalMs: options.env.locationBroadcastIntervalMs,
      ...options.configOverrides,
    },
  });

  const controller = new RideController(rideService);

  return {
    rideService,
    appRidesRouter: createAppRidesRouter(controller, options.authMiddleware),
    driverDispatchRouter: createDriverDispatchRouter(
      controller,
      options.authMiddleware,
    ),
  };
}

