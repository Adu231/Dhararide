import { Router } from 'express';
import { type HealthController } from './health.controller';

export function createHealthRouter(controller: HealthController): Router {
  const router = Router();

  router.get('/', controller.getLiveness);
  router.get('/ready', controller.getReadiness);

  return router;
}

