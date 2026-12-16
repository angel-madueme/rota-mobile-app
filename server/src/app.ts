import express, { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp, stdSerializers } from 'pino-http';
import { logger, REDACTED_PATHS, sanitizeUrl } from './lib/logger.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { landingRouter } from './routes/landing.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { teamsRouter } from './modules/teams/teams.routes.js';
import { membersRouter } from './modules/members/members.routes.js';
import { invitesRouter, inviteActionsRouter } from './modules/invites/invites.routes.js';
import { shiftsRouter } from './modules/shifts/shifts.routes.js';
import { swapsRouter } from './modules/swaps/swaps.routes.js';
import { coverRouter } from './modules/cover/cover.routes.js';
import { activityRouter } from './modules/activity/activity.routes.js';
import { meRouter } from './routes/me.js';
import { generalIpRateLimit } from './middleware/rateLimit.js';

import type { IncomingMessage } from 'node:http';

export function createApp(): Express {
  const app = express();

  // Trust reverse proxy:
  // Chain on Render: local proxy (socket, not in header), Render load balancer (rightmost XFF), Cloudflare (middle XFF), client (4th from right).
  app.set('trust proxy', 3);

  // 1. Request ID middleware (sets X-Request-Id)
  app.use(requestIdMiddleware);

  // 2. Pino HTTP logger
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customProps: (req) => ({
        clientIp: (req as express.Request).ip,
      }),
      serializers: {
        req: (req: IncomingMessage) => {
          const serialized = stdSerializers.req(req);
          if (typeof serialized.url === 'string') {
            serialized.url = sanitizeUrl(serialized.url) as string;
          }
          const rawReq = req as { originalUrl?: string };
          if (typeof rawReq.originalUrl === 'string') {
            (serialized as { originalUrl?: string }).originalUrl = sanitizeUrl(rawReq.originalUrl);
          }
          return serialized;
        },
      },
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
  app.use('/l', landingRouter);
  app.use(healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/teams', teamsRouter);
  app.use('/api/v1/teams', membersRouter);
  app.use('/api/v1/teams', invitesRouter);
  app.use('/api/v1/teams', shiftsRouter);
  app.use('/api/v1/teams', swapsRouter);
  app.use('/api/v1/teams', coverRouter);
  app.use('/api/v1/teams', activityRouter);
  app.use('/api/v1/invites', inviteActionsRouter);
  app.use('/api/v1/invites', inviteActionsRouter);
  app.use('/api/v1/me', meRouter);

  // 13. Error handler (last)
  app.use(errorHandler);

  return app;
}

export const app = createApp();
