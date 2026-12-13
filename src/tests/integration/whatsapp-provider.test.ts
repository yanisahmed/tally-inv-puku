import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Meta WhatsApp Cloud API provider.
 *
 * The provider talks to the Graph API over HTTP, so the network call is
 * replaced and the request is inspected.
 */

const { resetServerEnvCache } = await import('@/server/env');
const { MetaCloudProvider } = await import('@/server/whatsapp/meta-cloud-provider');

function configureEnv(overrides: Record<string, string> = {}) {
  process.env.WHATSAPP_PROVIDER_API_KEY = 'test-access-token';
  process.env.WHATSAPP_FROM_NUMBER = '106540352242922';
  process.env.WHATSAPP_API_VERSION = 'v21.0';
  process.env.WHATSAPP_TEMPLATE_SALE_RECEIPT = '';
  process.env.WHATSAPP_TEMPLATE_PURCHASE_RECEIPT = '';
  process.env.WHATSAPP_TEMPLATE_WELCOME = '';
  process.env.WHATSAPP_TEMPLATE_PAYMENT_RECEIPT = '';
  process.env.WHATSAPP_TEMPLATE_ACCOUNT_STATEMENT = '';

  for (const [key, value] of Object.entries(overrides)) {
    process.env[key] = value;
  }

  resetServerEnvCache();
}

interface CapturedRequest {
  url: string;
  init: RequestInit;
}

/** Replace fetch and capture the request that was made. */
function captureFetch(response: unknown, ok = true, status = 200) {
  const captured: CapturedRequest[] = [];

  const spy = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });

    return {
      ok,
      status,
      text: async () => JSON.stringify(response),
    } as Response;
  });

  vi.stubGlobal('fetch', spy);

  return captured;
}

describe('meta cloud provider', () => {
  beforeEach(() => {
    configureEnv();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetServerEnvCache();
  });

  it('is configured when the token and the number are present', () => {
    const provider = new MetaCloudProvider();

    expect(provider.isConfigured()).toBe(true);
    expect(provider.name).toBe('meta-cloud');
  });

  it('is not configured without an access token', () => {
    configureEnv({ WHATSAPP_PROVIDER_API_KEY: '' });

    const provider = new MetaCloudProvider();

    expect(provider.isConfigured()).toBe(false);
  });

  it('sends the message to the Graph API with a bearer token', async () => {
    const captured = captureFetch({
      messaging_product: 'whatsapp',
      messages: [{ id: 'wamid.ABC123' }],
    });

    const provider = new MetaCloudProvider();

    const result = await provider.send({
      to: '+8801712345678',
      body: 'Thank you for your purchase.',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    expect(result.ok).toBe(true);
    expect(result.providerMessageId).toBe('wamid.ABC123');
    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe(
      'https://graph.facebook.com/v21.0/106540352242922/messages',
    );

    const headers = captured[0].init.headers as Record<string, string>;

    expect(headers.Authorization).toBe('Bearer test-access-token');
    expect(headers['Content-Type']).toBe('application/json');

    const payload = JSON.parse(String(captured[0].init.body));

    expect(payload.messaging_product).toBe('whatsapp');
    expect(payload.recipient_type).toBe('individual');
    expect(payload.to).toBe('+8801712345678');
    expect(payload.type).toBe('text');
    expect(payload.text.body).toBe('Thank you for your purchase.');
  });

  it('keeps the line breaks of a multi line message', async () => {
    const captured = captureFetch({ messages: [{ id: 'wamid.ABC123' }] });

    const provider = new MetaCloudProvider();

    await provider.send({
      to: '+8801712345678',
      body: 'Line one\nLine two',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    const payload = JSON.parse(String(captured[0].init.body));

    expect(payload.text.body).toBe('Line one\nLine two');
  });

  it('reports the reason the provider rejected a message', async () => {
    captureFetch(
      {
        error: {
          message: 'Invalid parameter',
          code: 100,
          type: 'OAuthException',
        },
      },
      false,
      400,
    );

    const provider = new MetaCloudProvider();

    const result = await provider.send({
      to: '+8801712345678',
      body: 'Hello',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    expect(result.ok).toBe(false);
    expect(result.providerMessageId).toBeNull();
    expect(result.error).toContain('Invalid parameter');
    expect(result.error).toContain('100');
  });

  it('reports a status when the provider answers without a body', async () => {
    const spy = vi.fn(async () => ({ ok: false, status: 502, text: async () => '' }) as Response);

    vi.stubGlobal('fetch', spy);

    const provider = new MetaCloudProvider();

    const result = await provider.send({
      to: '+8801712345678',
      body: 'Hello',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('502');
  });

  it('reports a failure when the request throws', async () => {
    const spy = vi.fn(async () => {
      throw new Error('The network is unreachable.');
    });

    vi.stubGlobal('fetch', spy);

    const provider = new MetaCloudProvider();

    const result = await provider.send({
      to: '+8801712345678',
      body: 'Hello',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('The network is unreachable.');
  });

  it('refuses to send when the provider is not configured', async () => {
    configureEnv({ WHATSAPP_PROVIDER_API_KEY: '' });

    const spy = vi.fn();

    vi.stubGlobal('fetch', spy);

    const provider = new MetaCloudProvider();

    const result = await provider.send({
      to: '+8801712345678',
      body: 'Hello',
      reference: 'sale:1:sale_receipt',
      kind: 'sale_receipt',
    });

    expect(result.ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('reads the template name configured for a message kind', () => {
    configureEnv({ WHATSAPP_TEMPLATE_SALE_RECEIPT: 'tally_sale_receipt' });

    const provider = new MetaCloudProvider();

    expect(provider.templateNameFor('sale_receipt')).toBe('tally_sale_receipt');
    expect(provider.templateNameFor('welcome')).toBe('');
    expect(provider.templateNameFor('unknown_kind')).toBe('');
  });
});
