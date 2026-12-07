import 'server-only';

import mongoose, { type Connection } from 'mongoose';

import { env } from '@/server/env';

/**
 * Mongoose connection management and connection guard for MongoDB Atlas.
 *
 * Atlas is a replica set, so multi-document transactions are available in every
 * environment. The connection is cached on `globalThis` so a warm serverless
 * instance reuses the pool instead of opening a new one per request.
 *
 * The connection guard lives here as well. Mongoose buffers operations issued
 * before `connect()` resolves and fails them with a buffering timeout once the
 * buffer window closes. On a cold serverless instance the very first request
 * would hit that path, so every schema waits for the shared connection before
 * an operation runs.
 *
 * Both the guard and the connection live in this module because every model
 * imports it. That guarantees the guard is installed before any schema is
 * compiled, whatever order the modules are evaluated in.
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
      .then(async (mongooseInstance) => {
        const connection = mongooseInstance.connection;
        cache.connection = connection;

        await syncIndexes();

        return connection;
      })
      .catch((error: unknown) => {
        cache.promise = null;
        throw error;
      });
  }

  return cache.promise;
}

/**
 * Create the declared indexes.
 *
 * `autoIndex` is off in production so a cold instance never rebuilds indexes on
 * every request. The unique constraints on email, session tokens, document
 * numbers and idempotency keys are what enforce data integrity, so they are
 * synced once when the connection is first opened.
 */
async function syncIndexes(): Promise<void> {
  try {
    const modelNames = Object.keys(mongoose.models);

    await Promise.all(
      modelNames.map(async (modelName) => {
        const model = mongoose.models[modelName];

        if (model) {
          await model.createIndexes();
        }
      }),
    );
  } catch (error: unknown) {
    console.error('Failed to sync database indexes.', error);
  }
}

/** True when the shared connection is established. */
export function isConnected(): boolean {
  return cache.connection?.readyState === 1;
}

/** Close the shared connection. Used by tests and graceful shutdown. */
export async function closeSharedConnection(): Promise<void> {
  cache.promise = null;

  if (cache.connection) {
    await cache.connection.close();
    cache.connection = null;
  }
}

/**
 * Ensure the shared connection is open before a model operation.
 *
 * A model query issued before `mongoose.connect()` resolves is buffered by
 * Mongoose and fails with a buffering timeout once the buffer window closes.
 * The connection guard routes every model operation through this function, so
 * a cold serverless instance never issues a query against an unopened
 * connection.
 */
export async function ensureConnected(): Promise<void> {
  await getConnection();
}

const QUERY_HOOKS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'countDocuments',
  'distinct',
  'deleteMany',
  'deleteOne',
  'updateMany',
  'updateOne',
] as const;

interface GuardedSchema extends mongoose.Schema {
  __tallyGuarded?: boolean;
}

/**
 * Make a schema's operations wait for the shared connection.
 *
 * Every model calls this before it is compiled. Applying it to the schema
 * directly is reliable: the model registry can hand back an already compiled
 * model, which would bypass any interception of the model factory.
 */
export function applyConnectionGuard(schema: mongoose.Schema): mongoose.Schema {
  const guarded = schema as GuardedSchema;

  if (guarded.__tallyGuarded) {
    return schema;
  }

  guarded.__tallyGuarded = true;

  schema.pre('save', { document: true, query: false }, async function waitForConnection() {
    await ensureConnected();
  });

  schema.pre([...QUERY_HOOKS], { document: false, query: true }, async function waitForConnection() {
    await ensureConnected();
  });

  return schema;
}
