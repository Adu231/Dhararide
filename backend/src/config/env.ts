import dotenv from 'dotenv';
import { z } from 'zod';
import { type LogLevel } from '../logs/logger';

export interface EnvConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  timezone: string;
  apiBasePath: string;
  apiVersion: string;
  apiPrefix: string;
  profileMongoUri?: string;
  rideMongoUri?: string;
  upstashRedisRestUrl?: string;
  upstashRedisRestToken?: string;
  corsAllowedOrigins: string[];
  logLevel: LogLevel;
  requestLoggingEnabled: boolean;
}

export interface ParseEnvOptions {
  requireInfrastructure?: boolean;
}

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
);

const mongoUriSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .trim()
    .refine(
      (uri) =>
        (uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://')) &&
        !uri.includes('<username>') &&
        !uri.includes('<password>'),
      {
        message: 'Must be a valid MongoDB connection URI (mongodb:// or mongodb+srv://) without placeholders',
      },
    )
    .optional(),
);

const httpsUrlSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .trim()
    .url('Must be a valid URL')
    .refine(
      (url) => url.startsWith('https://') && !url.includes('<your-upstash-endpoint>'),
      {
        message: 'Upstash Redis REST URL must start with https:// and exclude template placeholders',
      },
    )
    .optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TZ: z.string().trim().min(1).default('Asia/Kolkata'),
  API_BASE_PATH: z
    .string()
    .trim()
    .default('/api')
    .transform((value) => {
      const normalized = value.startsWith('/') ? value : `/${value}`;
      return normalized.replace(/\/+$/, '') || '/api';
    }),
  API_VERSION: z
    .string()
    .trim()
    .regex(/^v\d+$/, 'API_VERSION must look like v1, v2, etc.')
    .default('v1'),
  PROFILE_MONGODB_URI: mongoUriSchema,
  RIDE_MONGODB_URI: mongoUriSchema,
  UPSTASH_REDIS_REST_URL: httpsUrlSchema,
  UPSTASH_REDIS_REST_TOKEN: optionalNonEmptyString,
  CORS_ALLOWED_ORIGINS: z.string().default(''),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  REQUEST_LOGGING_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === undefined || value.trim().toLowerCase() !== 'false'),
});

function parseCorsOrigins(raw: string): string[] {
  if (!raw.trim()) {
    return [];
  }

  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  for (const origin of origins) {
    if (origin === '*') {
      throw new Error('CORS_ALLOWED_ORIGINS cannot contain wildcard "*" when credentialed CORS is enabled');
    }
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS origin URL: ${origin}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported CORS origin protocol: ${parsed.protocol}`);
    }
  }

  return Array.from(new Set(origins));
}

export function parseEnvConfig(
  rawEnv: Record<string, string | undefined>,
  options: ParseEnvOptions = {},
): EnvConfig {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const issueList = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issueList}`);
  }

  const data = result.data;
  const corsAllowedOrigins = parseCorsOrigins(data.CORS_ALLOWED_ORIGINS);

  const hasRedisUrl = Boolean(data.UPSTASH_REDIS_REST_URL);
  const hasRedisToken = Boolean(data.UPSTASH_REDIS_REST_TOKEN);
  if (hasRedisUrl !== hasRedisToken) {
    throw new Error(
      'Invalid environment configuration: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must either both be provided or both omitted',
    );
  }

  const requireInfra = options.requireInfrastructure ?? data.NODE_ENV === 'production';
  if (requireInfra) {
    const missing: string[] = [];
    if (!data.PROFILE_MONGODB_URI) missing.push('PROFILE_MONGODB_URI');
    if (!data.RIDE_MONGODB_URI) missing.push('RIDE_MONGODB_URI');
    if (!data.UPSTASH_REDIS_REST_URL) missing.push('UPSTASH_REDIS_REST_URL');
    if (!data.UPSTASH_REDIS_REST_TOKEN) missing.push('UPSTASH_REDIS_REST_TOKEN');
    if (corsAllowedOrigins.length === 0) missing.push('CORS_ALLOWED_ORIGINS');

    if (missing.length > 0) {
      throw new Error(
        `Missing required infrastructure environment variables: ${missing.join(', ')}`,
      );
    }
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    timezone: data.TZ,
    apiBasePath: data.API_BASE_PATH,
    apiVersion: data.API_VERSION,
    apiPrefix: `${data.API_BASE_PATH}/${data.API_VERSION}`,
    profileMongoUri: data.PROFILE_MONGODB_URI,
    rideMongoUri: data.RIDE_MONGODB_URI,
    upstashRedisRestUrl: data.UPSTASH_REDIS_REST_URL,
    upstashRedisRestToken: data.UPSTASH_REDIS_REST_TOKEN,
    corsAllowedOrigins,
    logLevel: data.LOG_LEVEL,
    requestLoggingEnabled: data.REQUEST_LOGGING_ENABLED,
  };
}

export function loadEnvConfig(options: ParseEnvOptions = {}): EnvConfig {
  dotenv.config();
  return parseEnvConfig(process.env, options);
}

