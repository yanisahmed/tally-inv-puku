import { z } from 'zod';

/**
 * Server environment schema. Parsed once at module load so a misconfigured
 * deployment fails immediately with a clear message instead of at first request.
 */
const serverEnvSchema = z.object({
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      'MONGODB_URI must be a mongodb:// or mongodb+srv:// connection string',
    ),
  MONGODB_DB_NAME: z.string().min(1).default('tally_inventory'),
  MONGODB_TEST_DB_NAME: z.string().min(1).default('tally_inventory_test'),
  APP_URL: z.string().url().default('http://localhost:3000'),
  SESSION_COOKIE_NAME: z.string().min(1).default('app_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
  AUTH_SECRET: z
    .string()
    .min(32, 'AUTH_SECRET must be at least 32 characters')
    .default('development-only-secret-value-change-me-0000'),
  EMAIL_PROVIDER_API_KEY: z.string().default(''),
  EMAIL_FROM: z.string().default(''),
  EMAIL_REPLY_TO: z.string().default(''),
  WHATSAPP_PROVIDER_API_KEY: z.string().default(''),
  WHATSAPP_FROM_NUMBER: z.string().default(''),
  // The Graph API version used by the Meta WhatsApp Cloud API.
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  // The approved WhatsApp template names, one per message kind. An empty
  // name means the kind is sent as plain text.
  WHATSAPP_TEMPLATE_SALE_RECEIPT: z.string().default(''),
  WHATSAPP_TEMPLATE_PURCHASE_RECEIPT: z.string().default(''),
  WHATSAPP_TEMPLATE_WELCOME: z.string().default(''),
  WHATSAPP_TEMPLATE_PAYMENT_RECEIPT: z.string().default(''),
  WHATSAPP_TEMPLATE_ACCOUNT_STATEMENT: z.string().default(''),
  // The secret that authorises the outbox dispatcher.
  WHATSAPP_DISPATCH_SECRET: z.string().default(''),
  // The secret Vercel sends with a cron request. It is used for the
  // dispatcher when no dedicated secret is set.
  CRON_SECRET: z.string().default(''),
  RATE_LIMIT_STORE_URL: z.string().default(''),
  RATE_LIMIT_STORE_TOKEN: z.string().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  SENTRY_DSN: z.string().default(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | null = null;

/**
 * Reads and validates server environment variables. Cached after first success.
 * `process.env` values are never logged in full.
 */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');

    throw new Error(`Invalid server environment configuration -> ${details}`);
  }

  cached = parsed.data;
  return cached;
}

/** Database name for the given environment. Tests never touch the live database. */
export function getDatabaseName(isTest: boolean): string {
  const env = getServerEnv();
  return isTest ? env.MONGODB_TEST_DB_NAME : env.MONGODB_DB_NAME;
}

/** Test seam: reset the cached environment so a new value can be applied. */
export function resetServerEnvCache(): void {
  cached = null;
}

/**
 * Eagerly validated environment used by server modules. Importing this module
 * throws when the deployment is misconfigured, which is the intended fail-fast
 * behaviour for a serverless function.
 */
export const env: ServerEnv = getServerEnv();
