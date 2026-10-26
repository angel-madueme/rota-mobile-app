import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

export function formatZodError(error: ZodError): string {
  return error.errors.map((e) => e.message).join('; ');
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const message = formatZodError(result.error);
      next(new AppError('VALIDATION_ERROR', 400, message));
      return;
    }
    req.body = result.data;
    next();
  };
}
