import { Request, Response, NextFunction } from 'express';
import { ZodType, ZodTypeDef, ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

declare global {
  namespace Express {
    interface Request {
      validatedQuery?: unknown;
    }
  }
}

export function formatZodError(error: ZodError): string {
  return error.errors.map((e) => e.message).join('; ');
}

export function validateBody<TOutput, TInput = TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, TInput>,
) {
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

export function validateParams<TOutput, TInput = TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, TInput>,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const message = formatZodError(result.error);
      next(new AppError('VALIDATION_ERROR', 400, message));
      return;
    }
    req.params = result.data as Record<string, string>;
    next();
  };
}

export function validateQuery<TOutput, TInput = TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, TInput>,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const message = formatZodError(result.error);
      next(new AppError('VALIDATION_ERROR', 400, message));
      return;
    }
    req.validatedQuery = result.data;
    next();
  };
}
