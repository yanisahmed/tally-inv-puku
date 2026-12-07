import { z } from 'zod';

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/constants';
import { isBusinessDateString } from '@/lib/dates';

/** Business date string in YYYY-MM-DD form. */
export const businessDateSchema = z
  .string()
  .refine(isBusinessDateString, { message: 'Date must be a valid YYYY-MM-DD date.' });

/** A MongoDB ObjectId exposed as a 24-character hex string. */
export const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, { message: 'Invalid identifier.' });

/** Integer amount in BDT poisha. */
export const minorAmountSchema = z
  .number()
  .int('Amount must be a whole number of poisha.')
  .nonnegative('Amount cannot be negative.');

/** Quantity sent as a decimal string to avoid floating-point drift. */
export const quantitySchema = z
  .string()
  .trim()
  .min(1, 'Quantity is required.')
  .regex(/^\d*(\.\d+)?$/, { message: 'Quantity must be a positive decimal number.' });

/** Phone number, Bangladeshi format accepted but not enforced beyond digits. */
export const phoneSchema = z
  .string()
  .trim()
  .min(6, 'Phone number is required.')
  .max(20, 'Phone number is too long.');

/** Free-text note kept plain text for P0. */
export const noteSchema = z.string().trim().max(500, 'Note is too long.').optional().nullable();

/** Idempotency key supplied by the client for critical writes. */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters.')
  .max(200, 'Idempotency key is too long.');

/** Paginated query parameters shared by list endpoints. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/** Date-range query parameters shared by report endpoints. */
export const dateRangeQuerySchema = z
  .object({
    from: businessDateSchema,
    to: businessDateSchema,
  })
  .refine((value) => value.from <= value.to, {
    message: 'The start date must not be after the end date.',
    path: ['from'],
  });

/** Payment mode shared by sales and purchases. */
export const paymentModeSchema = z.enum(['cash', 'partial', 'credit']);

/** Payment method code; businesses may extend the list through settings. */
export const paymentMethodSchema = z.enum(['cash', 'bank', 'mfs']);

/** Product unit. */
export const productUnitSchema = z.enum([
  'piece',
  'kg',
  'litre',
  'box',
  'bag',
  'dozen',
  'gram',
  'millilitre',
  'feet',
  'inch',
]);

/**
 * Parse a JSON body and fail with a validation error rather than a raw
 * SyntaxError when the payload is malformed.
 */
export async function parseJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? '';

  if (!contentType.includes('application/json')) {
    return null;
  }

  const text = await request.text();

  if (text.trim() === '') {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
