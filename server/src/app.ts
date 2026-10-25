import express, { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { logger, REDACTED_PATHS } from './lib/logger.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';

import { generalIpRateLimit } from './middleware/rateLimit.js';

export function createApp(): Express {
  const app = express();

  // Trust reverse proxy (Render sits behind a proxy)
  app.set('trust proxy', 1);

  // 1. Request ID middleware (sets X-Request-Id)
  app.use(requestIdMiddleware);

  // 2. Pino HTTP logger
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      redact: {
        paths: REDACTED_PATHS,
        censor: '[REDACTED]',
      },
    }),
  );


  // 3. Security headers and CORS
  app.use(helmet());
  app.use(cors());

  // 4. IP rate limit
  app.use(generalIpRateLimit);

  // 6. JSON body parser with limit
  app.use(express.json({ limit: '100kb' }));

  // Routes
  app.use(healthRouter);

  // 13. Error handler (last)
  app.use(errorHandler);

  return app;
}

export const app = createApp();
