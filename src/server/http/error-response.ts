import { randomUUID } from 'node:crypto';

import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

import { ApiError, type ErrorCode, type FieldError } from '@/server/errors';

/** Standard JSON error envelope returned by every API route. */
export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    requestId: string;
    details?: Record<string, unknown>;
  };
}

/** Generate or reuse a request id for log correlation. */
export function resolveRequestId(headers: Headers | undefined): string {
  const provided = headers?.get('x-request-id');

  if (provided && provided.trim() !== '') {
    return provided.trim().slice(0, 128);
  }

  return `req_${randomUUID().replace(/-/g, '')}`;
}

/** Build the standard error response body. */
export function buildErrorEnvelope(
  code: ErrorCode,
  message: string,
  requestId: string,
  fieldErrors?: FieldError[],
  details?: Record<string, unknown>,
): ErrorEnvelope {
  const envelope: ErrorEnvelope = {
    error: {
      code,
      message,
      requestId,
    },
  };

  if (fieldErrors && fieldErrors.length > 0) {
    const grouped: Record<string, string[]> = {};

    for (const fieldError of fieldErrors) {
      grouped[fieldError.field] ??= [];
      grouped[fieldError.field].push(fieldError.message);
    }

    envelope.error.fieldErrors = grouped;
  }

  if (details && Object.keys(details).length > 0) {
    envelope.error.details = details;
  }

  return envelope;
}

/** Convert a Zod issue list into the flat field-error shape used in responses. */
export function zodIssuesToFieldErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || '_root',
    message: issue.message,
  }));
}

/**
 * Map any thrown value to an HTTP response. Unknown errors become a generic
 * 500 so internal details never leak to clients.
 */
export function toErrorResponse(error: unknown, requestId: string): NextResponse<ErrorEnvelope> {
  if (error instanceof ApiError) {
    const envelope = buildErrorEnvelope(
      error.code,
      error.message,
      requestId,
      error.fieldErrors,
      error.details,
    );

    return NextResponse.json(envelope, { status: error.status });
  }

  if (error instanceof ZodError) {
    const envelope = buildErrorEnvelope(
      'VALIDATION_ERROR',
      'The request contains invalid fields.',
      requestId,
      zodIssuesToFieldErrors(error),
    );

    return NextResponse.json(envelope, { status: 422 });
  }

  return NextResponse.json(
    buildErrorEnvelope('INTERNAL_ERROR', 'An unexpected error occurred.', requestId),
    { status: 500 },
  );
}
