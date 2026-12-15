import { describe, it, expect, vi } from 'vitest';
import type { Transporter } from 'nodemailer';
import {
  validateSmtpConfig,
  getSmtpTransportOptions,
  createSmtpTransport,
  renderEmailTemplate,
  buildEmailLink,
  EmailQueue,
  maskEmail,
} from '../src/lib/email/index.js';
import { logger } from '../src/lib/logger.js';

describe('Email Service Tests (Phase 2)', () => {
  describe('SMTP Transport Configuration & Validation', () => {
    it('throws clear startup error naming missing SMTP variables in production mode', () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        const emptyConfig = {
          NODE_ENV: 'production' as const,
          PORT: 3000,
          PUBLIC_BASE_URL: 'https://api.example.com',
          APP_SCHEME: 'rota',
          SHARD_COUNT: 2,
          REDIS_URL: 'redis://localhost:6379',
          JWT_ACCESS_SECRET: 'a'.repeat(32),
          RUN_WORKERS: false,
          CACHE_ENABLED: true,
        };

        expect(() => validateSmtpConfig(emptyConfig)).toThrow(
          /Missing required SMTP configuration in production: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM/,
        );
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('sets secure: false for port 2525 (Brevo) and secure: true for port 465 in development', () => {
      const brevoConfig = {
        NODE_ENV: 'development' as const,
        PORT: 3000,
        PUBLIC_BASE_URL: 'http://localhost:3000',
        APP_SCHEME: 'rota',
        SHARD_COUNT: 2,
        REDIS_URL: 'redis://localhost:6379',
        JWT_ACCESS_SECRET: 'dev-secret-placeholder',
        RUN_WORKERS: false,
        CACHE_ENABLED: true,
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_PORT: 2525,
        SMTP_USER: 'test-user',
        SMTP_PASS: 'test-pass',
        SMTP_FROM: 'no-reply@example.com',
      };

      const brevoValidated = validateSmtpConfig(brevoConfig);
      expect(brevoValidated.port).toBe(2525);
      expect(brevoValidated.host).toBe('smtp-relay.brevo.com');

      const brevoOpts = getSmtpTransportOptions(brevoConfig);
      expect(brevoOpts.port).toBe(2525);
      expect(brevoOpts.secure).toBe(false);
      expect(brevoOpts.requireTLS).toBeUndefined();

      const brevoTransport = createSmtpTransport(brevoConfig);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(brevoTransport.options.secure).toBe(false);

      const tlsConfig = { ...brevoConfig, SMTP_PORT: 465 };
      const tlsOpts = getSmtpTransportOptions(tlsConfig);
      expect(tlsOpts.port).toBe(465);
      expect(tlsOpts.secure).toBe(true);
      expect(tlsOpts.requireTLS).toBeUndefined();

      const tlsTransport = createSmtpTransport(tlsConfig);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(tlsTransport.options.secure).toBe(true);
    });

    it('requires encryption in production: sets requireTLS: true for port 2525 and secure: true for port 465', () => {
      const prodConfig = {
        NODE_ENV: 'production' as const,
        PORT: 3000,
        PUBLIC_BASE_URL: 'https://api.example.com',
        APP_SCHEME: 'rota',
        SHARD_COUNT: 2,
        REDIS_URL: 'redis://localhost:6379',
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        RUN_WORKERS: false,
        CACHE_ENABLED: true,
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_PORT: 2525,
        SMTP_USER: 'prod-user',
        SMTP_PASS: 'prod-pass',
        SMTP_FROM: 'no-reply@example.com',
      };

      // Port 2525 in production: secure is false (STARTTLS), but requireTLS is mandatory true
      const port2525Opts = getSmtpTransportOptions(prodConfig);
      expect(port2525Opts.port).toBe(2525);
      expect(port2525Opts.secure).toBe(false);
      expect(port2525Opts.requireTLS).toBe(true);

      const port2525Transport = createSmtpTransport(prodConfig);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(port2525Transport.options.secure).toBe(false);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(port2525Transport.options.requireTLS).toBe(true);

      // Port 465 in production: secure is true (direct TLS)
      const port465Config = { ...prodConfig, SMTP_PORT: 465 };
      const port465Opts = getSmtpTransportOptions(port465Config);
      expect(port465Opts.port).toBe(465);
      expect(port465Opts.secure).toBe(true);
      expect(port465Opts.requireTLS).toBeUndefined();

      const port465Transport = createSmtpTransport(port465Config);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(port465Transport.options.secure).toBe(true);
      // @ts-expect-error accessing nodemailer internal options for test verification
      expect(port465Transport.options.requireTLS).toBeUndefined();
    });
  });

  describe('Email Templates & Link Generation', () => {
    const baseUrl = 'https://api.rota.test';
    const testToken = 'secret-token-xyz123';

    it('renders VERIFY_EMAIL template pointing to /l/magic with clean design tone', () => {
      const rendered = renderEmailTemplate('VERIFY_EMAIL', testToken, baseUrl);
      expect(rendered.subject).toBe('Verify your email for Rota');
      expect(rendered.link).toBe(`${baseUrl}/l/magic?token=${testToken}`);
      expect(rendered.text).toContain(`${baseUrl}/l/magic?token=${testToken}`);
      expect(rendered.html).toContain('href="https://api.rota.test/l/magic?token=secret-token-xyz123"');
      expect(rendered.html).toContain('#0EACCC'); // Design system primary brand color
      expect(rendered.html).toContain('Plus Jakarta Sans'); // Design system font
      expect(rendered.html).toContain('border-radius: 16px'); // Design system card radius
      expect(rendered.html).toContain('Verify Email');
    });

    it('renders MAGIC_LINK template pointing to /l/magic', () => {
      const rendered = renderEmailTemplate('MAGIC_LINK', testToken, baseUrl);
      expect(rendered.subject).toBe('Log in to Rota');
      expect(rendered.link).toBe(`${baseUrl}/l/magic?token=${testToken}`);
      expect(rendered.text).toContain(`${baseUrl}/l/magic?token=${testToken}`);
      expect(rendered.html).toContain('Log In');
    });

    it('renders PASSWORD_RESET template pointing to /l/reset', () => {
      const rendered = renderEmailTemplate('PASSWORD_RESET', testToken, baseUrl);
      expect(rendered.subject).toBe('Reset your Rota password');
      expect(rendered.link).toBe(`${baseUrl}/l/reset?token=${testToken}`);
      expect(rendered.text).toContain(`${baseUrl}/l/reset?token=${testToken}`);
      expect(rendered.html).toContain('Reset Password');
    });

    it('renders SIGNUP_EXISTING_ACCOUNT template with sign-in link and without token', () => {
      const rendered = renderEmailTemplate('SIGNUP_EXISTING_ACCOUNT', '', baseUrl);
      expect(rendered.subject).toBe('Someone tried to sign up for Rota with your email');
      expect(rendered.link).toBe(`${baseUrl}/l/magic`);
      expect(rendered.text).toContain(`${baseUrl}/l/magic`);
      expect(rendered.html).toContain('Log In to Rota');
      expect(rendered.html).toContain('Someone tried to sign up');
      expect(rendered.html).toContain('Plus Jakarta Sans');
    });

    it('renders pill-shaped (border-radius: 9999px) CTA buttons across all email templates, shows the plain invite code fallback in TEAM_INVITE, and keeps other templates unchanged', () => {
      const inviteExpectedTextFallback =
        'If the button above does not work, copy the code below and paste it into the "Paste invite code" box in the Rota app.';
      const inviteExpectedHtmlFallback =
        'If the button above does not work, copy the code below and paste it into the &quot;Paste invite code&quot; box in the Rota app.';
      const defaultHtmlFallback =
        "If the button above does not work, copy and paste this link into your phone's browser:";

      for (const type of [
        'VERIFY_EMAIL',
        'MAGIC_LINK',
        'PASSWORD_RESET',
        'SIGNUP_EXISTING_ACCOUNT',
      ] as const) {
        const rendered = renderEmailTemplate(type, testToken, baseUrl);
        expect(rendered.html).toContain('border-radius: 9999px;');
        expect(rendered.html).toContain('background-color: #0EACCC; color: #FFFFFF; padding: 12px 24px; border-radius: 9999px;');
        expect(rendered.html).toContain(defaultHtmlFallback);
        expect(rendered.text).toContain('Open this link on your phone:');
      }

      const inviteRendered = renderEmailTemplate('TEAM_INVITE', testToken, baseUrl, {
        teamName: 'Harbour Bistro',
        inviterEmail: 'owner@harbour.test',
        role: 'STAFF',
      });
      expect(inviteRendered.html).toContain('border-radius: 9999px;');
      expect(inviteRendered.html).toContain('Accept Invite');
      expect(inviteRendered.html).toContain(`href="${inviteRendered.link}"`);
      expect(inviteRendered.html).toContain(inviteExpectedHtmlFallback);
      expect(inviteRendered.html).toContain(`>${testToken}<`);
      expect(inviteRendered.html).toContain('background-color: #F2F3FA; border: 1px solid #E2E8F0; border-radius: 12px; text-align: left;');
      expect(inviteRendered.html).toContain('user-select: all;');
      expect(inviteRendered.html).toContain('word-break: break-all;');

      // Ensure code is not wrapped in an anchor, no printed fallback link or old wording remains, and no icon/image appears
      const anchorCount = (inviteRendered.html.match(/<a\b/g) ?? []).length;
      expect(anchorCount).toBe(1);
      expect(inviteRendered.html).not.toContain(`>${inviteRendered.link}<`);
      expect(inviteRendered.html).not.toContain('<img');
      expect(inviteRendered.html).not.toContain('<svg');
      expect(inviteRendered.html).not.toContain("phone's browser");
      expect(inviteRendered.html).not.toContain('Paste invite link');

      expect(inviteRendered.text).toContain(`\n\n${inviteExpectedTextFallback}\n\n${testToken}\n\n`);
      expect(inviteRendered.text).not.toContain(inviteRendered.link);
      expect(inviteRendered.text).not.toContain("phone's browser");
      expect(inviteRendered.text).not.toContain('Paste invite link');
    });

    it('safely encodes tokens with special characters in link', () => {
      const specialToken = 'token+with/special=chars?&';
      const link = buildEmailLink('MAGIC_LINK', specialToken, baseUrl);
      expect(link).toContain(encodeURIComponent(specialToken));
      expect(link).not.toContain('+with/special');
    });
  });

  describe('In-Process EmailQueue & Error Handling', () => {
    it('dispatches emails through fake transporter without throwing', async () => {
      const sentMails: Array<Record<string, unknown>> = [];
      const fakeTransporter = {
        sendMail: vi.fn(async (options: Record<string, unknown>) => {
          sentMails.push(options);
          return { messageId: 'fake-id-123' };
        }),
      } as unknown as Transporter;

      const queue = new EmailQueue({
        transporter: fakeTransporter,
        from: 'no-reply@rota.test',
      });

      const success = await queue.processJob('send-email', {
        to: 'employee@example.com',
        template: 'MAGIC_LINK',
        token: 'auth-token-123',
      });

      expect(success).toBe(true);
      expect(sentMails.length).toBe(1);
      expect(sentMails[0].from).toBe('no-reply@rota.test');
      expect(sentMails[0].to).toBe('employee@example.com');
      expect(sentMails[0].subject).toBe('Log in to Rota');
      expect(sentMails[0].text).toContain('/l/magic?token=auth-token-123');
    });

    it('swallows transport errors, returns false, and does not leak token or full email in logs', async () => {
      const failingTransporter = {
        sendMail: vi.fn(async () => {
          throw new Error('SMTP connection timed out on port 2525');
        }),
      } as unknown as Transporter;

      const queue = new EmailQueue({
        transporter: failingTransporter,
        from: 'no-reply@rota.test',
      });

      const logErrorSpy = vi.spyOn(logger, 'error');

      const rawToken = 'super-secret-token-value-never-log-this';
      const recipient = 'confidential-user@example.com';

      // Does not throw into caller
      const success = await queue.processJob('send-email', {
        to: recipient,
        template: 'PASSWORD_RESET',
        token: rawToken,
      });

      expect(success).toBe(false);

      // Verify logger call
      expect(logErrorSpy).toHaveBeenCalled();
      const lastCall = logErrorSpy.mock.calls[logErrorSpy.mock.calls.length - 1];
      const logContext = lastCall[0] as Record<string, unknown>;

      // 1. Must NOT contain plain token
      expect(JSON.stringify(logContext)).not.toContain(rawToken);

      // 2. Must NOT contain full raw email
      expect(JSON.stringify(logContext)).not.toContain(recipient);

      // 3. Must contain masked recipient
      expect(logContext.recipient).toBe(maskEmail(recipient));
      expect(logContext.recipient).toBe('co***@example.com');

      logErrorSpy.mockRestore();
    });

    it('add() method runs asynchronously without blocking or throwing', async () => {
      let dispatched = false;
      const fakeTransporter = {
        sendMail: vi.fn(async () => {
          dispatched = true;
          return { messageId: 'fake-id' };
        }),
      } as unknown as Transporter;

      const queue = new EmailQueue({ transporter: fakeTransporter });

      // Calling add resolves immediately
      await queue.add('send-email', {
        to: 'async@example.com',
        template: 'VERIFY_EMAIL',
        token: 'async-token-777',
      });

      // Wait a tick for setImmediate
      await new Promise((resolve) => setImmediate(resolve));
      expect(dispatched).toBe(true);
    });
  });
});
