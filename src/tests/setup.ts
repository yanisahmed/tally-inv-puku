import { randomBytes } from 'node:crypto';

import { beforeEach, vi } from 'vitest';

/**
 * Test defaults.
 *
 * The environment is stubbed so server modules can be imported without a real
 * Atlas connection. When a local replica set is reachable the integration suite
 * points Mongoose at it with a throwaway database name, so multi-document
 * transactions behave exactly as they do on Atlas.
 */
export const REPLICA_SET_URI =
  process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018/?replicaSet=rs0';

process.env.MONGODB_URI ??= 'mongodb+srv://[REDACTED]@cluster.example.mongodb.net/?retryWrites=true&w=majority';
process.env.MONGODB_DB_NAME ??= 'tally_inventory_test';
process.env.MONGODB_TEST_DB_NAME ??= 'tally_inventory_test';
process.env.AUTH_SECRET ??= 'test-secret-value-that-is-at-least-32-chars-long';

/**
 * The database the service layer connects to. A unique name per run keeps
 * parallel runs isolated and guarantees test data never mixes with a real
 * business database.
 */
export const integrationDatabaseName = `tally_it_${randomBytes(6).toString('hex')}_test`;

/** True when a replica-set database is reachable for integration tests. */
export async function isTestDatabaseAvailable(): Promise<boolean> {
  try {
    const { MongoClient } = await import('mongodb');
    const probe = new MongoClient(REPLICA_SET_URI, { serverSelectionTimeoutMS: 3000 });

    await probe.connect();
    await probe.close();

    return true;
  } catch {
    return false;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
});
