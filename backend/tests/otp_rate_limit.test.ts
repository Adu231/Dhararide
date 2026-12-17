import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger } from '../src/logs/logger';
import { AuthService } from '../src/modules/auth/auth.service';
import { type AuthRepository } from '../src/modules/auth/auth.repository';
import { sha256Hex } from '../src/modules/auth/cryptoService';
import { JwtService } from '../src/modules/auth/jwtService';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import {
  HttpSmsGatewayAdapter,
  type SmsDispatchResult,
  type SmsGatewayAdapter,
  type SmsOtpDispatchInput,
} from '../src/modules/auth/smsGateway';
import { type RedisCommandClient } from '../src/redis/redisClient';
import { AppError } from '../src/utils/appError';

class AtomicTestRedisClient implements RedisCommandClient {
  private readonly store = new Map<string, { value: string; expiresAtMs?: number }>();
  public nowOffsetMs = 0;

  private now(): number {
    return Date.now() + this.nowOffsetMs;
  }

  private getValid(key: string) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs !== undefined && this.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  public async ping(): Promise<string> {
    return 'PONG';
  }

  public async get<TData = string>(key: string): Promise<TData | null> {
    const entry = this.getValid(key);
    return entry ? (entry.value as unknown as TData) : null;
  }

  public async set(
    key: string,
    value: string,
    options?: { ex?: number; nx?: boolean },
  ): Promise<string | null> {
    if (options?.nx && this.getValid(key) !== undefined) {
      return null;
    }
    const expiresAtMs =
      options?.ex !== undefined ? this.now() + options.ex * 1000 : undefined;
    this.store.set(key, { value, expiresAtMs });
    return 'OK';
  }

  public async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) {
      if (this.store.delete(k)) count += 1;
    }
    return count;
  }

  public async incr(key: string): Promise<number> {
    const entry = this.getValid(key);
    const next = (entry ? Number(entry.value) : 0) + 1;
    this.store.set(key, { value: String(next), expiresAtMs: entry?.expiresAtMs });
    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const entry = this.getValid(key);
    if (!entry) return 0;
    entry.expiresAtMs = this.now() + seconds * 1000;
    return 1;
  }

  public async ttl(key: string): Promise<number> {
    const entry = this.getValid(key);
    if (!entry) return -2;
    if (entry.expiresAtMs === undefined) return -1;
    return Math.max(0, Math.ceil((entry.expiresAtMs - this.now()) / 1000));
  }

  public async eval<TResult = unknown>(
    script: string,
    keys: string[],
    args: Array<string | number>,
  ): Promise<TResult> {
    const key = keys[0];
    if (script.includes('redis.call("DEL", KEYS[1])') && args.length === 1) {
      const entry = this.getValid(key);
      if (entry && entry.value === String(args[0])) {
        this.store.delete(key);
        return 1 as unknown as TResult;
      }
      return 0 as unknown as TResult;
    }

    // SAFE_REFUND_RATE_LIMIT_LUA
    const entry = this.getValid(key);
    const current = entry ? Number(entry.value) : 0;
    if (!Number.isFinite(current) || current <= 0) {
      return 0 as unknown as TResult;
    }
    if (current === 1) {
      this.store.delete(key);
      return 0 as unknown as TResult;
    }
    const next = current - 1;
    this.store.set(key, { value: String(next), expiresAtMs: entry?.expiresAtMs });
    return next as unknown as TResult;
  }

  public getRawCount(key: string): number {
    const entry = this.getValid(key);
    return entry ? Number(entry.value) : 0;
  }
}

function makeAuthService(redis: AtomicTestRedisClient, smsGateway: SmsGatewayAdapter) {
  const logger = createLogger('silent');
  const otpStore = new RedisOtpStore({
    getRedisClient: () => redis,
    logger,
  });
  return {
    otpStore,
    authService: new AuthService({
      authRepo: {} as AuthRepository,
      otpStore,
      smsGateway,
      jwtService: new JwtService({
        jwtAccessSecret: 'a'.repeat(32),
        jwtRefreshSecret: 'b'.repeat(32),
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 3600,
      }),
      logger,
      policy: {
        otpHashSecret: 'c'.repeat(32),
        otpTtlSeconds: 120,
        otpResendCooldownSeconds: 40,
        otpMaxAttempts: 5,
        refreshTokenTtlSeconds: 3600,
        adminStepUpTtlSeconds: 900,
      },
    }),
  };
}

test('cooldown rejection does not increment otp_send_phone quota and returns retryAfterSeconds', async () => {
  const redis = new AtomicTestRedisClient();
  let smsCalls = 0;
  const smsGateway: SmsGatewayAdapter = {
    isConfigured: true,
    providerName: 'mock',
    sendOtp: async () => {
      smsCalls += 1;
      return { accepted: true, providerMessageId: 'gw_1' };
    },
  };

  const { authService } = makeAuthService(redis, smsGateway);
  const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;

  const first = await authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' });
  assert.equal(first.resendCooldownSeconds, 40);
  assert.equal(redis.getRawCount(phoneKey), 1);
  assert.equal(smsCalls, 1);

  // Repeated cooldown rejections must NOT increment otp_send_phone
  for (let i = 0; i < 6; i += 1) {
    await assert.rejects(
      () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 429 &&
        err.code === 'OTP_RESEND_COOLDOWN' &&
        typeof err.retryAfterSeconds === 'number' &&
        err.retryAfterSeconds > 0 &&
        err.retryAfterSeconds <= 40,
    );
  }

  assert.equal(redis.getRawCount(phoneKey), 1);
  assert.equal(smsCalls, 1);
});

test('concurrent same-phone requests produce at most one SMS dispatch', async () => {
  const redis = new AtomicTestRedisClient();
  let smsCalls = 0;
  const smsGateway: SmsGatewayAdapter = {
    isConfigured: true,
    providerName: 'mock',
    sendOtp: async (_input: SmsOtpDispatchInput): Promise<SmsDispatchResult> => {
      smsCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { accepted: true, providerMessageId: 'gw_concurrent' };
    },
  };

  const { authService } = makeAuthService(redis, smsGateway);
  const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;

  const outcomes = await Promise.allSettled([
    authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
    authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.2' }),
    authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.3' }),
  ]);

  const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
  const rejected = outcomes.filter((o) => o.status === 'rejected');

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 2);
  assert.equal(smsCalls, 1);
  assert.equal(redis.getRawCount(phoneKey), 1);
});

test('confirmed SMS dispatch failure safely rolls back phone quota and cooldown lock without going negative', async () => {
  const redis = new AtomicTestRedisClient();
  const smsGateway = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    fetchImpl: async () => new Response(JSON.stringify({ success: false }), { status: 503 }),
  });

  const { authService, otpStore } = makeAuthService(redis, smsGateway);
  const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;
  const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

  await assert.rejects(
    () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
    (err: unknown) => err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE',
  );

  assert.equal(redis.getRawCount(phoneKey), 0);
  assert.equal(await redis.get(cooldownKey), null);

  // Bounded refund must never go negative even if called again
  await otpStore.refundRateLimitSlot('otp_send_phone', '9876543210');
  assert.equal(redis.getRawCount(phoneKey), 0);
});

test('ambiguous SMS dispatch timeout does NOT refund phone quota', async () => {
  const redis = new AtomicTestRedisClient();
  const smsGateway = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    timeoutMs: 20,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });

  const { authService } = makeAuthService(redis, smsGateway);
  const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;
  const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

  await assert.rejects(
    () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
    (err: unknown) => err instanceof AppError && err.code === 'SMS_DISPATCH_TIMEOUT',
  );

  assert.equal(redis.getRawCount(phoneKey), 1);
  assert.notEqual(await redis.get(cooldownKey), null);
});

test('phone rate-limit rejection (5/900s) releases newly acquired lock safely', async () => {
  const redis = new AtomicTestRedisClient();
  const smsGateway: SmsGatewayAdapter = {
    isConfigured: true,
    providerName: 'mock',
    sendOtp: async () => ({ accepted: true, providerMessageId: 'gw_ok' }),
  };

  const { authService } = makeAuthService(redis, smsGateway);
  const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

  // Consume all 5 phone quota slots across 5 cooldown windows
  for (let i = 0; i < 5; i += 1) {
    await authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' });
    redis.nowOffsetMs += 41_000;
  }

  // 6th request hits 5/900s phone rate limit and must release its newly acquired cooldown lock
  await assert.rejects(
    () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 429 &&
      err.code === 'RATE_LIMIT_EXCEEDED' &&
      typeof err.retryAfterSeconds === 'number' &&
      err.retryAfterSeconds > 0,
  );

  assert.equal(await redis.get(cooldownKey), null);
});

test('ambiguous transport errors (TypeError fetch failed, ECONNRESET, 502/504) do NOT refund quota or release lock', async () => {
  const ambiguousCases: Array<{ name: string; fetchImpl: typeof fetch }> = [
    {
      name: 'generic TypeError fetch failed',
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    },
    {
      name: 'ECONNRESET TCP reset',
      fetchImpl: async () => {
        const err = new TypeError('fetch failed', {
          cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
        });
        throw err;
      },
    },
    {
      name: 'HTTP 504 gateway timeout',
      fetchImpl: async () => new Response(JSON.stringify({ success: false }), { status: 504 }),
    },
  ];

  for (const tc of ambiguousCases) {
    const redis = new AtomicTestRedisClient();
    const smsGateway = new HttpSmsGatewayAdapter({
      baseUrl: 'https://smsgate.example.com',
      dispatchSecret: 'secret-token',
      fetchImpl: tc.fetchImpl,
    });
    const { authService } = makeAuthService(redis, smsGateway);
    const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;
    const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

    await assert.rejects(
      () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
      (err: unknown) => err instanceof AppError && err.code === 'SMS_DISPATCH_AMBIGUOUS',
      tc.name,
    );
    assert.equal(redis.getRawCount(phoneKey), 1, `${tc.name} must not refund phone quota`);
    assert.notEqual(await redis.get(cooldownKey), null, `${tc.name} must keep cooldown lock`);
  }
});

test('confirmed pre-connect failure (ECONNREFUSED) safely refunds quota and releases lock', async () => {
  const redis = new AtomicTestRedisClient();
  const smsGateway = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    fetchImpl: async () => {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }),
      });
    },
  });
  const { authService } = makeAuthService(redis, smsGateway);
  const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;
  const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

  await assert.rejects(
    () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
    (err: unknown) => err instanceof AppError && err.code === 'SERVICE_UNAVAILABLE',
  );
  assert.equal(redis.getRawCount(phoneKey), 0);
  assert.equal(await redis.get(cooldownKey), null);
});

test('valid 202 succeeds and malformed/schema-invalid 2xx responses are treated as ambiguous', async () => {
  {
    const redis = new AtomicTestRedisClient();
    const smsGateway = new HttpSmsGatewayAdapter({
      baseUrl: 'https://smsgate.example.com',
      dispatchSecret: 'secret-token',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ success: true, messageId: 'gw_valid_202', status: 'Queued' }),
          { status: 202 },
        ),
    });
    const { authService } = makeAuthService(redis, smsGateway);
    const res = await authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' });
    assert.equal(res.resendCooldownSeconds, 40);
  }

  const invalid2xxCases: Array<{ name: string; status: number; body: string }> = [
    { name: 'malformed 202 JSON', status: 202, body: 'not-json' },
    { name: 'incomplete 202 missing messageId', status: 202, body: JSON.stringify({ success: true }) },
    { name: 'schema-invalid 202 success=false', status: 202, body: JSON.stringify({ success: false, messageId: 'gw_1' }) },
    { name: 'unexpected 200 OK', status: 200, body: JSON.stringify({ success: true, messageId: 'gw_1' }) },
  ];

  for (const tc of invalid2xxCases) {
    const redis = new AtomicTestRedisClient();
    const smsGateway = new HttpSmsGatewayAdapter({
      baseUrl: 'https://smsgate.example.com',
      dispatchSecret: 'secret-token',
      fetchImpl: async () => new Response(tc.body, { status: tc.status }),
    });
    const { authService } = makeAuthService(redis, smsGateway);
    const phoneKey = `auth:rl:otp_send_phone:${sha256Hex('9876543210')}`;
    const cooldownKey = `auth:otp:cooldown:app_login:${sha256Hex('9876543210')}`;

    await assert.rejects(
      () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '10.0.0.1' }),
      (err: unknown) => err instanceof AppError && err.code === 'SMS_DISPATCH_AMBIGUOUS',
      tc.name,
    );
    assert.equal(redis.getRawCount(phoneKey), 1, `${tc.name} must not refund phone quota`);
    assert.notEqual(await redis.get(cooldownKey), null, `${tc.name} must keep cooldown lock`);
  }
});

