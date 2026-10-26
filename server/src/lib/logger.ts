import pino from 'pino';
import type { IncomingMessage } from 'node:http';

export const REDACTED_PATHS = [
  // HTTP Headers
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  'res.headers.cookie',
  'res.headers.authorization',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',

  // Query & route parameter fields
  'req.query.token',
  'req.params.token',
  'query.token',
  'params.token',
  '*.query.token',
  '*.params.token',

  // Request & response body fields
  'req.body.password',
  'req.body.token',
  'req.body.refreshToken',
  'req.body.accessToken',
  'req.body.newPassword',
  'res.body.password',
  'res.body.token',
  'res.body.refreshToken',
  'res.body.accessToken',
  'res.body.newPassword',
  'body.password',
  'body.token',
  'body.refreshToken',
  'body.accessToken',
  'body.newPassword',

  // Wildcard patterns for nested payloads
  '*.password',
  '*.token',
  '*.refreshToken',
  '*.accessToken',
  '*.newPassword',
  '*.*.password',
  '*.*.token',
  '*.*.refreshToken',
  '*.*.accessToken',
  '*.*.newPassword',
];

/**
 * Strips sensitive token query parameters from URLs (e.g. /l/magic?token=SECRET -> /l/magic?token=[REDACTED])
 */
export function sanitizeUrl(url?: string): string | undefined {
  if (!url) return url;
  return url.replace(/([?&]token=)[^&#]+/gi, '$1[REDACTED]');
}

export function createLogger(
  options?: pino.LoggerOptions,
  destination?: pino.DestinationStream,
): pino.Logger {
  return pino(
    {
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
      redact: {
        paths: REDACTED_PATHS,
        censor: '[REDACTED]',
      },
      serializers: {
        req: (req: IncomingMessage) => {
          const serialized = pino.stdSerializers.req(req);
          if (typeof serialized.url === 'string') {
            serialized.url = sanitizeUrl(serialized.url) as string;
          }
          return serialized;
        },
        ...options?.serializers,
      },
      ...options,
    },
    destination,
  );
}

export const logger = createLogger();

