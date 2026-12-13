import { Router } from 'express';
import { type MobileAppModule } from '../modules/app';
import { type AuthModule } from '../modules/auth';
import { type DriverModule } from '../modules/drivers';
import { HealthController } from '../modules/health/health.controller';
import { createHealthRouter } from '../modules/health/health.routes';
import { HealthService } from '../modules/health/health.service';
import { type HealthDependencyProvider } from '../modules/health/health.types';
import { type RideModule } from '../modules/rides';

export interface ApiRouterDependencies {
  environment: string;
  apiVersion: string;
  healthDependencyProvider: HealthDependencyProvider;
  authModule?: AuthModule;
  driverModule?: DriverModule;
  rideModule?: RideModule;
  mobileAppModule?: MobileAppModule;
}

export function createApiV1Router(deps: ApiRouterDependencies): Router {
  const router = Router();

  const healthService = new HealthService({
    environment: deps.environment,
    apiVersion: deps.apiVersion,
    dependencyProvider: deps.healthDependencyProvider,
  });
  const healthController = new HealthController(healthService);

  router.use('/health', createHealthRouter(healthController));

  if (deps.authModule) {
    router.use('/app/auth', deps.authModule.appAuthRouter);
    router.use('/admin/auth', deps.authModule.adminAuthRouter);
  }

  if (deps.driverModule) {
    router.use('/app/drivers', deps.driverModule.appDriversRouter);
    router.use('/admin/drivers', deps.driverModule.adminDriversRouter);
  }

  if (deps.rideModule) {
    router.use('/app/drivers', deps.rideModule.driverDispatchRouter);
    router.use('/app/rides', deps.rideModule.appRidesRouter);
  }

  if (deps.mobileAppModule) {
    router.use('/app/complaints', deps.mobileAppModule.appComplaintsRouter);
    router.use('/app/notifications', deps.mobileAppModule.appNotificationsRouter);
    router.use('/app/config', deps.mobileAppModule.appConfigRouter);
  }

  return router;
}

