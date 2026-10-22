import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildMagicLink,
  maskEmail,
  buildSpikeEmail,
  SPIKE_S3_DEMO_TOKEN,
  SPIKE_S3_EMAIL_SUBJECT,
} from '../src/lib/email/spike-link-email.js';
import { runSpikeS3SendEmail } from '../src/scripts/spike-s3-send-email.js';

describe('Spike S3 Email Helpers', () => {
  describe('buildMagicLink', () => {
    it('rejects a base URL that does not start with https://', () => {
      expect(() => buildMagicLink('http://example.com')).toThrow(/Base URL must start with https:\/\//);
      expect(() => buildMagicLink('ftp://example.com')).toThrow(/Base URL must start with https:\/\//);
      expect(() => buildMagicLink('example.com')).toThrow(/Base URL must start with https:\/\//);
      expect(() => buildMagicLink('')).toThrow(/Base URL is required/);
    });

    it('handles a base URL with a trailing slash or multiple slashes', () => {
      const link1 = buildMagicLink('https://example.com/');
      expect(link1).toBe('https://example.com/l/magic?token=spike-s3-demo-token');

      const link2 = buildMagicLink('https://example.com///');
      expect(link2).toBe('https://example.com/l/magic?token=spike-s3-demo-token');
    });

    it('URL-encodes the token parameter', () => {
      const token = 'token with spaces & symbols=123+456';
      const link = buildMagicLink('https://example.com', token);
      expect(link).toBe(`https://example.com/l/magic?token=${encodeURIComponent(token)}`);
      expect(link).toContain('token%20with%20spaces%20%26%20symbols%3D123%2B456');
    });

    it('uses the default demo token when none is provided', () => {
      const link = buildMagicLink('https://app.rota.internal');
      expect(link).toBe(`https://app.rota.internal/l/magic?token=${SPIKE_S3_DEMO_TOKEN}`);
    });
  });

  describe('maskEmail', () => {
    it('masks standard recipient showing first 2 characters, then ***@domain', () => {
      expect(maskEmail('devtest.isyoma@gmail.com')).toBe('de***@gmail.com');
      expect(maskEmail('angel@example.com')).toBe('an***@example.com');
    });

    it('handles short usernames gracefully', () => {
      expect(maskEmail('a@domain.com')).toBe('a***@domain.com');
      expect(maskEmail('ab@domain.com')).toBe('ab***@domain.com');
    });

    it('handles malformed emails', () => {
      expect(maskEmail('notanemail')).toBe('***');
      expect(maskEmail('')).toBe('***');
    });
  });

  describe('buildSpikeEmail', () => {
    it('produces email subject matching the required spike subject', () => {
      const email = buildSpikeEmail('https://example.com/l/magic?token=test');
      expect(email.subject).toBe(SPIKE_S3_EMAIL_SUBJECT);
      expect(email.subject).toBe('Rota Spike S3: open this link on your phone');
    });

    it('contains the exact link in both text and HTML versions', () => {
      const targetLink = 'https://example.com/l/magic?token=demo-xyz';
      const email = buildSpikeEmail(targetLink);

      // Plain text check
      expect(email.text).toContain(targetLink);

      // HTML check: clickable link and full text
      expect(email.html).toContain(`href="${targetLink}"`);
      expect(email.html).toContain(targetLink);
    });
  });

  describe('spike-s3-send-email CLI dry-run', () => {
    let consoleLogSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
      consoleLogSpy.mockRestore();
    });

    it('dry-run prints subject, masked recipient, and link without touching SMTP', async () => {
      await runSpikeS3SendEmail([
        '--to',
        'tester.user@domain.com',
        '--base-url',
        'https://my-rota-spike.vercel.app',
        '--dry-run',
      ]);

      const logged = consoleLogSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).toContain('=== Spike S3 Email (DRY RUN) ===');
      expect(logged).toContain('Subject:        Rota Spike S3: open this link on your phone');
      expect(logged).toContain('Recipient:      te***@domain.com');
      expect(logged).toContain('https://my-rota-spike.vercel.app/l/magic?token=spike-s3-demo-token');
      expect(logged).toContain('Dry run successful. No email sent and no SMTP connection attempted.');
    });
  });
});
