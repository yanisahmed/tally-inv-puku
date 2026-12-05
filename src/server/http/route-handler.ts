import { NextResponse } from 'next/server';

import { resolveRequestId, toErrorResponse } from '@/server/http/error-response';

/**
 * Wrapper for route handlers. It normalises the response shape, attaches a
 * request id, and converts thrown domain errors into the standard envelope.
 */
export function withErrorHandling<Args extends unknown[]>(
  handler: (request: Request, ...args: Args) => Promise<Response>,
): (request: Request, ...args: Args) => Promise<Response> {
  return async (request: Request, ...args: Args) => {
    const requestId = resolveRequestId(request.headers);

    try {
      const response = await handler(request, ...args);
      response.headers.set('x-request-id', requestId);
      return response;
    } catch (error: unknown) {
      return toErrorResponse(error, requestId);
    }
  };
}

/** JSON success response with a consistent envelope and request id. */
export function jsonOk<T>(data: T, requestId: string, status = 200): NextResponse {
  return NextResponse.json({ data, requestId }, { status });
}

/** JSON response for a created resource. */
export function jsonCreated<T>(data: T, requestId: string): NextResponse {
  return jsonOk(data, requestId, 201);
}

/** Empty successful response. */
export function noContent(requestId: string): NextResponse {
  return new NextResponse(null, { status: 204, headers: { 'x-request-id': requestId } });
}
