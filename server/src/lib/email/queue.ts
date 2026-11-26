import { Transporter } from 'nodemailer';
import { config } from '../../config/env.js';
import { logger } from '../logger.js';
import { createSmtpTransport } from './transport.js';
import { renderEmailTemplate, EmailTemplateType } from './templates.js';

export interface EmailJobData {
  to: string;
  template: EmailTemplateType;
  token: string;
  teamName?: string;
  inviterEmail?: string;
  role?: 'MANAGER' | 'STAFF';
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

export class EmailQueue {
  private transporter: Transporter;
  private from: string;
  private pendingJobs = new Set<Promise<unknown>>();

  constructor(options?: { transporter?: Transporter; from?: string }) {
    this.transporter = options?.transporter ?? createSmtpTransport();
    this.from = options?.from ?? (config.SMTP_FROM || 'no-reply@localhost');
  }

  setTransporter(transporter: Transporter): void {
    this.transporter = transporter;
  }

  setFrom(from: string): void {
    this.from = from;
  }

  getTransporter(): Transporter {
    return this.transporter;
  }

  /**
   * BullMQ-compatible interface: add(name, data).
   * Dispatches asynchronously outside the HTTP request tick, never throwing to caller.
   */
  async add(name: string, data: EmailJobData): Promise<void> {
    let resolveJob!: () => void;
    const jobPromise = new Promise<void>((resolve) => {
      resolveJob = resolve;
    });
    this.pendingJobs.add(jobPromise);

    setImmediate(async () => {
      try {
        await this.processJob(name, data);
      } catch (err: unknown) {
        // Double safety net: never let an unhandled rejection escape
        logger.error(
          {
            event: 'email_unhandled_error',
            jobName: name,
            template: data.template,
            error: err instanceof Error ? err.message : String(err),
          },
          'Unexpected error in asynchronous email worker',
        );
      } finally {
        this.pendingJobs.delete(jobPromise);
        resolveJob();
      }
    });
  }

  /**
   * Waits for all currently pending asynchronous background email jobs to complete.
   * Useful for deterministic testing and graceful teardown.
   */
  async drain(): Promise<void> {
    while (this.pendingJobs.size > 0) {
      await Promise.all(Array.from(this.pendingJobs));
    }
  }

  /**
   * Processes an email job. Catches all transport errors, logs failures safely without tokens
   * or full email addresses, and returns boolean success.
   */
  async processJob(name: string, data: EmailJobData): Promise<boolean> {
    const maskedTo = maskEmail(data.to);
    const templateType = data.template;

    try {
      const email = renderEmailTemplate(templateType, data.token, config.PUBLIC_BASE_URL, {
        teamName: data.teamName,
        inviterEmail: data.inviterEmail,
        role: data.role,
      });

      await this.transporter.sendMail({
        from: this.from,
        to: data.to,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });

      logger.info(
        {
          event: 'email_sent',
          jobName: name,
          template: templateType,
          recipient: maskedTo,
        },
        'Email sent successfully',
      );
      return true;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      // Strictly redact tokens and plain email address from error log
      logger.error(
        {
          event: 'email_send_failed',
          jobName: name,
          template: templateType,
          recipient: maskedTo,
          error: errorMsg,
        },
        'Failed to deliver email in background dispatcher',
      );
      return false;
    }
  }
}

export const emailQueue = new EmailQueue();
export const defaultEmailQueue = emailQueue;
