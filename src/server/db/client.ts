import 'server-only';

import mongoose, { type ClientSession } from 'mongoose';

import { closeSharedConnection, ensureConnected, getConnection, isConnected } from '@/server/db/connection-guard';

/**
 * Database entry point for the application.
 *
 * The connection itself lives in `connection-guard.ts`, which every model
 * imports. Keeping it there means the guard that makes a model operation wait
 * for the connection is installed before any schema is compiled, whatever order
 * the modules are evaluated in.
 */

export { ensureConnected, getConnection, isConnected };

/** Close the connection. Used by tests and graceful shutdown. */
export async function closeConnection(): Promise<void> {
  await closeSharedConnection();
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
