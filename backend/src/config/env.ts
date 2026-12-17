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
  jwtAccessSecret?: string;
  jwtRefreshSecret?: string;
  otpHashSecret?: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  otpMaxAttempts: number;
  adminStepUpTtlSeconds: number;
  smsGatewayEnabled: boolean;
  smsgateBaseUrl?: string;
  smsgateDispatchSecret?: string;
  smsgateTimeoutMs: number;
  cookieSecure?: boolean;
  r2AccountId?: string;
  r2BucketKyc?: string;
  r2AccessKeyId?: string;
  r2SecretAccessKey?: string;
  r2Endpoint?: string;
  r2Region?: string;
  kycMaxFileSizeBytes?: number;
  kycSignedUrlTtlSeconds?: number;
  socketAdapterMode: 'single-instance' | 'redis-pubsub';
  redisPubSubUrl?: string;
  dispatchSweepIntervalMs: number;
  outboxSweepIntervalMs: number;
  outboxMaxAttempts: number;
  outboxRetryBaseDelayMs: number;
  outboxLockTtlMs: number;
  locationBroadcastIntervalMs: number;
  trustProxyHops: number;
  fcmEnabled?: boolean;
  firebaseProjectId?: string;
  firebaseClientEmail?: string;
  firebasePrivateKey?: string;
  firebaseServiceAccountPath?: string;
  fcmPushSweepIntervalMs?: number;
  fcmPushMaxAttempts?: number;
  fcmPushRetryBaseDelayMs?: number;
  backupEnabled?: boolean;
  r2BucketBackups?: string;
  backupEncryptionKey?: string;
  backupProfileIntervalHours?: number;
  backupRideIntervalHours?: number;
  backupKycIntervalHours?: number;
  backupRetentionDays?: number;
  backupRetentionMinKeep?: number;
  backupSweepIntervalMs?: number;
  backupMaxAttempts?: number;
  backupRetryBaseDelayMs?: number;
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

const secretSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .trim()
    .min(32, 'Secret must be at least 32 characters long')
    .refine((value) => !value.includes('<replace-with'), {
      message: 'Secret must not contain template placeholders',
    })
    .optional(),
);

const optionalR2ValueSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .trim()
    .refine((value) => !value.startsWith('<your-'), {
      message: 'Storage value must not contain template placeholders',
    })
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
  JWT_ACCESS_SECRET: secretSchema,
  JWT_REFRESH_SECRET: secretSchema,
  OTP_HASH_SECRET: secretSchema,
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(7776000).default(2592000),
  OTP_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(120),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(300).default(40),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  ADMIN_STEP_UP_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  SMS_GATEWAY_ENABLED: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === 'true'),
  SMSGATE_BASE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .url('SMSGATE_BASE_URL must be a valid URL')
      .refine((url) => !url.includes('<your-smsgate-host>'), {
        message: 'SMSGATE_BASE_URL must not contain template placeholders',
      })
      .transform((url) => url.replace(/\/+$/, ''))
      .optional(),
  ),
  SMSGATE_DISPATCH_SECRET: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .refine((value) => !value.includes('<replace-with'), {
        message: 'SMSGATE_DISPATCH_SECRET must not contain template placeholders',
      })
      .optional(),
  ),
  SMSGATE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value.trim() === '') return undefined;
      return value.trim().toLowerCase() === 'true';
    }),
  R2_ACCOUNT_ID: optionalR2ValueSchema,
  R2_BUCKET_KYC: optionalR2ValueSchema,
  R2_ACCESS_KEY_ID: optionalR2ValueSchema,
  R2_SECRET_ACCESS_KEY: optionalR2ValueSchema,
  R2_ENDPOINT: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .url('R2_ENDPOINT must be a valid URL')
      .refine((url) => url.startsWith('https://'), {
        message: 'R2_ENDPOINT must use HTTPS',
      })
      .optional(),
  ),
  R2_REGION: z.string().trim().min(1).default('auto'),
  KYC_MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(10 * 1024 * 1024)
    .default(5 * 1024 * 1024),
  KYC_SIGNED_URL_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(30)
    .max(600)
    .default(120),
  SOCKET_ADAPTER_MODE: z
    .enum(['single-instance', 'redis-pubsub'])
    .default('single-instance'),
  REDIS_PUBSUB_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .refine(
        (url) =>
          (url.startsWith('redis://') || url.startsWith('rediss://')) &&
          !url.includes('<your-redis-pubsub-endpoint>'),
        {
          message:
            'REDIS_PUBSUB_URL must start with redis:// or rediss:// and exclude template placeholders',
        },
      )
      .optional(),
  ),
  DISPATCH_SWEEP_INTERVAL_MS: z.coerce.number().int().min(200).max(60000).default(2000),
  OUTBOX_SWEEP_INTERVAL_MS: z.coerce.number().int().min(200).max(300000).default(5000),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
  OUTBOX_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(500).max(60000).default(5000),
  OUTBOX_LOCK_TTL_MS: z.coerce.number().int().min(5000).max(300000).default(30000),
  LOCATION_BROADCAST_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60000)
    .default(30000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
  FCM_ENABLED: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === 'true'),
  FIREBASE_PROJECT_ID: optionalR2ValueSchema,
  FIREBASE_CLIENT_EMAIL: optionalR2ValueSchema,
  FIREBASE_PRIVATE_KEY: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .refine((v) => !v.includes('<your-'), {
        message: 'FIREBASE_PRIVATE_KEY must not contain template placeholders',
      })
      .optional(),
  ),
  FIREBASE_SERVICE_ACCOUNT_PATH: optionalNonEmptyString,
  FCM_PUSH_SWEEP_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(300000)
    .default(5000),
  FCM_PUSH_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  FCM_PUSH_RETRY_BASE_DELAY_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(60000)
    .default(5000),
  BACKUP_ENABLED: z
    .string()
    .optional()
    .transform((value) => value?.trim().toLowerCase() === 'true'),
  R2_BUCKET_BACKUPS: optionalR2ValueSchema,
  BACKUP_ENCRYPTION_KEY: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .trim()
      .refine((val) => {
        if (val.includes('<replace-with') || val.startsWith('<your-')) return false;
        if (/^[0-9a-fA-F]{64}$/.test(val)) return true;
        try {
          return Buffer.from(val, 'base64').length === 32;
        } catch {
          return false;
        }
      }, {
        message: 'BACKUP_ENCRYPTION_KEY must be a 64-char hex or base64-encoded 32-byte key',
      })
      .optional(),
  ),
  BACKUP_PROFILE_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  BACKUP_RIDE_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  BACKUP_KYC_INTERVAL_HOURS: z.coerce.number().int().min(1).max(336).default(48),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  BACKUP_RETENTION_MIN_KEEP: z.coerce.number().int().min(1).max(100).default(3),
  BACKUP_SWEEP_INTERVAL_MS: z.coerce.number().int().min(500).max(3600000).default(60000),
  BACKUP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  BACKUP_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(500).max(60000).default(5000),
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

  const secrets = [
    data.JWT_ACCESS_SECRET,
    data.JWT_REFRESH_SECRET,
    data.OTP_HASH_SECRET,
  ].filter((s): s is string => Boolean(s));
  if (new Set(secrets).size !== secrets.length) {
    throw new Error(
      'Invalid environment configuration: JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, and OTP_HASH_SECRET must be distinct values',
    );
  }

  if (data.NODE_ENV === 'production' && data.COOKIE_SECURE === false) {
    throw new Error(
      'Invalid environment configuration: COOKIE_SECURE cannot be disabled in production',
    );
  }

  const r2Parts = [
    data.R2_ACCOUNT_ID,
    data.R2_BUCKET_KYC,
    data.R2_ACCESS_KEY_ID,
    data.R2_SECRET_ACCESS_KEY,
  ];
  const configuredR2Count = r2Parts.filter(Boolean).length;
  if (configuredR2Count > 0 && configuredR2Count < r2Parts.length) {
    throw new Error(
      'Invalid environment configuration: R2_ACCOUNT_ID, R2_BUCKET_KYC, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY must either all be configured or all omitted',
    );
  }

  if (data.NODE_ENV === 'production' && data.REDIS_PUBSUB_URL?.startsWith('redis://')) {
    throw new Error(
      'Invalid environment configuration: REDIS_PUBSUB_URL must use rediss:// (TLS) in production',
    );
  }

  if (data.SOCKET_ADAPTER_MODE === 'redis-pubsub' && !data.REDIS_PUBSUB_URL) {
    throw new Error(
      'Invalid environment configuration: SOCKET_ADAPTER_MODE=redis-pubsub requires REDIS_PUBSUB_URL because Upstash REST does not support Socket.IO Pub/Sub streams',
    );
  }

  if (data.SMS_GATEWAY_ENABLED) {
    if (!data.SMSGATE_BASE_URL || !data.SMSGATE_DISPATCH_SECRET) {
      throw new Error(
        'Invalid environment configuration: SMS_GATEWAY_ENABLED=true requires SMSGATE_BASE_URL and SMSGATE_DISPATCH_SECRET',
      );
    }
    if (data.NODE_ENV === 'production' && !data.SMSGATE_BASE_URL.startsWith('https://')) {
      throw new Error(
        'Invalid environment configuration: SMSGATE_BASE_URL must use https:// in production',
      );
    }
  }

  const requireInfra = options.requireInfrastructure ?? data.NODE_ENV === 'production';
  if (requireInfra) {
    const missing: string[] = [];
    if (!data.PROFILE_MONGODB_URI) missing.push('PROFILE_MONGODB_URI');
    if (!data.RIDE_MONGODB_URI) missing.push('RIDE_MONGODB_URI');
    if (!data.UPSTASH_REDIS_REST_URL) missing.push('UPSTASH_REDIS_REST_URL');
    if (!data.UPSTASH_REDIS_REST_TOKEN) missing.push('UPSTASH_REDIS_REST_TOKEN');
    if (corsAllowedOrigins.length === 0) missing.push('CORS_ALLOWED_ORIGINS');
    if (!data.JWT_ACCESS_SECRET) missing.push('JWT_ACCESS_SECRET');
    if (!data.JWT_REFRESH_SECRET) missing.push('JWT_REFRESH_SECRET');
    if (!data.OTP_HASH_SECRET) missing.push('OTP_HASH_SECRET');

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
    jwtAccessSecret: data.JWT_ACCESS_SECRET,
    jwtRefreshSecret: data.JWT_REFRESH_SECRET,
    otpHashSecret: data.OTP_HASH_SECRET,
    accessTokenTtlSeconds: data.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: data.REFRESH_TOKEN_TTL_SECONDS,
    otpTtlSeconds: data.OTP_TTL_SECONDS,
    otpResendCooldownSeconds: data.OTP_RESEND_COOLDOWN_SECONDS,
    otpMaxAttempts: data.OTP_MAX_ATTEMPTS,
    adminStepUpTtlSeconds: data.ADMIN_STEP_UP_TTL_SECONDS,
    smsGatewayEnabled: data.SMS_GATEWAY_ENABLED,
    smsgateBaseUrl: data.SMSGATE_BASE_URL,
    smsgateDispatchSecret: data.SMSGATE_DISPATCH_SECRET,
    smsgateTimeoutMs: data.SMSGATE_TIMEOUT_MS,
    cookieSecure: data.NODE_ENV === 'production' ? true : (data.COOKIE_SECURE ?? false),
    r2AccountId: data.R2_ACCOUNT_ID,
    r2BucketKyc: data.R2_BUCKET_KYC,
    r2AccessKeyId: data.R2_ACCESS_KEY_ID,
    r2SecretAccessKey: data.R2_SECRET_ACCESS_KEY,
    r2Endpoint: data.R2_ENDPOINT,
    r2Region: data.R2_REGION,
    kycMaxFileSizeBytes: data.KYC_MAX_FILE_SIZE_BYTES,
    kycSignedUrlTtlSeconds: data.KYC_SIGNED_URL_TTL_SECONDS,
    socketAdapterMode: data.SOCKET_ADAPTER_MODE,
    redisPubSubUrl: data.REDIS_PUBSUB_URL,
    dispatchSweepIntervalMs: data.DISPATCH_SWEEP_INTERVAL_MS,
    outboxSweepIntervalMs: data.OUTBOX_SWEEP_INTERVAL_MS,
    outboxMaxAttempts: data.OUTBOX_MAX_ATTEMPTS,
    outboxRetryBaseDelayMs: data.OUTBOX_RETRY_BASE_DELAY_MS,
    outboxLockTtlMs: data.OUTBOX_LOCK_TTL_MS,
    locationBroadcastIntervalMs: data.LOCATION_BROADCAST_INTERVAL_MS,
    trustProxyHops:
      data.TRUST_PROXY_HOPS ?? (data.NODE_ENV === 'production' ? 1 : 0),
    fcmEnabled: data.FCM_ENABLED,
    firebaseProjectId: data.FIREBASE_PROJECT_ID,
    firebaseClientEmail: data.FIREBASE_CLIENT_EMAIL,
    firebasePrivateKey: data.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    firebaseServiceAccountPath: data.FIREBASE_SERVICE_ACCOUNT_PATH,
    fcmPushSweepIntervalMs: data.FCM_PUSH_SWEEP_INTERVAL_MS,
    fcmPushMaxAttempts: data.FCM_PUSH_MAX_ATTEMPTS,
    fcmPushRetryBaseDelayMs: data.FCM_PUSH_RETRY_BASE_DELAY_MS,
    backupEnabled: data.BACKUP_ENABLED,
    r2BucketBackups: data.R2_BUCKET_BACKUPS,
    backupEncryptionKey: data.BACKUP_ENCRYPTION_KEY,
    backupProfileIntervalHours: data.BACKUP_PROFILE_INTERVAL_HOURS,
    backupRideIntervalHours: data.BACKUP_RIDE_INTERVAL_HOURS,
    backupKycIntervalHours: data.BACKUP_KYC_INTERVAL_HOURS,
    backupRetentionDays: data.BACKUP_RETENTION_DAYS,
    backupRetentionMinKeep: data.BACKUP_RETENTION_MIN_KEEP,
    backupSweepIntervalMs: data.BACKUP_SWEEP_INTERVAL_MS,
    backupMaxAttempts: data.BACKUP_MAX_ATTEMPTS,
    backupRetryBaseDelayMs: data.BACKUP_RETRY_BASE_DELAY_MS,
  };
}

export function loadEnvConfig(options: ParseEnvOptions = {}): EnvConfig {
  dotenv.config();
  return parseEnvConfig(process.env, options);
}

