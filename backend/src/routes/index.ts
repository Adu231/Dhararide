import { Router } from 'express';
import { HealthController } from '../modules/health/health.controller';
import { createHealthRouter } from '../modules/health/health.routes';
import { HealthService } from '../modules/health/health.service';
import { type HealthDependencyProvider } from '../modules/health/health.types';

export interface ApiRouterDependencies {
  environment: string;
  apiVersion: string;
  healthDependencyProvider: HealthDependencyProvider;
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

  return router;
}

