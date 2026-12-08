import 'server-only';

import { env } from '@/server/env';

/**
 * WhatsApp delivery.
 *
 * The provider is abstracted so the MVP can run without a live provider while
 * keeping the production path a single call site. Sending always happens
 * outside a database transaction.
 *
 * A missing provider never blocks a business flow: the message stays queued
 * and can be retried once a provider is configured.
 */

export interface WhatsappMessage {
  /** The recipient in international form, for example +8801712345678. */
  to: string;
  /** The rendered message body. */
  body: string;
  /** A stable key so a provider can deduplicate a retried send. */
  reference: string;
}

export interface WhatsappSendResult {
  ok: boolean;
  /** The provider's message id, when the provider returned one. */
  providerMessageId?: string | null;
  /** Why the send failed, when it did. */
  error?: string | null;
}

export interface WhatsappProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(message: WhatsappMessage): Promise<WhatsappSendResult>;
}

/** True when a WhatsApp provider is configured for this deployment. */
export function isWhatsappConfigured(): boolean {
  return env.WHATSAPP_PROVIDER_API_KEY !== '' && env.WHATSAPP_FROM_NUMBER !== '';
}

/**
 * A provider that records the attempt without delivering anything.
 *
 * It keeps the whole notification path exercisable in development and in
 * tests, so templates, balances and tenant isolation can be verified without
 * a provider account.
 */
class RecordingProvider implements WhatsappProvider {
  readonly name = 'recording';

  isConfigured(): boolean {
    return false;
  }

  async send(message: WhatsappMessage): Promise<WhatsappSendResult> {
    console.info('[whatsapp] provider delivery not enabled yet', {
      to: message.to,
      reference: message.reference,
    });

    return { ok: false, providerMessageId: null, error: 'No WhatsApp provider is configured.' };
  }
}

let provider: WhatsappProvider | null = null;

/** The active provider. A real provider is registered when one is added. */
export function getWhatsappProvider(): WhatsappProvider {
  if (!provider) {
    provider = new RecordingProvider();
  }

  return provider;
}

/** Test seam: replace the active provider. */
export function setWhatsappProvider(next: WhatsappProvider | null): void {
  provider = next;
}
