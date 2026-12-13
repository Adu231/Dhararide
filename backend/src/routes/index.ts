import { Router } from 'express';
import { type AuthModule } from '../modules/auth';
import { type DriverModule } from '../modules/drivers';
import { HealthController } from '../modules/health/health.controller';
import { createHealthRouter } from '../modules/health/health.routes';
import { HealthService } from '../modules/health/health.service';
import { type HealthDependencyProvider } from '../modules/health/health.types';

export interface ApiRouterDependencies {
  environment: string;
  apiVersion: string;
  healthDependencyProvider: HealthDependencyProvider;
  authModule?: AuthModule;
  driverModule?: DriverModule;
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

  return router;
}

