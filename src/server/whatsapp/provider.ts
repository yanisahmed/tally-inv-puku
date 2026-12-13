import 'server-only';

import { getServerEnv } from '@/server/env';
import { MetaCloudProvider } from '@/server/whatsapp/meta-cloud-provider';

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
  /** The kind of message, so a provider can pick the right template. */
  kind: string;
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
  const env = getServerEnv();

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
let providerIsReal = false;
let providerIsOverridden = false;

/**
 * The active provider.
 *
 * A real provider is used as soon as the deployment is configured, so the
 * merchant does not have to change any code to start sending. The choice is
 * re-made whenever the configuration changes, so turning the provider on does
 * not need a restart.
 */
export function getWhatsappProvider(): WhatsappProvider {
  if (providerIsOverridden && provider) {
    return provider;
  }

  const configured = isWhatsappConfigured();

  if (!provider || providerIsReal !== configured) {
    provider = configured ? new MetaCloudProvider() : new RecordingProvider();
    providerIsReal = configured;
  }

  return provider;
}

/**
 * Test seam: replace the active provider.
 *
 * A provider set this way is kept until it is cleared, so a test provider is
 * not replaced by the configured one.
 */
export function setWhatsappProvider(next: WhatsappProvider | null): void {
  provider = next;
  providerIsOverridden = next !== null;
}
