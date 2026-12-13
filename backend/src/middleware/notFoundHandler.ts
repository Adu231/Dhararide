import { type Request, type Response } from 'express';
import { type ApiErrorResponse } from '../types/common';

export function notFoundHandler(req: Request, res: Response): void {
  const requestPath = req.originalUrl.split('?')[0] || req.path;
  const body: ApiErrorResponse = {
    success: false,
    message: `Route not found: ${req.method} ${requestPath}`,
    code: 'NOT_FOUND',
    requestId: req.requestId,
  };

  res.status(404).json(body);
}

