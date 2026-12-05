/**
 * Domain error taxonomy. Every service throws `ApiError` (or a subclass) and the
 * route-handler wrapper maps it to an HTTP response. Services never touch HTTP.
 */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'INSUFFICIENT_STOCK'
  | 'INSUFFICIENT_BALANCE'
  | 'INVALID_OPERATION'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fieldErrors?: FieldError[];
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    status: number,
    options?: { fieldErrors?: FieldError[]; details?: Record<string, unknown> },
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.fieldErrors = options?.fieldErrors;
    this.details = options?.details;
  }
}

export class ValidationError extends ApiError {
  constructor(message: string, fieldErrors?: FieldError[]) {
    super('VALIDATION_ERROR', message, 422, { fieldErrors });
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends ApiError {
  constructor(message = 'The requested resource was not found.') {
    super('NOT_FOUND', message, 404);
    this.name = 'NotFoundError';
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'You do not have access to this resource.') {
    super('FORBIDDEN', message, 403);
    this.name = 'ForbiddenError';
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Authentication is required.') {
    super('UNAUTHORIZED', message, 401);
    this.name = 'UnauthorizedError';
  }
}

export class ConflictError extends ApiError {
  constructor(message: string, code: ErrorCode = 'CONFLICT', details?: Record<string, unknown>) {
    super(code, message, 409, { details });
    this.name = 'ConflictError';
  }
}

export class InsufficientStockError extends ConflictError {
  constructor(
    readonly productId: string,
    readonly productName: string,
    readonly requested: string,
    readonly available: string,
  ) {
    super(
      `Insufficient stock for ${productName}. Requested ${requested}, available ${available}.`,
      'INSUFFICIENT_STOCK',
      { productId, productName, requested, available },
    );
    this.name = 'InsufficientStockError';
  }
}

export class InsufficientBalanceError extends ConflictError {
  constructor(
    readonly counterpartyName: string,
    readonly requested: number,
    readonly available: number,
  ) {
    super(
      `Payment exceeds the outstanding balance for ${counterpartyName}.`,
      'INSUFFICIENT_BALANCE',
      { counterpartyName, requested, available },
    );
    this.name = 'InsufficientBalanceError';
  }
}
