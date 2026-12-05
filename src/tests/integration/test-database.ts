import { randomBytes } from 'node:crypto';

import { MongoClient } from 'mongodb';

/**
 * Integration test database.
 *
 * Tests run against a dedicated replica-set instance so multi-document
 * transactions behave exactly as they do on MongoDB Atlas. The database name
 * always ends in `_test` so a test run can never touch merchant data.
 */

const REPLICA_SET_URI = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27018/?replicaSet=rs0';
const TEST_DB_SUFFIX = '_test';

let client: MongoClient | null = null;

/** True when a replica-set database is reachable for integration tests. */
export async function isTestDatabaseAvailable(): Promise<boolean> {
  try {
    const probe = new MongoClient(REPLICA_SET_URI, {
      serverSelectionTimeoutMS: 3000,
    });

    await probe.connect();
    await probe.close();

    return true;
  } catch {
    return false;
  }
}

/** A unique database name so parallel test runs never collide. */
export function createTestDatabaseName(prefix = 'tally'): string {
  return `${prefix}_${randomBytes(6).toString('hex')}${TEST_DB_SUFFIX}`;
}

/** Shared client for the test run. */
export function getTestClient(): MongoClient {
  if (!client) {
    client = new MongoClient(REPLICA_SET_URI, { serverSelectionTimeoutMS: 10_000 });
  }

  return client;
}

/** Drop every collection in the test database and close the client. */
export async function resetTestDatabase(databaseName: string): Promise<void> {
  const active = getTestClient();

  await active.db(databaseName).dropDatabase();
}

/** Close the shared client at the end of the run. */
export async function closeTestClient(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
  }
}
