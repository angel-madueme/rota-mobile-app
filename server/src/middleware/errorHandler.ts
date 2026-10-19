import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  logger.error(
    {
      err,
      requestId: req.id,
      method: req.method,
      path: req.path,
    },
    'Unhandled server error',
  );

  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'An internal server error occurred',
    },
  });
}
