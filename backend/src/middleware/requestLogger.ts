import { type NextFunction, type Request, type Response } from 'express';
import { type Logger } from '../logs/logger';

export function createRequestLoggerMiddleware(
  logger: Logger,
  enabled = true,
) {
  return function requestLoggerMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    if (!enabled) {
      next();
      return;
    }

    const startedAt = process.hrtime.bigint();
    const requestPath = req.originalUrl.split('?')[0] || req.path;

    res.on('finish', () => {
      const elapsedNs = process.hrtime.bigint() - startedAt;
      const durationMs = Number(elapsedNs) / 1_000_000;

      logger.info('HTTP request completed', {
        requestId: req.requestId,
        method: req.method,
        path: requestPath,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    next();
  };
}

