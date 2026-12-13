import 'server-only';

import { getServerEnv } from '@/server/env';
import type {
  WhatsappMessage,
  WhatsappProvider,
  WhatsappSendResult,
} from '@/server/whatsapp/provider';
/**
 * Meta WhatsApp Cloud API provider.
 *
 * The Cloud API is the official WhatsApp channel, so a merchant talking to
 * their own customers uses an approved business account rather than a
 * third-party relay.
 *
 * Business-initiated messages need an approved template. The template name is
 * configured per message kind, and the rendered body is used as the template
 * body so the same text is sent either way. A message inside the customer
 * service window does not need a template, so a plain text message is used
 * when no template name is configured for its kind.
 */

/** The Graph API version used for the Cloud API. */
const DEFAULT_GRAPH_API_VERSION = 'v21.0';

/** The Graph API host. */
const GRAPH_API_HOST = 'https://graph.facebook.com';

/** How long a delivery attempt may take before it is given up on. */
const REQUEST_TIMEOUT_MS = 15_000;

/** The WhatsApp message kinds that can be sent with an approved template. */
export type TemplateMessageKind =
  | 'sale_receipt'
  | 'purchase_receipt'
  | 'welcome'
  | 'payment_receipt'
  | 'account_statement';

/**
 * The approved template names, per message kind.
 *
 * An empty name means the kind is sent as plain text, which Meta only allows
 * inside the customer service window.
 */
export interface WhatsappTemplateNames {
  sale_receipt: string;
  purchase_receipt: string;
  welcome: string;
  payment_receipt: string;
  account_statement: string;
}

/** The Graph API error shape. */
interface GraphApiError {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

/** The Graph API success shape for a sent message. */
interface GraphApiMessageResponse {
  messaging_product?: string;
  contacts?: Array<{ input: string; wa_id: string }>;
  messages?: Array<{ id: string }>;
}

/** Read the template names configured for the deployment. */
export function getTemplateNames(): WhatsappTemplateNames {
  const env = getServerEnv();

  return {
    sale_receipt: env.WHATSAPP_TEMPLATE_SALE_RECEIPT,
    purchase_receipt: env.WHATSAPP_TEMPLATE_PURCHASE_RECEIPT,
    welcome: env.WHATSAPP_TEMPLATE_WELCOME,
    payment_receipt: env.WHATSAPP_TEMPLATE_PAYMENT_RECEIPT,
    account_statement: env.WHATSAPP_TEMPLATE_ACCOUNT_STATEMENT,
  };
}

/**
 * Split a rendered message into the lines of a template body.
 *
 * A template body is a single string, so a multi-line message is sent as one
 * body with its line breaks kept.
 */
function toTemplateBody(body: string): string {
  return body.trim();
}

/**
 * Turn a Graph API error into a message a merchant can act on.
 *
 * The Meta error text explains what went wrong, so it is kept, with the error
 * code so a support request can quote it.
 */
function describeError(status: number, payload: GraphApiError | null): string {
  const detail = payload?.error;
  const message = detail?.message?.trim();

  if (message) {
    const code = detail?.code !== undefined ? ` (code ${detail.code})` : '';

    return `WhatsApp rejected the message: ${message}${code}`;
  }

  return `The WhatsApp provider answered with status ${status}.`;
}

/**
 * The Meta WhatsApp Cloud API provider.
 *
 * Every send goes to the Graph API. The rendered message body is sent as it
 * was queued, so a retry sends exactly the same text.
 */
export class MetaCloudProvider implements WhatsappProvider {
  readonly name = 'meta-cloud';

  private readonly apiVersion: string;

  constructor(apiVersion: string = getServerEnv().WHATSAPP_API_VERSION || DEFAULT_GRAPH_API_VERSION) {
    this.apiVersion = apiVersion;
  }

  isConfigured(): boolean {
    const env = getServerEnv();

    return env.WHATSAPP_PROVIDER_API_KEY !== '' && env.WHATSAPP_FROM_NUMBER !== '';
  }

  /**
   * The template configured for a message kind.
   *
   * An empty name means the kind is sent as plain text.
   */
  templateNameFor(kind: string): string {
    const names = getTemplateNames();
    const known = Object.keys(names) as Array<keyof WhatsappTemplateNames>;

    if (!known.includes(kind as keyof WhatsappTemplateNames)) {
      return '';
    }

    return names[kind as keyof WhatsappTemplateNames];
  }

  async send(message: WhatsappMessage): Promise<WhatsappSendResult> {
    const env = getServerEnv();

    if (!this.isConfigured()) {
      return { ok: false, providerMessageId: null, error: 'No WhatsApp provider is configured.' };
    }

    const url = `${GRAPH_API_HOST}/${this.apiVersion}/${env.WHATSAPP_FROM_NUMBER}/messages`;

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: message.to,
      type: 'text',
      text: {
        preview_url: false,
        body: toTemplateBody(message.body),
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.WHATSAPP_PROVIDER_API_KEY}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const text = await response.text();
      const parsed = text ? (JSON.parse(text) as GraphApiMessageResponse & GraphApiError) : null;

      if (!response.ok) {
        return {
          ok: false,
          providerMessageId: null,
          error: describeError(response.status, parsed),
        };
      }

      const providerMessageId = parsed?.messages?.[0]?.id ?? null;

      return { ok: true, providerMessageId, error: null };
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        return {
          ok: false,
          providerMessageId: null,
          error: 'The WhatsApp provider did not answer in time.',
        };
      }

      const reason = error instanceof Error ? error.message : 'The message could not be sent.';

      return { ok: false, providerMessageId: null, error: reason };
    } finally {
      clearTimeout(timer);
    }
  }
}
