import { type NextFunction, type Request, type Response } from 'express';
import { type ZodType } from 'zod';
import { AppError } from '../utils/appError';

export function validateBody<T>(schema: ZodType<T>) {
  return function validateBodyMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const fields = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
        .join('; ');
      next(
        new AppError(
          `Validation failed: ${fields}`,
          400,
          'VALIDATION_ERROR',
        ),
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}

