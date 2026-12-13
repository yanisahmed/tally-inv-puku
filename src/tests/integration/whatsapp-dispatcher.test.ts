import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { REPLICA_SET_URI, integrationDatabaseName, isTestDatabaseAvailable } from '../setup';

/**
 * The WhatsApp outbox dispatcher.
 *
 * The dispatcher is what turns a queued message into a sent one, so the
 * tests drive it against a real database with a stubbed provider.
 */

process.env.MONGODB_URI = REPLICA_SET_URI;
process.env.MONGODB_DB_NAME = integrationDatabaseName;
process.env.MONGODB_TEST_DB_NAME = integrationDatabaseName;

const available = await isTestDatabaseAvailable();
const describeIfAvailable = available ? describe : describe.skip;

if (!available) {
  console.warn(
    '[integration] No replica-set MongoDB reachable. Set MONGODB_TEST_URI to run the integration suite.',
  );
}

const { WhatsappMessageModel } = await import('@/server/db/models/whatsapp-message.model');
const { dispatchQueuedMessages } = await import(
  '@/server/services/whatsapp-dispatcher-service'
);
const { setWhatsappProvider } = await import('@/server/whatsapp/provider');
const { closeConnection, getConnection } = await import('@/server/db/client');
const { ObjectId } = await import('mongodb');

/** A provider that records what it was asked to send. */
class StubProvider {
  readonly name = 'stub';

  readonly sent: Array<{ to: string; body: string; reference: string; kind: string }> = [];

  shouldFail = false;

  isConfigured(): boolean {
    return true;
  }

  async send(message: { to: string; body: string; reference: string; kind: string }) {
    this.sent.push(message);

    if (this.shouldFail) {
      return { ok: false, providerMessageId: null, error: 'The provider refused the message.' };
    }

    return { ok: true, providerMessageId: `wamid.${this.sent.length}`, error: null };
  }
}

describeIfAvailable('whatsapp dispatcher', () => {
  let businessId: string;
  let provider: StubProvider;

  beforeAll(async () => {
    await getConnection();

    const business = await (await import('@/server/db/models/business.model')).BusinessModel.create({
      name: 'Dispatch Shop',
      ownerName: 'Dispatch Owner',
      phone: '01712345678',
      slug: `dispatch-shop-${Date.now()}`,
      status: 'active',
    });

    businessId = String(business._id);
  });

  beforeEach(async () => {
    provider = new StubProvider();
    setWhatsappProvider(provider);

    await WhatsappMessageModel.deleteMany({ businessId });
  });

  afterAll(async () => {
    setWhatsappProvider(null);
    await WhatsappMessageModel.deleteMany({ businessId });
    await closeConnection();
  });

  /** Queue a message that is waiting to be sent. */
  async function queueMessage(overrides: Record<string, unknown> = {}) {
    return WhatsappMessageModel.create({
      businessId,
      kind: 'sale_receipt',
      counterpartyType: 'customer',
      counterpartyId: '6b1d4b1ac47c09c92e8cd903',
      counterpartyName: 'Rafiq Customer',
      toPhone: '+8801712345678',
      locale: 'en',
      body: 'Thank you for your purchase.',
      sourceType: 'sale',
      sourceDocumentId: new ObjectId(),
      status: 'queued',
      attempts: 0,
      ...overrides,
    });
  }

  it('sends a queued message and marks it as sent', async () => {
    const message = await queueMessage();

    const result = await dispatchQueuedMessages();

    expect(result.claimed).toBe(1);
    expect(result.sent).toBe(1);
    expect(result.failed).toBe(0);
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0].to).toBe('+8801712345678');
    expect(provider.sent[0].kind).toBe('sale_receipt');

    const stored = await WhatsappMessageModel.findById(message._id).lean();

    expect(stored?.status).toBe('sent');
    expect(stored?.providerMessageId).toBe('wamid.1');
    expect(stored?.sentAt).not.toBeNull();
    expect(stored?.claimedAt).toBeNull();
  });

  it('does not send a message that was already sent', async () => {
    await queueMessage();
    await dispatchQueuedMessages();

    const second = await dispatchQueuedMessages();

    expect(second.claimed).toBe(0);
    expect(second.sent).toBe(0);
    expect(provider.sent).toHaveLength(1);
  });

  it('records the reason a message failed', async () => {
    provider.shouldFail = true;

    const message = await queueMessage();

    const result = await dispatchQueuedMessages();

    expect(result.failed).toBe(1);
    expect(result.sent).toBe(0);

    const stored = await WhatsappMessageModel.findById(message._id).lean();

    expect(stored?.status).toBe('failed');
    expect(stored?.lastError).toContain('The provider refused the message.');
    expect(stored?.attempts).toBe(1);
  });

  it('leaves a message alone once it has used all its attempts', async () => {
    await queueMessage({ attempts: 5 });

    const result = await dispatchQueuedMessages();

    expect(result.claimed).toBe(0);
    expect(provider.sent).toHaveLength(0);
  });

  it('takes back a message that was claimed but never finished', async () => {
    const stale = new Date(Date.now() - 60 * 60_000);

    await queueMessage({ claimedAt: stale });

    const result = await dispatchQueuedMessages();

    expect(result.claimed).toBe(1);
    expect(result.sent).toBe(1);
  });

  it('does not take a message that another dispatcher is sending', async () => {
    await queueMessage({ claimedAt: new Date() });

    const result = await dispatchQueuedMessages();

    expect(result.claimed).toBe(0);
    expect(provider.sent).toHaveLength(0);
  });

  it('sends only the messages of one business when it is asked', async () => {
    await queueMessage();

    const otherBusiness = await (
      await import('@/server/db/models/business.model')
    ).BusinessModel.create({
      name: 'Other Dispatch Shop',
      ownerName: 'Other Owner',
      phone: '01812345678',
      slug: `other-dispatch-shop-${Date.now()}`,
      status: 'active',
    });

    await WhatsappMessageModel.create({
      businessId: String(otherBusiness._id),
      kind: 'sale_receipt',
      counterpartyType: 'customer',
      counterpartyId: '6b1d4b1ac47c09c92e8cd903',
      counterpartyName: 'Rafiq Customer',
      toPhone: '+8801712345678',
      locale: 'en',
      body: 'Another shop.',
      sourceType: 'sale',
      sourceDocumentId: '6b1d4b1ac47c09c92e8cd904',
      status: 'queued',
      attempts: 0,
    });

    const result = await dispatchQueuedMessages({ businessId });

    expect(result.claimed).toBe(1);
    expect(provider.sent).toHaveLength(1);

    await WhatsappMessageModel.deleteMany({ businessId: String(otherBusiness._id) });
  });

  it('sends every queued message of a run', async () => {
    await queueMessage();
    await queueMessage();
    await queueMessage();

    const result = await dispatchQueuedMessages();

    expect(result.claimed).toBe(3);
    expect(result.sent).toBe(3);
    expect(provider.sent).toHaveLength(3);
  });
});
