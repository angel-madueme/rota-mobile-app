export interface PushTicketResult {
  ok: boolean;
  ticketId?: string;
  error?: string;
  errorCode?: string;
}

export interface PushReceiptResult {
  found: boolean;
  status?: 'ok' | 'error';
  error?: string;
  errorCode?: string;
}

export function maskPushToken(token: string): string {
  if (!token) return '';
  const prefix = token.slice(0, 8);
  return `${prefix}...`;
}

export function parsePushTicketResponse(body: unknown): PushTicketResult {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid response body: expected object' };
  }

  const obj = body as Record<string, unknown>;

  if (Array.isArray(obj.errors) && obj.errors.length > 0) {
    const err = obj.errors[0] as Record<string, unknown>;
    return {
      ok: false,
      error: typeof err.message === 'string' ? err.message : 'Unknown Expo push error',
      errorCode: typeof err.code === 'string' ? err.code : undefined,
    };
  }

  const rawData = obj.data;
  const ticket = Array.isArray(rawData) ? rawData[0] : rawData;

  if (!ticket || typeof ticket !== 'object') {
    return { ok: false, error: 'No ticket returned in response data' };
  }

  const ticketObj = ticket as Record<string, unknown>;

  if (ticketObj.status === 'ok' && typeof ticketObj.id === 'string') {
    return {
      ok: true,
      ticketId: ticketObj.id,
    };
  }

  if (ticketObj.status === 'error') {
    const details = ticketObj.details as Record<string, unknown> | undefined;
    return {
      ok: false,
      error: typeof ticketObj.message === 'string' ? ticketObj.message : 'Push ticket returned error status',
      errorCode: typeof details?.error === 'string' ? details.error : undefined,
    };
  }

  return { ok: false, error: 'Unexpected ticket status or format' };
}

export function parsePushReceiptResponse(body: unknown, ticketId: string): PushReceiptResult {
  if (!body || typeof body !== 'object') {
    return { found: false, error: 'Invalid response body: expected object' };
  }

  const obj = body as Record<string, unknown>;

  if (Array.isArray(obj.errors) && obj.errors.length > 0) {
    const err = obj.errors[0] as Record<string, unknown>;
    return {
      found: false,
      error: typeof err.message === 'string' ? err.message : 'Unknown Expo receipt error',
      errorCode: typeof err.code === 'string' ? err.code : undefined,
    };
  }

  const data = obj.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') {
    return { found: false };
  }

  const receipt = data[ticketId] as Record<string, unknown> | undefined;
  if (!receipt || typeof receipt !== 'object') {
    return { found: false };
  }

  if (receipt.status === 'ok') {
    return {
      found: true,
      status: 'ok',
    };
  }

  if (receipt.status === 'error') {
    const details = receipt.details as Record<string, unknown> | undefined;
    return {
      found: true,
      status: 'error',
      error: typeof receipt.message === 'string' ? receipt.message : 'Receipt returned error',
      errorCode: typeof details?.error === 'string' ? details.error : undefined,
    };
  }

  return {
    found: true,
    status: 'error',
    error: 'Unrecognized receipt format',
  };
}

export interface PushSendArgs {
  token: string;
  waitSeconds: number;
  title?: string;
  body?: string;
  route?: string;
  dryRun: boolean;
}

export function parsePushSendArgs(argv: string[]): PushSendArgs {
  const args = argv.filter((arg) => arg !== '--');
  let token = '';
  let waitSeconds = 30;
  let title = 'Rota Shift Reminder (Spike S2)';
  let body = 'Your shift is scheduled for tomorrow at 08:00 (Channel: SHIFT_CHANGES)';
  let route = 'shift/spike-s2-test-shift';
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--token' && args[i + 1]) {
      token = args[i + 1];
      i++;
    } else if (arg.startsWith('--token=')) {
      token = arg.slice('--token='.length);
    } else if (arg === '--wait' && args[i + 1]) {
      const parsed = parseInt(args[i + 1], 10);
      if (!isNaN(parsed) && parsed >= 0) {
        waitSeconds = parsed;
      }
      i++;
    } else if (arg.startsWith('--wait=')) {
      const parsed = parseInt(arg.slice('--wait='.length), 10);
      if (!isNaN(parsed) && parsed >= 0) {
        waitSeconds = parsed;
      }
    } else if (arg === '--title' && args[i + 1]) {
      title = args[i + 1];
      i++;
    } else if (arg === '--body' && args[i + 1]) {
      body = args[i + 1];
      i++;
    } else if (arg === '--route' && args[i + 1]) {
      route = args[i + 1];
      i++;
    } else if (!arg.startsWith('-') && !token) {
      token = arg;
    }
  }

  return { token, waitSeconds, title, body, route, dryRun };
}
