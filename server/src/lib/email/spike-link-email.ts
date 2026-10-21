/**
 * Pure helper module for Spike S3 email link building and formatting.
 */

export const SPIKE_S3_DEMO_TOKEN = 'spike-s3-demo-token';
export const SPIKE_S3_EMAIL_SUBJECT = 'Rota Spike S3: open this link on your phone';

export function buildMagicLink(baseUrl: string, token: string = SPIKE_S3_DEMO_TOKEN): string {
  if (!baseUrl || !baseUrl.trim()) {
    throw new Error('Base URL is required');
  }
  const trimmed = baseUrl.trim();
  if (!trimmed.startsWith('https://')) {
    throw new Error('Base URL must start with https://');
  }
  const cleanBase = trimmed.replace(/\/+$/, '');
  const encodedToken = encodeURIComponent(token);
  return `${cleanBase}/l/magic?token=${encodedToken}`;
}

export function maskEmail(email: string): string {
  if (!email || typeof email !== 'string') return '***';
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx === -1) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function buildSpikeEmail(link: string): { subject: string; text: string; html: string } {
  const subject = SPIKE_S3_EMAIL_SUBJECT;
  const text = [
    'Rota Spike S3',
    '',
    'Open this link on your phone to test the deep link flow:',
    link,
    '',
    'If the app is installed, this will redirect to rota://spike-s3.',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${subject}</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 24px; color: #111;">
  <h2 style="margin-top: 0;">Rota Spike S3</h2>
  <p>Open this link on your phone to test the deep link flow:</p>
  <p style="margin: 20px 0;">
    <a href="${link}" style="display: inline-block; padding: 12px 24px; background-color: #0066cc; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Open in Rota</a>
  </p>
  <p style="color: #666; font-size: 14px; margin-top: 24px;">Full URL:</p>
  <p style="font-size: 14px; word-break: break-all; color: #0066cc;">
    <a href="${link}">${link}</a>
  </p>
  <p style="font-size: 12px; color: #888; margin-top: 32px;">
    Spike S3 test email. If the app is installed, this opens the spike-s3 screen.
  </p>
</body>
</html>`;

  return { subject, text, html };
}
