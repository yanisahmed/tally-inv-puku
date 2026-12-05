import { NextResponse } from 'next/server';

/**
 * Liveness probe. Confirms the process is running and able to serve requests.
 * It deliberately does not touch the database so a database blip does not
 * cause the platform to restart healthy instances.
 */
export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    { status: 200 },
  );
}
