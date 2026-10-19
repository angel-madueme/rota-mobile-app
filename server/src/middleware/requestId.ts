import { Request, Response, NextFunction } from 'express';
import { nanoid } from 'nanoid';

declare global {
  namespace Express {
    interface Request {
      id?: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const reqId = incomingId && incomingId.trim().length > 0 ? incomingId : nanoid();
  req.id = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
}
