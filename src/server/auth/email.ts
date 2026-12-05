import 'server-only';

import { env } from '@/server/env';

/**
 * Transactional email delivery.
 *
 * The provider is abstracted so the MVP can run without a live provider while
 * keeping the production path a single call site. Email sending always happens
 * outside a database transaction.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** True when a transactional email provider is configured. */
export function isEmailConfigured(): boolean {
  return env.EMAIL_PROVIDER_API_KEY !== '' && env.EMAIL_FROM !== '';
}

/**
 * Send an email. Returns false when no provider is configured so a missing
 * provider never blocks a user-facing flow.
 */
export async function sendEmail(_message: EmailMessage): Promise<boolean> {
  if (!isEmailConfigured()) {
    return false;
  }

  // The provider integration is intentionally deferred until an account is
  // selected. In the meantime the call site is explicit and the delivery
  // result is observable through the boolean return value.
  console.info('[email] provider delivery not enabled yet', {
    to: _message.to,
    subject: _message.subject,
  });

  return false;
}

/** Build the password reset email for a merchant. */
export function buildPasswordResetEmail(to: string, resetUrl: string): EmailMessage {
  return {
    to,
    subject: 'Reset your password',
    text: [
      'A password reset was requested for your account.',
      '',
      'Open the link below to choose a new password:',
      resetUrl,
      '',
      'The link expires in 30 minutes and can only be used once.',
      'If you did not request this, you can safely ignore this email.',
    ].join('\n'),
  };
}
