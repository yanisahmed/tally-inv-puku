import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { REPLICA_SET_URI, integrationDatabaseName, isTestDatabaseAvailable } from '../setup';

/**
 * The outbox dispatcher route.
 *
 * The route has no signed-in merchant, so it is protected by a shared secret.
 * These tests cover that check, because a route that accepted any caller
 * would let a stranger send messages to a merchant's customers.
 *
 * The environment is pointed at the throwaway test database before any server
 * module is imported, because the server env is validated and cached at module
 * load time.
 */
process.env.MONGODB_URI = REPLICA_SET_URI;
process.env.MONGODB_DB_NAME = integrationDatabaseName;
process.env.MONGODB_TEST_DB_NAME = integrationDatabaseName;

const available = await isTestDatabaseAvailable();
const describeIfAvailable = available ? describe : describe.skip;

const { resetServerEnvCache } = await import('@/server/env');
const { POST } = await import('@/app/api/whatsapp/dispatch/route');
const { getConnection, closeConnection } = await import('@/server/db/client');

function request(headers: Record<string, string> = {}, body: unknown = {}) {
  return new Request('http://localhost/api/whatsapp/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describeIfAvailable('whatsapp dispatch route', () => {
  beforeAll(async () => {
    await getConnection();
  });

  afterAll(async () => {
    await closeConnection();
  });

  afterEach(() => {
    process.env.WHATSAPP_DISPATCH_SECRET = '';
    process.env.CRON_SECRET = '';
    resetServerEnvCache();
  });

  it('refuses a call with no secret configured', async () => {
    const response = await POST(request({ Authorization: 'Bearer anything' }));

    expect(response.status).toBe(422);
  });

  it('refuses a call with the wrong secret', async () => {
    process.env.WHATSAPP_DISPATCH_SECRET = 'the-right-secret';
    resetServerEnvCache();

    const response = await POST(request({ Authorization: 'Bearer the-wrong-secret' }));

    expect(response.status).toBe(401);
  });

  it('refuses a call with no secret at all', async () => {
    process.env.WHATSAPP_DISPATCH_SECRET = 'the-right-secret';
    resetServerEnvCache();

    const response = await POST(request());

    expect(response.status).toBe(401);
  });

  it('refuses a call that does not use the bearer scheme', async () => {
    process.env.WHATSAPP_DISPATCH_SECRET = 'the-right-secret';
    resetServerEnvCache();

    const response = await POST(request({ Authorization: 'the-right-secret' }));

    expect(response.status).toBe(401);
  });

  it('accepts the cron secret when no dedicated secret is set', async () => {
    process.env.WHATSAPP_DISPATCH_SECRET = '';
    process.env.CRON_SECRET = 'the-cron-secret';
    resetServerEnvCache();

    // The queue is empty, so the dispatch succeeds and sends nothing.
    const response = await POST(request({ Authorization: 'Bearer the-cron-secret' }));

    expect(response.status).toBe(200);

    const payload = (await response.json()) as { data?: { claimed?: number } };

    expect(payload.data?.claimed).toBe(0);
  });
});
