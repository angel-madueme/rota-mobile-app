import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import {
  buildMagicLink,
  maskEmail,
  buildSpikeEmail,
  SPIKE_S3_DEMO_TOKEN,
} from '../lib/email/spike-link-email.js';

interface CliArgs {
  to?: string;
  baseUrl?: string;
  dryRun: boolean;
}

function parseArgs(args: string[]): CliArgs {
  const parsed: CliArgs = { dryRun: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--to' && i + 1 < args.length) {
      parsed.to = args[++i];
    } else if (arg === '--base-url' && i + 1 < args.length) {
      parsed.baseUrl = args[++i];
    } else if (arg === '--dry-run') {
      parsed.dryRun = true;
    }
  }
  return parsed;
}

export async function runSpikeS3SendEmail(rawArgs: string[] = process.argv.slice(2)): Promise<void> {
  const args = parseArgs(rawArgs);

  if (!args.to || !args.baseUrl) {
    console.error('Usage: npm run spike:s3:send -- --to <address> --base-url <https URL> [--dry-run]');
    process.exit(1);
  }

  let link: string;
  try {
    link = buildMagicLink(args.baseUrl, SPIKE_S3_DEMO_TOKEN);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Invalid base URL: ${msg}`);
    process.exit(1);
  }

  const email = buildSpikeEmail(link);
  const maskedTo = maskEmail(args.to);

  if (args.dryRun) {
    console.log('=== Spike S3 Email (DRY RUN) ===');
    console.log(`Subject:        ${email.subject}`);
    console.log(`Recipient:      ${maskedTo}`);
    console.log(`Generated Link: ${link}`);
    console.log('Status:         Dry run successful. No email sent and no SMTP connection attempted.');
    return;
  }

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM } = config;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !EMAIL_FROM) {
    console.error('Missing required SMTP configuration in environment. Please verify SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and EMAIL_FROM.');
    process.exit(1);
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  try {
    await transporter.verify();
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string; response?: string };
    const cleanMsg = error.message || error.code || 'Failed to authenticate or connect to SMTP server';
    console.error(`SMTP Verification Failed: ${cleanMsg}`);
    process.exit(1);
  }

  try {
    const info = await transporter.sendMail({
      from: EMAIL_FROM,
      to: args.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });

    console.log('=== Spike S3 Email Sent ===');
    console.log(`Recipient:  ${maskedTo}`);
    console.log(`Link:       ${link}`);
    console.log(`Message ID: ${info.messageId}`);
    console.log('SMTP_PASS:  set');
  } catch (err: unknown) {
    const error = err as { message?: string };
    console.error(`Failed to send email: ${error.message || 'Unknown error'}`);
    process.exit(1);
  }
}

// Only auto-run when invoked directly from CLI
if (process.argv[1]?.endsWith('spike-s3-send-email.ts') || process.argv[1]?.endsWith('spike-s3-send-email.js')) {
  runSpikeS3SendEmail().catch((err) => {
    console.error('Unexpected error:', err);
    process.exit(1);
  });
}
