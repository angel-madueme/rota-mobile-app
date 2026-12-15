import { config } from '../../config/env.js';

export type EmailTemplateType =
  | 'VERIFY_EMAIL'
  | 'MAGIC_LINK'
  | 'PASSWORD_RESET'
  | 'SIGNUP_EXISTING_ACCOUNT'
  | 'TEAM_INVITE';

export interface EmailTemplateContext {
  teamName?: string;
  inviterEmail?: string;
  role?: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  link: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildEmailLink(
  type: EmailTemplateType,
  token: string,
  baseUrl: string = config.PUBLIC_BASE_URL,
): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const encodedToken = encodeURIComponent(token.trim());

  if (type === 'PASSWORD_RESET') {
    return `${cleanBase}/l/reset?token=${encodedToken}`;
  }

  if (type === 'TEAM_INVITE') {
    return `${cleanBase}/l/invite?token=${encodedToken}`;
  }

  if (type === 'SIGNUP_EXISTING_ACCOUNT') {
    return token.trim() ? `${cleanBase}/l/magic?token=${encodedToken}` : `${cleanBase}/l/magic`;
  }

  // Both VERIFY_EMAIL and MAGIC_LINK use the /l/magic landing route (decision record 0002)
  return `${cleanBase}/l/magic?token=${encodedToken}`;
}

export function renderEmailTemplate(
  type: EmailTemplateType,
  token: string,
  baseUrl: string = config.PUBLIC_BASE_URL,
  context?: EmailTemplateContext,
): RenderedEmail {
  const link = buildEmailLink(type, token, baseUrl);

  let subject: string;
  let headline: string;
  let bodyText: string;
  let buttonLabel: string;
  let reasonText: string;

  switch (type) {
    case 'VERIFY_EMAIL':
      subject = 'Verify your email for Rota';
      headline = 'Verify your email';
      bodyText = 'Please verify your email address to complete your Rota account setup.';
      buttonLabel = 'Verify Email';
      reasonText = 'If you did not sign up for Rota, you can safely ignore this email.';
      break;

    case 'MAGIC_LINK':
      subject = 'Log in to Rota';
      headline = 'Log in to Rota';
      bodyText = 'Click the button below to log in to your Rota account on this device.';
      buttonLabel = 'Log In';
      reasonText = 'If you did not request this magic link, you can safely ignore this email.';
      break;

    case 'PASSWORD_RESET':
      subject = 'Reset your Rota password';
      headline = 'Reset your password';
      bodyText = 'We received a request to reset your password. Click the button below to set a new password.';
      buttonLabel = 'Reset Password';
      reasonText = 'If you did not request a password reset, you can safely ignore this email.';
      break;

    case 'SIGNUP_EXISTING_ACCOUNT':
      subject = 'Someone tried to sign up for Rota with your email';
      headline = 'Someone tried to sign up';
      bodyText = 'We received a sign-up request for a Rota account with your email address. Because you already have an account, no new account was created. You can log in using the button below:';
      buttonLabel = 'Log In to Rota';
      reasonText = 'If you did not attempt to sign up or log in, you can safely ignore this email. Your account remains secure.';
      break;

    case 'TEAM_INVITE': {
      const teamName = context?.teamName?.trim() || 'your team';
      const roleLabel = context?.role === 'MANAGER' ? 'Manager' : 'Staff';
      const inviterPart = context?.inviterEmail?.trim()
        ? `${context.inviterEmail.trim()} invited you`
        : 'You are invited';
      subject = `Join ${teamName} on Rota`;
      headline = `Join ${teamName} on Rota`;
      bodyText = `${inviterPart} to join ${teamName} on Rota as ${roleLabel}. Accept this invite within 7 days to get started.`;
      buttonLabel = 'Accept Invite';
      reasonText = 'This invite expires in 7 days. If you were not expecting an invite, you can safely ignore this email.';
      break;
    }
  }

  const safeSubject = escapeHtml(subject);
  const safeHeadline = escapeHtml(headline);
  const safeBodyText = escapeHtml(bodyText);
  const safeButtonLabel = escapeHtml(buttonLabel);
  const safeReasonText = escapeHtml(reasonText);
  const safeLink = escapeHtml(link);
  const safeToken = escapeHtml(token.trim());

  const fallbackTextLine =
    type === 'TEAM_INVITE'
      ? 'If the button above does not work, copy the code below and paste it into the "Paste invite code" box in the Rota app.'
      : 'Open this link on your phone:';

  const fallbackHtmlLine =
    type === 'TEAM_INVITE'
      ? 'If the button above does not work, copy the code below and paste it into the &quot;Paste invite code&quot; box in the Rota app.'
      : "If the button above does not work, copy and paste this link into your phone's browser:";

  const text =
    type === 'TEAM_INVITE'
      ? [
          `Rota: ${headline}`,
          '',
          bodyText,
          '',
          fallbackTextLine,
          '',
          token.trim(),
          '',
          reasonText,
        ].join('\n')
      : [
          `Rota: ${headline}`,
          '',
          bodyText,
          '',
          fallbackTextLine,
          link,
          '',
          reasonText,
        ].join('\n');

  const htmlFallbackContent =
    type === 'TEAM_INVITE'
      ? `<div style="margin: 0 0 24px; padding: 16px; background-color: #F2F3FA; border: 1px solid #E2E8F0; border-radius: 12px; text-align: left;">
                <span style="display: block; font-family: 'Courier New', Courier, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 16px; line-height: 1.4; font-weight: 600; color: #0F172A; word-break: break-all; user-select: all; -webkit-user-select: all;">${safeToken}</span>
              </div>`
      : `<p style="margin: 0 0 24px; font-size: 13px; word-break: break-all; color: #0EACCC;">
                <a href="${safeLink}" style="color: #0EACCC; text-decoration: underline;">
                  ${safeLink}
                </a>
              </p>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F7FBFC; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #F7FBFC; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 520px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px; padding: 32px;" cellspacing="0" cellpadding="0">
          <tr>
            <td>
              <h1 style="margin: 0 0 16px; font-size: 20px; font-weight: 600; color: #0F172A; line-height: 1.3;">
                ${safeHeadline}
              </h1>
              <p style="margin: 0 0 24px; font-size: 15px; line-height: 1.5; color: #0F172A;">
                ${safeBodyText}
              </p>
              <div style="margin: 28px 0;">
                <a href="${safeLink}" style="display: inline-block; background-color: #0EACCC; color: #FFFFFF; padding: 12px 24px; border-radius: 9999px; text-decoration: none; font-size: 15px; font-weight: 600; text-align: center;">
                  ${safeButtonLabel}
                </a>
              </div>
              <p style="margin: 24px 0 8px; font-size: 13px; color: #64748B;">
                ${fallbackHtmlLine}
              </p>
              ${htmlFallbackContent}
              <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 24px 0 16px;">
              <p style="margin: 0; font-size: 12px; line-height: 1.4; color: #64748B;">
                ${safeReasonText}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html, link };
}
