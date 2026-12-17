import { type NextFunction, type Request, type Response } from 'express';
import { type Logger, sanitizeLogString } from '../logs/logger';
import { type ApiErrorResponse } from '../types/common';
import { AppError } from '../utils/appError';

interface JsonBodySyntaxError extends SyntaxError {
  status?: number;
  type?: string;
}

function isMalformedJsonError(err: unknown): err is JsonBodySyntaxError {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const syntaxErr = err as JsonBodySyntaxError;
  return syntaxErr.status === 400 && syntaxErr.type === 'entity.parse.failed';
}

export function createErrorHandler(logger: Logger) {
  return function errorHandler(
    err: unknown,
    req: Request,
    res: Response,
    _next: NextFunction,
  ): void {
    const requestId = req.requestId;

    if (isMalformedJsonError(err)) {
      logger.warn('Malformed JSON payload rejected', {
        requestId,
        method: req.method,
        path: req.originalUrl.split('?')[0] || req.path,
      });

      const body: ApiErrorResponse = {
        success: false,
        message: 'Invalid JSON request payload',
        code: 'INVALID_JSON',
        requestId,
      };
      res.status(400).json(body);
      return;
    }

    if (err instanceof AppError) {
      const safeMessage = err.isOperational
        ? sanitizeLogString(err.message)
        : 'Request could not be completed';

      logger.warn('Operational application error', {
        requestId,
        code: err.code,
        statusCode: err.statusCode,
        message: safeMessage,
      });

      const body: ApiErrorResponse = {
        success: false,
        message: safeMessage,
        code: err.code,
        ...(err.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: err.retryAfterSeconds }
          : {}),
        requestId,
      };
      if (err.retryAfterSeconds !== undefined) {
        res.setHeader('Retry-After', String(err.retryAfterSeconds));
      }
      res.status(err.statusCode).json(body);
      return;
    }

    const safeErrorReason =
      err instanceof Error ? sanitizeLogString(err.message) : 'Unknown error';
    logger.error('Unhandled request error', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0] || req.path,
      reason: safeErrorReason,
    });

    const body: ApiErrorResponse = {
      success: false,
      message: 'Internal server error',
      code: 'INTERNAL_SERVER_ERROR',
      requestId,
    };
    res.status(500).json(body);
  };
}

