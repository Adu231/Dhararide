import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEnvConfig } from '../src/config/env';
import { type Logger } from '../src/logs/logger';
import { AuthService } from '../src/modules/auth/auth.service';
import { type AuthRepository } from '../src/modules/auth/auth.repository';
import { JwtService } from '../src/modules/auth/jwtService';
import { type OtpStore } from '../src/modules/auth/otpRedisStore';
import {
  createSmsGatewayFromConfig,
  type FetchLike,
  HttpSmsGatewayAdapter,
  UnconfiguredSmsGatewayAdapter,
} from '../src/modules/auth/smsGateway';
import { AppError } from '../src/utils/appError';

function createCapturingLogger(): { logger: Logger; entries: string[] } {
  const entries: string[] = [];
  const push = (level: string, msg: string, meta?: Record<string, unknown>) => {
    entries.push(`${level}:${msg}:${JSON.stringify(meta ?? {})}`);
  };
  return {
    entries,
    logger: {
      debug: (m, meta) => push('debug', m, meta),
      info: (m, meta) => push('info', m, meta),
      warn: (m, meta) => push('warn', m, meta),
      error: (m, meta) => push('error', m, meta),
    },
  };
}

test('parseEnvConfig keeps SMS gateway disabled by default and validates when enabled', () => {
  const defaultEnv = parseEnvConfig({ NODE_ENV: 'test' }, { requireInfrastructure: false });
  assert.equal(defaultEnv.smsGatewayEnabled, false);
  assert.equal(defaultEnv.smsgateTimeoutMs, 15000);

  assert.throws(
    () =>
      parseEnvConfig(
        { NODE_ENV: 'test', SMS_GATEWAY_ENABLED: 'true' },
        { requireInfrastructure: false },
      ),
    /SMSGATE_BASE_URL and SMSGATE_DISPATCH_SECRET/,
  );

  assert.throws(
    () =>
      parseEnvConfig(
        {
          NODE_ENV: 'production',
          SMS_GATEWAY_ENABLED: 'true',
          SMSGATE_BASE_URL: 'http://insecure.example.com',
          SMSGATE_DISPATCH_SECRET: 'super-secret-dispatch-token-123456',
        },
        { requireInfrastructure: false },
      ),
    /must use https:\/\/ in production/,
  );

  const enabledEnv = parseEnvConfig(
    {
      NODE_ENV: 'production',
      SMS_GATEWAY_ENABLED: 'true',
      SMSGATE_BASE_URL: 'https://smsgate.example.com/',
      SMSGATE_DISPATCH_SECRET: 'super-secret-dispatch-token-123456',
      SMSGATE_TIMEOUT_MS: '12000',
    },
    { requireInfrastructure: false },
  );
  assert.equal(enabledEnv.smsGatewayEnabled, true);
  assert.equal(enabledEnv.smsgateBaseUrl, 'https://smsgate.example.com');
  assert.equal(enabledEnv.smsgateTimeoutMs, 12000);
});

test('createSmsGatewayFromConfig returns UnconfiguredSmsGatewayAdapter when disabled or missing config', async () => {
  const disabled = createSmsGatewayFromConfig({
    smsGatewayEnabled: false,
    smsgateBaseUrl: 'https://smsgate.example.com',
    smsgateDispatchSecret: 'secret-token',
    smsgateTimeoutMs: 15000,
  });
  assert.equal(disabled.isConfigured, false);
  assert.ok(disabled instanceof UnconfiguredSmsGatewayAdapter);
  await assert.rejects(
    () =>
      disabled.sendOtp({
        phone: '+919876543210',
        otp: '4829',
        purpose: 'app_login',
        ttlSeconds: 120,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );
});

test('HttpSmsGatewayAdapter sends Bearer DISPATCH_API_SECRET and accepts HTTP 202 with messageId', async () => {
  const { logger, entries } = createCapturingLogger();
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  const mockFetch: FetchLike = async (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({ success: true, messageId: 'gw_1734_abc', status: 'Queued' }),
      { status: 202, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const adapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com/',
    dispatchSecret: 'dispatch-secret-xyz',
    timeoutMs: 5000,
    logger,
    fetchImpl: mockFetch,
  });

  const result = await adapter.sendOtp({
    phone: '+919876543210',
    otp: '4829',
    purpose: 'app_login',
    ttlSeconds: 120,
  });

  assert.equal(result.accepted, true);
  assert.equal(result.providerMessageId, 'gw_1734_abc');
  assert.equal(capturedUrl, 'https://smsgate.example.com/api/dispatch/sms');
  assert.equal(capturedInit?.method, 'POST');

  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer dispatch-secret-xyz');

  const body = JSON.parse(String(capturedInit?.body)) as Record<string, string>;
  assert.equal(body.to, '+919876543210');
  assert.ok(body.message.includes('4829'));
  assert.ok(body.clientReferenceId.startsWith('dharride_'));
  assert.equal(entries.join('\n').includes('4829'), false);
  assert.equal(entries.join('\n').includes('dispatch-secret-xyz'), false);
});

test('HttpSmsGatewayAdapter reuses stable clientReferenceId across retries of the same operation', async () => {
  const seenRefs: string[] = [];
  const mockFetch: FetchLike = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, string>;
    seenRefs.push(body.clientReferenceId);
    return new Response(
      JSON.stringify({ success: true, messageId: 'gw_retry_1', status: 'Queued' }),
      { status: 202 },
    );
  };

  const adapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'dispatch-secret-xyz',
    fetchImpl: mockFetch,
  });

  await adapter.sendOtp({
    phone: '+919876543210',
    otp: '4829',
    purpose: 'app_login',
    ttlSeconds: 120,
  });
  await adapter.sendOtp({
    phone: '+919876543210',
    otp: '4829',
    purpose: 'app_login',
    ttlSeconds: 120,
  });
  await adapter.sendOtp({
    phone: '+919876543210',
    otp: '9999',
    purpose: 'app_login',
    ttlSeconds: 120,
  });

  assert.equal(seenRefs[0], seenRefs[1]);
  assert.notEqual(seenRefs[0], seenRefs[2]);
});

test('HttpSmsGatewayAdapter rejects invalid 202 payloads and HTTP 400/401/429/503 without leaking secrets', async () => {
  const cases: Array<{ status: number; body: string; expectedStatus: number }> = [
    { status: 200, body: JSON.stringify({ success: true, messageId: 'gw_1' }), expectedStatus: 503 },
    { status: 202, body: JSON.stringify({ success: true }), expectedStatus: 503 },
    { status: 202, body: JSON.stringify({ success: false, messageId: 'gw_1' }), expectedStatus: 503 },
    { status: 202, body: 'not-json', expectedStatus: 503 },
    { status: 400, body: JSON.stringify({ success: false, message: 'Bad phone' }), expectedStatus: 503 },
    { status: 401, body: JSON.stringify({ success: false, message: 'Unauthorized' }), expectedStatus: 503 },
    { status: 429, body: JSON.stringify({ success: false, message: 'Rate limit' }), expectedStatus: 429 },
    { status: 503, body: JSON.stringify({ success: false, message: 'Unavailable' }), expectedStatus: 503 },
  ];

  for (const tc of cases) {
    const { logger, entries } = createCapturingLogger();
    const adapter = new HttpSmsGatewayAdapter({
      baseUrl: 'https://smsgate.example.com',
      dispatchSecret: 'secret-never-leak',
      logger,
      fetchImpl: async () => new Response(tc.body, { status: tc.status }),
    });

    await assert.rejects(
      () =>
        adapter.sendOtp({
          phone: '+919876543210',
          otp: '7319',
          purpose: 'admin_2fa',
          ttlSeconds: 120,
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, tc.expectedStatus);
        assert.equal(err.message.includes('secret-never-leak'), false);
        assert.equal(err.message.includes('7319'), false);
        assert.equal(err.message.includes('9876543210'), false);
        return true;
      },
    );

    const logText = entries.join('\n');
    assert.equal(logText.includes('secret-never-leak'), false);
    assert.equal(logText.includes('7319'), false);
    assert.equal(logText.includes('9876543210'), false);
  }
});

test('HttpSmsGatewayAdapter handles timeouts and network failures safely', async () => {
  const { logger } = createCapturingLogger();

  const timeoutAdapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    timeoutMs: 25,
    logger,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });

  await assert.rejects(
    () =>
      timeoutAdapter.sendOtp({
        phone: '+919876543210',
        otp: '4829',
        purpose: 'app_login',
        ttlSeconds: 120,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );

  const networkAdapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    logger,
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });

  await assert.rejects(
    () =>
      networkAdapter.sendOtp({
        phone: '+919876543210',
        otp: '4829',
        purpose: 'app_login',
        ttlSeconds: 120,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );
});

test('AuthService rolls back OTP record in OtpStore when HttpSmsGatewayAdapter fails', async () => {
  const { logger } = createCapturingLogger();
  let deleted = false;
  let saved = false;

  const otpStore: OtpStore = {
    consumeRateLimit: async () => ({ allowed: true, count: 1, retryAfterSeconds: 60 }),
    getOtpRecord: async () => null,
    saveOtpRecord: async () => {
      saved = true;
    },
    updateOtpRecord: async () => {},
    deleteOtpRecord: async () => {
      deleted = true;
    },
  };

  const failingAdapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'secret-token',
    logger,
    fetchImpl: async () => new Response(JSON.stringify({ success: false }), { status: 503 }),
  });

  const authService = new AuthService({
    authRepo: {} as AuthRepository,
    otpStore,
    smsGateway: failingAdapter,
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
      otpResendCooldownSeconds: 30,
      otpMaxAttempts: 5,
      refreshTokenTtlSeconds: 3600,
      adminStepUpTtlSeconds: 900,
    },
  });

  await assert.rejects(
    () => authService.sendAppOtp({ phone: '9876543210', ipAddress: '127.0.0.1' }),
    (err: unknown) => err instanceof AppError && err.statusCode === 503,
  );

  assert.equal(saved, true);
  assert.equal(deleted, true);
});

