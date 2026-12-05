import 'server-only';

import mongoose, { type Connection, type ClientSession } from 'mongoose';

import { env } from '@/server/env';

/**
 * Mongoose connection management for MongoDB Atlas on Vercel.
 *
 * Atlas is a replica set, so multi-document transactions are available in every
 * environment. The connection is cached on `globalThis` so a warm serverless
 * instance reuses the pool instead of opening a new one per request.
 */

interface MongooseCache {
  connection: Connection | null;
  promise: Promise<Connection> | null;
}

const globalForMongoose = globalThis as typeof globalThis & {
  __tallyMongoose?: MongooseCache;
};

const cache: MongooseCache = globalForMongoose.__tallyMongoose ?? {
  connection: null,
  promise: null,
};

globalForMongoose.__tallyMongoose = cache;

/** Mongoose connection options tuned for Atlas and serverless reuse. */
function connectionOptions(): mongoose.ConnectOptions {
  return {
    dbName: env.MONGODB_DB_NAME,
    maxPoolSize: 10,
    minPoolSize: 1,
    maxIdleTimeMS: 60_000,
    serverSelectionTimeoutMS: 10_000,
    retryWrites: true,
    retryReads: true,
    autoIndex: env.NODE_ENV !== 'production',
  };
}

/** Resolve the shared connection, opening one on first use. */
export async function getConnection(): Promise<Connection> {
  if (cache.connection && cache.connection.readyState === 1) {
    return cache.connection;
  }

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(env.MONGODB_URI, connectionOptions())
      .then((mongooseInstance) => {
        const connection = mongooseInstance.connection;
        cache.connection = connection;
        return connection;
      })
      .catch((error: unknown) => {
        cache.promise = null;
        throw error;
      });
  }

  return cache.promise;
}

/** True when the shared connection is established. */
export function isConnected(): boolean {
  return cache.connection?.readyState === 1;
}

/** Close the connection. Used by tests and graceful shutdown. */
export async function closeConnection(): Promise<void> {
  cache.promise = null;

  if (cache.connection) {
    await cache.connection.close();
    cache.connection = null;
  }
}

/**
 * Run a callback inside a MongoDB transaction.
 *
 * Transient transaction errors are retried a bounded number of times with
 * jitter. Validation and business-rule failures are never retried.
 */
export async function withTransaction<T>(
  callback: (session: ClientSession) => Promise<T>,
  options: { maxRetries?: number; label?: string } = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const connection = await getConnection();

  let attempt = 0;

  for (;;) {
    const session = await connection.startSession();

    try {
      let result: T;

      await session.withTransaction(
        async () => {
          result = await callback(session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        },
      );

      return result!;
    } catch (error: unknown) {
      if (attempt < maxRetries && isTransientTransactionError(error)) {
        attempt += 1;
        await delay(50 * attempt + Math.floor(Math.random() * 50));
        continue;
      }

      throw error;
    } finally {
      await session.endSession();
    }
  }
}

/** True when the error is a transient transaction error worth retrying. */
export function isTransientTransactionError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as { errorLabels?: string[]; code?: number; hasErrorLabel?: (label: string) => boolean };

  if (Array.isArray(candidate.errorLabels)) {
    if (candidate.errorLabels.includes('TransientTransactionError')) {
      return true;
    }
  }

  if (typeof candidate.hasErrorLabel === 'function' && candidate.hasErrorLabel('TransientTransactionError')) {
    return true;
  }

  return candidate.code === 112;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { mongoose };
export type { ClientSession };
