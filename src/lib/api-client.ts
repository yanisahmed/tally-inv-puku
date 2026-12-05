'use client';

/**
 * Browser API client.
 *
 * The server returns a `{ data, requestId }` envelope and an
 * `{ error: { code, message, fieldErrors } }` envelope, so the client unwraps
 * both into a single result shape.
 */

export interface ApiFieldError {
  field: string;
  messages: string[];
}

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly fieldErrors: ApiFieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }

  /** Field errors keyed by field name. */
  get fields(): Record<string, string[]> {
    return Object.fromEntries(this.fieldErrors.map((item) => [item.field, item.messages]));
  }
}

interface ApiEnvelope<T> {
  data?: T;
  error?: {
    code: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
  };
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: 'same-origin',
    signal: options.signal,
  });

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (!response.ok) {
    const code = payload?.error?.code ?? 'INTERNAL_ERROR';
    const message = payload?.error?.message ?? 'Something went wrong. Please try again.';
    const fieldErrors = Object.entries(payload?.error?.fieldErrors ?? {}).map(
      ([field, messages]) => ({ field, messages }),
    );

    throw new ApiRequestError(code, message, response.status, fieldErrors);
  }

  return payload?.data as T;
}

/** Generate a client-side idempotency key for a critical write. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};
