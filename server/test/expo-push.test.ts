import { describe, it, expect } from 'vitest';
import {
  maskPushToken,
  parsePushTicketResponse,
  parsePushReceiptResponse,
  parsePushSendArgs,
} from '../src/lib/expo-push/push-parser.js';

describe('maskPushToken', () => {
  it('masks token showing at most first 12 characters', () => {
    const fullToken = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';
    const masked = maskPushToken(fullToken);
    expect(masked).toBe('ExponentPush...');
    expect(masked.startsWith('ExponentPush')).toBe(true);
    expect(masked.length).toBeLessThan(fullToken.length);
  });

  it('handles empty token gracefully', () => {
    expect(maskPushToken('')).toBe('');
  });
});

describe('parsePushTicketResponse', () => {
  it('parses a successful ticket response with ticket id', () => {
    const raw = {
      data: [{ status: 'ok', id: '260e0a58-86d7-4c28-91e8-7e3e070d65b7' }],
    };
    const res = parsePushTicketResponse(raw);
    expect(res.ok).toBe(true);
    expect(res.ticketId).toBe('260e0a58-86d7-4c28-91e8-7e3e070d65b7');
  });

  it('parses single object data instead of array', () => {
    const raw = {
      data: { status: 'ok', id: 'ticket-12345' },
    };
    const res = parsePushTicketResponse(raw);
    expect(res.ok).toBe(true);
    expect(res.ticketId).toBe('ticket-12345');
  });

  it('parses a ticket error response with DeviceNotRegistered detail', () => {
    const raw = {
      data: [
        {
          status: 'error',
          message: '"ExponentPushToken[xxx]" is not a registered push notification recipient',
          details: { error: 'DeviceNotRegistered' },
        },
      ],
    };
    const res = parsePushTicketResponse(raw);
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('DeviceNotRegistered');
    expect(res.error).toContain('not a registered');
  });

  it('parses a top-level error response (e.g. TOO_MANY_REQUESTS)', () => {
    const raw = {
      errors: [
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Rate limit exceeded: 600 requests per second',
        },
      ],
    };
    const res = parsePushTicketResponse(raw);
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('TOO_MANY_REQUESTS');
    expect(res.error).toContain('Rate limit exceeded');
  });

  it('handles malformed body', () => {
    expect(parsePushTicketResponse(null).ok).toBe(false);
    expect(parsePushTicketResponse({}).ok).toBe(false);
  });
});

describe('parsePushReceiptResponse', () => {
  const ticketId = '260e0a58-86d7-4c28-91e8-7e3e070d65b7';

  it('parses successful receipt status: ok', () => {
    const raw = {
      data: {
        [ticketId]: { status: 'ok' },
      },
    };
    const res = parsePushReceiptResponse(raw, ticketId);
    expect(res.found).toBe(true);
    expect(res.status).toBe('ok');
    expect(res.error).toBeUndefined();
  });

  it('parses receipt with status: error and DeviceNotRegistered', () => {
    const raw = {
      data: {
        [ticketId]: {
          status: 'error',
          message: 'The recipient device is not registered with FCM',
          details: { error: 'DeviceNotRegistered' },
        },
      },
    };
    const res = parsePushReceiptResponse(raw, ticketId);
    expect(res.found).toBe(true);
    expect(res.status).toBe('error');
    expect(res.errorCode).toBe('DeviceNotRegistered');
    expect(res.error).toContain('not registered');
  });

  it('returns found: false when ticketId is not present in data (receipt pending)', () => {
    const raw = {
      data: {
        'some-other-id': { status: 'ok' },
      },
    };
    const res = parsePushReceiptResponse(raw, ticketId);
    expect(res.found).toBe(false);
  });

  it('handles top-level receipt API errors', () => {
    const raw = {
      errors: [{ code: 'INTERNAL_ERROR', message: 'Expo service unavailable' }],
    };
    const res = parsePushReceiptResponse(raw, ticketId);
    expect(res.found).toBe(false);
    expect(res.errorCode).toBe('INTERNAL_ERROR');
  });
});

describe('parsePushSendArgs', () => {
  it('parses positional token and defaults', () => {
    const parsed = parsePushSendArgs(['ExponentPushToken[abc]']);
    expect(parsed.token).toBe('ExponentPushToken[abc]');
    expect(parsed.waitSeconds).toBe(30);
  });

  it('parses --token flag and custom wait seconds', () => {
    const parsed = parsePushSendArgs(['--token', 'ExponentPushToken[xyz]', '--wait', '5']);
    expect(parsed.token).toBe('ExponentPushToken[xyz]');
    expect(parsed.waitSeconds).toBe(5);
  });

  it('handles npm forwarded arguments (-- --token)', () => {
    const parsed = parsePushSendArgs(['--', '--token=ExponentPushToken[xyz]', '--wait=10']);
    expect(parsed.token).toBe('ExponentPushToken[xyz]');
    expect(parsed.waitSeconds).toBe(10);
  });
});
