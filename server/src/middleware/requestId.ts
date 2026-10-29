import { Request, Response, NextFunction } from 'express';
import { nanoid } from 'nanoid';

declare global {
  namespace Express {
    interface Request {
      id?: string;
    }
  }
}

export const VALID_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const trimmed = incomingId ? incomingId.trim() : '';
  const reqId = trimmed && VALID_REQUEST_ID_REGEX.test(trimmed) ? trimmed : nanoid();
  req.id = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
}
