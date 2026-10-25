import nodemailer, { type Transporter, type TransportOptions } from 'nodemailer';
import { config, type Config } from '../../config/env.js';

export interface ValidatedSmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

export function validateSmtpConfig(cfg: Config = config): ValidatedSmtpConfig {
  const isProd = cfg.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';
  const missing: string[] = [];

  if (!cfg.SMTP_HOST?.trim()) missing.push('SMTP_HOST');
  if (!cfg.SMTP_PORT) missing.push('SMTP_PORT');
  if (!cfg.SMTP_USER?.trim()) missing.push('SMTP_USER');
  if (!cfg.SMTP_PASS?.trim()) missing.push('SMTP_PASS');
  if (!cfg.SMTP_FROM?.trim()) missing.push('SMTP_FROM');

  if (isProd && missing.length > 0) {
    throw new Error(
      `Missing required SMTP configuration in production: ${missing.join(', ')}`,
    );
  }

  return {
    host: cfg.SMTP_HOST?.trim() || 'localhost',
    port: cfg.SMTP_PORT || 2525,
    user: cfg.SMTP_USER?.trim() || '',
    pass: cfg.SMTP_PASS?.trim() || '',
    from: cfg.SMTP_FROM?.trim() || 'no-reply@localhost',
  };
}

export function getSmtpTransportOptions(cfg: Config = config): {
  host: string;
  port: number;
  secure: boolean;
  requireTLS?: boolean;
  auth?: { user: string; pass: string };
} {
  const validated = validateSmtpConfig(cfg);

  // Secure connection rules:
  // Port 465 uses SSL/TLS directly (secure: true).
  // Ports other than 465 (port 2525 Brevo hosted target, 587, 25) start in plain text and upgrade via STARTTLS (secure: false).
  // In production, requireTLS: true is required for non-465 ports so connection fails if TLS is unavailable,
  // preventing silent fallback to plain text.
  const isPort465 = validated.port === 465;
  const isProd = cfg.NODE_ENV === 'production' || process.env.NODE_ENV === 'production';

  return {
    host: validated.host,
    port: validated.port,
    secure: isPort465,
    ...(!isPort465 && isProd ? { requireTLS: true } : {}),
    auth:
      validated.user && validated.pass
        ? { user: validated.user, pass: validated.pass }
        : undefined,
  };
}

export function createSmtpTransport(
  cfg: Config = config,
  overrideOptions?: TransportOptions,
): Transporter {
  const options = getSmtpTransportOptions(cfg);
  return nodemailer.createTransport({
    ...options,
    ...overrideOptions,
  });
}
