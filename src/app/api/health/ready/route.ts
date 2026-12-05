import { NextResponse } from 'next/server';

import { getConnection, isConnected } from '@/server/db/client';

/**
 * Readiness probe. Verifies the MongoDB Atlas connection is established and
 * the database responds. A failing readiness check keeps traffic away from an
 * instance that cannot serve data.
 */
export async function GET(): Promise<NextResponse> {
  const startedAt = Date.now();

  try {
    const connection = await getConnection();
    await connection.db?.admin().ping();

    return NextResponse.json(
      {
        status: 'ready',
        database: {
          connected: isConnected(),
          pingMs: Date.now() - startedAt,
        },
        timestamp: new Date().toISOString(),
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      {
        status: 'not_ready',
        database: {
          connected: false,
          error: 'Database connection failed.',
        },
        timestamp: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}
