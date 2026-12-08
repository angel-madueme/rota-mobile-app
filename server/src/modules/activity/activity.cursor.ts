import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { MAX_ACTIVITY_CURSOR_LENGTH } from './activity.constants.js';

export interface ActivityPosition {
  createdAt: Date;
  id: string;
}

const positionSchema = z.object({
  t: z.string().datetime({ precision: 3 }),
  i: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
}).strict();

function signature(position: string, secret: string): Buffer {
  // Separate cursor signatures from other uses of the existing server secret.
  return createHmac('sha256', secret)
    .update('rota.activity.cursor.v1\0')
    .update(position)
    .digest();
}

export function encodeActivityCursor(position: ActivityPosition, secret: string): string {
  const encoded = Buffer.from(JSON.stringify({
    t: position.createdAt.toISOString(),
    i: position.id,
  })).toString('base64url');
  return encoded + '.' + signature(encoded, secret).toString('base64url');
}

export function decodeActivityCursor(raw: string, secret: string): ActivityPosition {
  try {
    if (raw.length > MAX_ACTIVITY_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(raw)) {
      throw new Error('Invalid format');
    }
    const [encoded, signed] = raw.split('.');
    const received = Buffer.from(signed, 'base64url');
    const expected = signature(encoded, secret);
    if (received.toString('base64url') !== signed || received.length !== expected.length ||
        !timingSafeEqual(received, expected)) {
      throw new Error('Invalid signature');
    }
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.toString('base64url') !== encoded) throw new Error('Invalid encoding');
    const position = positionSchema.parse(JSON.parse(bytes.toString('utf8')));
    const createdAt = new Date(position.t);
    if (createdAt.toISOString() !== position.t) throw new Error('Invalid timestamp');
    return { createdAt, id: position.i };
  } catch {
    // Never return cursor contents or parser errors.
    throw new AppError('VALIDATION_ERROR', 400, 'Cursor is not valid');
  }
}
