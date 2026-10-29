import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

interface HttpErrorLike extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

export function errorHandler(
  err: HttpErrorLike,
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

  // Malformed JSON syntax from express.json() body parser
  if (
    err.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400) && 'body' in err)
  ) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON payload',
      },
    });
    return;
  }

  // Oversized body exceeding express.json({ limit: '100kb' })
  if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
    res.status(413).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request payload too large',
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
