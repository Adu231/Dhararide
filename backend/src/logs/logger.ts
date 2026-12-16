export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEY_FRAGMENTS = [
  'password',
  'passcode',
  'pin',
  'otp',
  'token',
  'secret',
  'authorization',
  'cookie',
  'set-cookie',
  'api-key',
  'apikey',
  'credential',
  'mongodb',
  'connectionstring',
  'uri',
  'upstash',
  'aadhaar',
  'licence',
  'license',
  'rcbook',
  'document',
  'signedurl',
  'phone',
  'mobile',
  'email',
  'privatekey',
  'private_key',
  'serviceaccount',
  'fcmtoken',
  'encryptionkey',
  'backupencryption',
  'storagekey',
] as const;

const REDACTED = '[REDACTED]';

function isSensitiveKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

export function sanitizeLogString(input: string): string {
  return input
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[REDACTED_MONGODB_URI]')
    .replace(/rediss?:\/\/[^\s"'`]+/gi, '[REDACTED_REDIS_URI]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9._~+/=-]+/gi, 'Basic [REDACTED]')
    .replace(
      /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/gi,
      '[REDACTED_PRIVATE_KEY]',
    );
}

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return '[MAX_DEPTH]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeLogString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeLogString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        out[key] = REDACTED;
      } else {
        out[key] = redactLogValue(entryValue, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(
  level: LogLevel = 'info',
  service = 'dharride-backend',
): Logger {
  const threshold = LOG_LEVEL_PRIORITY[level];

  const write = (
    entryLevel: Exclude<LogLevel, 'silent'>,
    message: string,
    meta?: Record<string, unknown>,
  ): void => {
    if (LOG_LEVEL_PRIORITY[entryLevel] < threshold) {
      return;
    }

    const payload: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level: entryLevel,
      service,
      message: sanitizeLogString(message),
    };

    if (meta && Object.keys(meta).length > 0) {
      payload.meta = redactLogValue(meta);
    }

    const serialized = `${JSON.stringify(payload)}\n`;
    if (entryLevel === 'error' || entryLevel === 'warn') {
      process.stderr.write(serialized);
    } else {
      process.stdout.write(serialized);
    }
  };

  return {
    debug: (message, meta) => write('debug', message, meta),
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
  };
}

