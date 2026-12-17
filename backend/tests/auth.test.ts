import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app';
import { parseEnvConfig, type EnvConfig } from '../src/config/env';
import { createLogger } from '../src/logs/logger';
import { createAuthModule } from '../src/modules/auth';
import {
  type AdminBootstrapRepository,
  bootstrapInitialAdmin,
} from '../src/modules/auth/adminBootstrap';
import {
  type AuthRepository,
  type CreateSessionInput,
  MongooseAuthRepository,
} from '../src/modules/auth/auth.repository';
import {
  type AppLanguage,
  type AuthSessionRecord,
  type InternalAuthUser,
} from '../src/modules/auth/auth.types';
import { hashPassword } from '../src/modules/auth/cryptoService';
import { JwtService } from '../src/modules/auth/jwtService';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import {
  type SmsDispatchResult,
  type SmsGatewayAdapter,
  type SmsOtpDispatchInput,
  UnconfiguredSmsGatewayAdapter,
} from '../src/modules/auth/smsGateway';
import { type HealthDependencyProvider } from '../src/modules/health/health.types';
import { type RedisCommandClient } from '../src/redis/redisClient';

class InMemoryRedisCommandClient implements RedisCommandClient {
  private readonly store = new Map<string, { value: string; expiresAtMs?: number }>();
  public nowOffsetMs = 0;

  private now(): number {
    return Date.now() + this.nowOffsetMs;
  }

  private getValidEntry(key: string) {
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
    const entry = this.getValidEntry(key);
    return entry ? (entry.value as unknown as TData) : null;
  }

  public async set(
    key: string,
    value: string,
    options?: { ex?: number; nx?: boolean },
  ): Promise<string | null> {
    if (options?.nx && this.getValidEntry(key) !== undefined) {
      return null;
    }
    const expiresAtMs =
      options?.ex !== undefined ? this.now() + options.ex * 1000 : undefined;
    this.store.set(key, { value, expiresAtMs });
    return 'OK';
  }

  public async del(...keys: string[]): Promise<number> {
    let deleted = 0;
    for (const key of keys) {
      if (this.store.delete(key)) deleted++;
    }
    return deleted;
  }

  public async incr(key: string): Promise<number> {
    const existing = this.getValidEntry(key);
    const next = (existing ? Number(existing.value) : 0) + 1;
    this.store.set(key, { value: String(next), expiresAtMs: existing?.expiresAtMs });
    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const entry = this.getValidEntry(key);
    if (!entry) return 0;
    entry.expiresAtMs = this.now() + seconds * 1000;
    return 1;
  }

  public async ttl(key: string): Promise<number> {
    const entry = this.getValidEntry(key);
    if (!entry) return -2;
    if (entry.expiresAtMs === undefined) return -1;
    return Math.max(0, Math.ceil((entry.expiresAtMs - this.now()) / 1000));
  }

  public dumpKeys(): string[] {
    return Array.from(this.store.keys());
  }

  public dumpValues(): string[] {
    return Array.from(this.store.values()).map((e) => e.value);
  }
}

class InMemoryAuthRepository implements AuthRepository {
  public readonly users = new Map<string, InternalAuthUser>();
  public readonly sessions = new Map<string, AuthSessionRecord>();

  public generateSessionId(): string {
    return crypto.randomUUID();
  }

  public seedUser(user: InternalAuthUser): void {
    this.users.set(user.id, { ...user, knownDeviceHashes: [...user.knownDeviceHashes] });
  }

  public async findUserById(userId: string): Promise<InternalAuthUser | null> {
    return this.users.get(userId) ?? null;
  }

  public async findUserByPhone(phone: string): Promise<InternalAuthUser | null> {
    for (const user of this.users.values()) {
      if (user.phone === phone) return user;
    }
    return null;
  }

  public async findAdminByIdentifier(
    identifier: string,
  ): Promise<InternalAuthUser | null> {
    const clean = identifier.trim().toLowerCase();
    const cleanPhone = identifier.trim().replace(/^\+91/, '').replace(/[\s-]/g, '');
    for (const user of this.users.values()) {
      if (
        user.role === 'admin' &&
        (user.email?.toLowerCase() === clean || user.phone === cleanPhone)
      ) {
        return user;
      }
    }
    return null;
  }

  public async createCustomerUser(params: {
    name: string;
    phone: string;
    language: AppLanguage;
  }): Promise<InternalAuthUser> {
    const user: InternalAuthUser = {
      id: `usr_${crypto.randomUUID()}`,
      name: params.name,
      phone: params.phone,
      role: 'customer',
      language: params.language,
      isSuspended: false,
      totalRides: 0,
      knownDeviceHashes: [],
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  public async registerKnownDevice(
    userId: string,
    deviceHash: string,
  ): Promise<void> {
    const user = this.users.get(userId);
    if (user && !user.knownDeviceHashes.includes(deviceHash)) {
      user.knownDeviceHashes.push(deviceHash);
    }
  }

  public async createSession(
    input: CreateSessionInput,
  ): Promise<AuthSessionRecord> {
    const record: AuthSessionRecord = {
      id: input.sessionId ?? this.generateSessionId(),
      userId: input.userId,
      role: input.role,
      familyId: input.familyId,
      currentTokenIdHash: input.currentTokenIdHash,
      status: 'active',
      deviceHash: input.deviceHash,
      amr: [...input.amr],
      stepUpAt: input.stepUpAt,
      expiresAt: input.expiresAt,
      createdAt: new Date(),
    };
    this.sessions.set(record.id, record);
    return record;
  }

  public async findSessionById(
    sessionId: string,
  ): Promise<AuthSessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  public async findSessionByFamilyId(
    familyId: string,
  ): Promise<AuthSessionRecord | null> {
    for (const session of this.sessions.values()) {
      if (session.familyId === familyId) return session;
    }
    return null;
  }

  public async rotateSessionTokenIfMatch(params: {
    sessionId: string;
    expectedTokenIdHash: string;
    nextTokenIdHash: string;
    nextExpiresAt: Date;
  }): Promise<boolean> {
    const session = this.sessions.get(params.sessionId);
    if (
      !session ||
      session.status !== 'active' ||
      session.currentTokenIdHash !== params.expectedTokenIdHash ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      return false;
    }
    session.currentTokenIdHash = params.nextTokenIdHash;
    session.expiresAt = params.nextExpiresAt;
    session.lastRotatedAt = new Date();
    return true;
  }

  public async markSessionCompromised(
    familyId: string,
    reason: string,
  ): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.familyId === familyId) {
        session.status = 'compromised';
        session.revokedReason = reason;
        session.currentTokenIdHash = crypto.randomUUID();
      }
    }
  }

  public async revokeSessionById(
    sessionId: string,
    reason: string,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.status = 'revoked';
      session.revokedReason = reason;
    }
  }

  public async revokeAllUserSessions(
    userId: string,
    reason: string,
  ): Promise<void> {
    for (const session of this.sessions.values()) {
      if (session.userId === userId && session.status === 'active') {
        session.status = 'revoked';
        session.revokedReason = reason;
      }
    }
  }

  public async updateSessionStepUp(
    sessionId: string,
    stepUpAt: Date,
    nextTokenIdHash: string,
    deviceHash?: string,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session && session.status === 'active') {
      session.stepUpAt = stepUpAt;
      session.currentTokenIdHash = nextTokenIdHash;
      if (deviceHash) {
        session.deviceHash = deviceHash;
      }
      if (!session.amr.includes('otp')) {
        session.amr.push('otp');
      }
    }
  }
}

class CapturingSmsGateway implements SmsGatewayAdapter {
  public readonly isConfigured = true;
  public readonly providerName = 'test-sms-capture';
  public sentMessages: SmsOtpDispatchInput[] = [];

  public async sendOtp(input: SmsOtpDispatchInput): Promise<SmsDispatchResult> {
    this.sentMessages.push(input);
    return {
      accepted: true,
      providerMessageId: `msg_${this.sentMessages.length}`,
    };
  }

  public get lastOtp(): string {
    const last = this.sentMessages[this.sentMessages.length - 1];
    assert.ok(last, 'Expected SMS gateway to have received at least one OTP');
    return last.otp;
  }
}

const TEST_ACCESS_SECRET = 'test_access_secret_minimum_32_characters_long_key_1';
const TEST_REFRESH_SECRET = 'test_refresh_secret_minimum_32_characters_long_key_2';
const TEST_OTP_SECRET = 'test_otp_hmac_secret_minimum_32_characters_long_key_3';

function createAuthTestEnv(overrides: Partial<EnvConfig> = {}): EnvConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    timezone: 'Asia/Kolkata',
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    corsAllowedOrigins: ['https://admin.dharride.test'],
    logLevel: 'silent',
    requestLoggingEnabled: false,
    jwtAccessSecret: TEST_ACCESS_SECRET,
    jwtRefreshSecret: TEST_REFRESH_SECRET,
    otpHashSecret: TEST_OTP_SECRET,
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 2592000,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 40,
    otpMaxAttempts: 5,
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: false,
    ...overrides,
  };
}

const healthyDeps: HealthDependencyProvider = {
  async getDatabaseHealthSnapshots() {
    return [];
  },
  async verifyRedisConnection() {
    return {
      name: 'redis',
      label: 'Upstash Redis',
      configured: true,
      status: 'connected',
      lastCheckedAt: new Date().toISOString(),
    };
  },
};

async function startAuthTestServer(options?: {
  authRepo?: AuthRepository;
  redisClient?: RedisCommandClient | null;
  smsGateway?: SmsGatewayAdapter;
  envOverrides?: Partial<EnvConfig>;
}) {
  const env = createAuthTestEnv(options?.envOverrides);
  const logger = createLogger('silent');
  const redisClient =
    options?.redisClient !== undefined
      ? options.redisClient
      : new InMemoryRedisCommandClient();
  const authRepo = options?.authRepo ?? new InMemoryAuthRepository();
  const otpStore = new RedisOtpStore({
    getRedisClient: () => redisClient,
    logger,
  });
  const authModule = createAuthModule({
    env,
    logger,
    authRepo,
    otpStore,
    smsGateway: options?.smsGateway ?? new CapturingSmsGateway(),
  });

  const app = createApp({
    env,
    logger,
    healthDependencyProvider: healthyDeps,
    authModule,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('unconfigured SMS gateway rejects app OTP send and admin 2FA challenge with 503 SERVICE_UNAVAILABLE', async () => {
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'adm_1',
    name: 'DharRide Admin',
    phone: '9999900000',
    email: 'admin@dharride.test',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: await hashPassword('StrongPass!2026'),
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  const srv = await startAuthTestServer({
    authRepo: repo,
    smsGateway: new UnconfiguredSmsGatewayAdapter(),
  });

  try {
    const appRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345' }),
    });
    assert.equal(appRes.status, 503);
    const appBody = (await appRes.json()) as { success: boolean; code: string };
    assert.equal(appBody.success, false);
    assert.equal(appBody.code, 'SERVICE_UNAVAILABLE');

    const adminRes = await fetch(`${srv.baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.test',
        password: 'StrongPass!2026',
      }),
    });
    assert.equal(adminRes.status, 503);
    const adminBody = (await adminRes.json()) as { success: boolean; code: string };
    assert.equal(adminBody.success, false);
    assert.equal(adminBody.code, 'SERVICE_UNAVAILABLE');
  } finally {
    await srv.close();
  }
});

test('OTP generation is hashed in Redis, enforces 30s resend cooldown, 5 max attempts, 120s expiry, single-use, and registers customer securely', async () => {
  const redis = new InMemoryRedisCommandClient();
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();

  const srv = await startAuthTestServer({
    authRepo: repo,
    redisClient: redis,
    smsGateway: sms,
  });

  try {
    // 1. Send OTP
    const sendRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+91 9822012345' }),
    });
    assert.equal(sendRes.status, 200);
    const sendJson = (await sendRes.json()) as {
      otp?: string;
      otpExpiresInSeconds: number;
      resendCooldownSeconds: number;
      maxAttempts: number;
    };
    assert.equal(sendJson.otp, undefined);
    assert.equal(sendJson.otpExpiresInSeconds, 120);
    assert.equal(sendJson.resendCooldownSeconds, 40);
    assert.equal(sendJson.maxAttempts, 5);

    const capturedOtp = sms.lastOtp;
    assert.match(capturedOtp, /^[A-Z]{6}$/);

    // Plaintext OTP or raw phone must not appear in Redis keys or stored JSON
    for (const key of redis.dumpKeys()) {
      assert.equal(key.includes('9822012345'), false);
    }
    for (const val of redis.dumpValues()) {
      assert.equal(val.includes(`"${capturedOtp}"`), false);
    }

    // 2. Resend blocked within 30s cooldown
    const resendTooEarly = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345' }),
    });
    assert.equal(resendTooEarly.status, 429);
    const cooldownBody = (await resendTooEarly.json()) as { code: string };
    assert.equal(cooldownBody.code, 'OTP_RESEND_COOLDOWN');

    // 3. Exhaust 5 failed attempts
    const wrongOtp = capturedOtp === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
    for (let i = 1; i <= 4; i++) {
      const failRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9822012345', otp: wrongOtp }),
      });
      assert.equal(failRes.status, 401);
      const body = (await failRes.json()) as { code: string };
      assert.equal(body.code, 'INVALID_OTP');
    }

    const fifthFail = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345', otp: wrongOtp }),
    });
    assert.equal(fifthFail.status, 429);
    const limitBody = (await fifthFail.json()) as { code: string };
    assert.equal(limitBody.code, 'OTP_MAX_ATTEMPTS_EXCEEDED');

    // 4. Advance clock past 40s cooldown, send fresh OTP, expire after 120s
    redis.nowOffsetMs += 41_000;
    const secondSend = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345' }),
    });
    assert.equal(secondSend.status, 200);
    const expiredOtp = sms.lastOtp;

    redis.nowOffsetMs += 121_000;
    const verifyExpired = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345', otp: expiredOtp }),
    });
    assert.equal(verifyExpired.status, 401);
    assert.equal(((await verifyExpired.json()) as { code: string }).code, 'OTP_EXPIRED');

    // 5. Send third OTP and verify successfully for unregistered phone
    const thirdSend = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345' }),
    });
    assert.equal(thirdSend.status, 200);
    const validOtp = sms.lastOtp;

    const verifyOk = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345', otp: validOtp }),
    });
    assert.equal(verifyOk.status, 200);
    const verifyJson = (await verifyOk.json()) as {
      exists: boolean;
      verifiedPhoneToken: string;
    };
    assert.equal(verifyJson.exists, false);
    assert.ok(verifyJson.verifiedPhoneToken);

    // 6. Single-use guarantee: replaying verified OTP fails
    const replayOtp = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345', otp: validOtp }),
    });
    assert.equal(replayOtp.status, 401);

    // 7. Complete customer registration using verifiedPhoneToken
    const regRes = await fetch(
      `${srv.baseUrl}/api/v1/app/auth/customer/register`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verifiedPhoneToken: verifyJson.verifiedPhoneToken,
          name: 'Aditya Patil',
          language: 'mr',
        }),
      },
    );
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as {
      user: { id: string; role: string; language: string; name: string };
      accessToken: string;
      refreshToken: string;
    };
    assert.equal(regJson.user.role, 'customer');
    assert.equal(regJson.user.language, 'mr');
    assert.ok(regJson.accessToken);
    assert.ok(regJson.refreshToken);

    // 8. Fetch /api/v1/app/auth/me with accessToken
    const meRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/me`, {
      headers: { Authorization: `Bearer ${regJson.accessToken}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as {
      id: string;
      name: string;
      phone: string;
      role: string;
    };
    assert.equal(meJson.id, regJson.user.id);
    assert.equal(meJson.name, 'Aditya Patil');
    assert.equal(meJson.phone, '9822012345');
    assert.equal(meJson.role, 'customer');
  } finally {
    await srv.close();
  }
});

test('refresh token rotation, reuse detection revokes token family, and logout invalidates session immediately', async () => {
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'drv_user_1',
    name: 'Ramesh Shinde',
    phone: '9422054321',
    role: 'driver',
    language: 'mr',
    isSuspended: false,
    totalRides: 14,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  const srv = await startAuthTestServer({ authRepo: repo, smsGateway: sms });

  try {
    await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9422054321' }),
    });

    const loginRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9422054321', otp: sms.lastOtp }),
    });
    assert.equal(loginRes.status, 200);
    const session1 = (await loginRes.json()) as {
      user: { role: string };
      accessToken: string;
      refreshToken: string;
    };
    assert.equal(session1.user.role, 'driver');

    // Refresh once -> gets rotated refreshToken2
    const refreshRes1 = await fetch(`${srv.baseUrl}/api/v1/app/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session1.refreshToken }),
    });
    assert.equal(refreshRes1.status, 200);
    const rotated1 = (await refreshRes1.json()) as {
      accessToken: string;
      refreshToken: string;
    };
    assert.notEqual(rotated1.refreshToken, session1.refreshToken);

    // Replay old refreshToken1 -> must detect reuse and revoke entire session family
    const reuseRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session1.refreshToken }),
    });
    assert.equal(reuseRes.status, 401);
    assert.equal(
      ((await reuseRes.json()) as { code: string }).code,
      'REFRESH_TOKEN_REUSE_DETECTED',
    );

    // New rotated token AND access token are now revoked as well
    const useAfterCompromiseRefresh = await fetch(
      `${srv.baseUrl}/api/v1/app/auth/refresh`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rotated1.refreshToken }),
      },
    );
    assert.equal(useAfterCompromiseRefresh.status, 401);

    const useAfterCompromiseMe = await fetch(`${srv.baseUrl}/api/v1/app/auth/me`, {
      headers: { Authorization: `Bearer ${rotated1.accessToken}` },
    });
    assert.equal(useAfterCompromiseMe.status, 401);
  } finally {
    await srv.close();
  }

  // Test clean logout invalidation
  const repo2 = new InMemoryAuthRepository();
  const sms2 = new CapturingSmsGateway();
  repo2.seedUser({
    id: 'cust_1',
    name: 'Sneha Kulkarni',
    phone: '9823098230',
    role: 'customer',
    language: 'en',
    isSuspended: false,
    totalRides: 2,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });
  const srv2 = await startAuthTestServer({ authRepo: repo2, smsGateway: sms2 });

  try {
    await fetch(`${srv2.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9823098230' }),
    });
    const loginRes = await fetch(`${srv2.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9823098230', otp: sms2.lastOtp }),
    });
    const session = (await loginRes.json()) as {
      accessToken: string;
      refreshToken: string;
    };

    const logoutRes = await fetch(`${srv2.baseUrl}/api/v1/app/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await fetch(`${srv2.baseUrl}/api/v1/app/auth/me`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(meAfterLogout.status, 401);
    assert.equal(
      ((await meAfterLogout.json()) as { code: string }).code,
      'SESSION_REVOKED',
    );
  } finally {
    await srv2.close();
  }
});

test('RBAC blocks unauthorized roles, suspended accounts, and Admin bypass attempts', async () => {
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'cust_ok',
    name: 'Active Customer',
    phone: '9811111111',
    role: 'customer',
    language: 'en',
    isSuspended: false,
    totalRides: 1,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });
  repo.seedUser({
    id: 'cust_susp',
    name: 'Suspended User',
    phone: '9822222222',
    role: 'customer',
    language: 'en',
    isSuspended: true,
    totalRides: 0,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  const srv = await startAuthTestServer({ authRepo: repo, smsGateway: sms });

  try {
    // Unauthenticated /me fails 401
    const unauthMe = await fetch(`${srv.baseUrl}/api/v1/app/auth/me`);
    assert.equal(unauthMe.status, 401);

    // Suspended account cannot sign in
    await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822222222' }),
    });
    const suspVerify = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822222222', otp: sms.lastOtp }),
    });
    assert.equal(suspVerify.status, 403);
    assert.equal(
      ((await suspVerify.json()) as { code: string }).code,
      'ACCOUNT_SUSPENDED',
    );

    // Active customer cannot access Admin routes
    await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9811111111' }),
    });
    const custLogin = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9811111111', otp: sms.lastOtp }),
    });
    const { accessToken } = (await custLogin.json()) as { accessToken: string };

    const adminMeAttempt = await fetch(`${srv.baseUrl}/api/v1/admin/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    assert.equal(adminMeAttempt.status, 403);
    assert.equal(((await adminMeAttempt.json()) as { code: string }).code, 'FORBIDDEN');

    // Crafted admin token claiming only password ('pwd') without 'otp' 2FA is rejected
    const jwtOnlyPwd = new JwtService({
      jwtAccessSecret: TEST_ACCESS_SECRET,
      jwtRefreshSecret: TEST_REFRESH_SECRET,
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 2592000,
    });
    const adminId = 'adm_crafted';
    repo.seedUser({
      id: adminId,
      name: 'Admin Crafted',
      phone: '9999911111',
      role: 'admin',
      language: 'en',
      isSuspended: false,
      totalRides: 0,
      knownDeviceHashes: [],
      createdAt: new Date().toISOString(),
    });
    const sid = repo.generateSessionId();
    const fid = crypto.randomUUID();
    const issued = jwtOnlyPwd.issueSessionTokens({
      userId: adminId,
      role: 'admin',
      sessionId: sid,
      familyId: fid,
      amr: ['pwd'],
    });
    await repo.createSession({
      sessionId: sid,
      userId: adminId,
      role: 'admin',
      familyId: fid,
      currentTokenIdHash: 'abc',
      amr: ['pwd'],
      expiresAt: new Date(issued.refreshExpiresAt),
    });

    const bypass2faRes = await fetch(`${srv.baseUrl}/api/admin/auth/me`, {
      headers: { Authorization: `Bearer ${issued.accessToken}` },
    });
    assert.equal(bypass2faRes.status, 403);
    assert.equal(
      ((await bypass2faRes.json()) as { code: string }).code,
      'ADMIN_2FA_REQUIRED',
    );
  } finally {
    await srv.close();
  }
});

test('Admin login requires mandatory 2FA, detects new device, sets secure cookie, and enforces step-up for sensitive actions', async () => {
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'adm_real',
    name: 'System Admin',
    phone: '9999900000',
    email: 'admin@dharride.test',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: await hashPassword('DharRide@Admin2026'),
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  const srv = await startAuthTestServer({ authRepo: repo, smsGateway: sms });

  try {
    // Direct password-only login rejected
    const directRes = await fetch(`${srv.baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.test',
        credential: 'DharRide@Admin2026',
      }),
    });
    assert.equal(directRes.status, 403);
    assert.equal(
      ((await directRes.json()) as { code: string }).code,
      'ADMIN_2FA_REQUIRED',
    );

    // Step 1 with wrong password fails
    const badPwdRes = await fetch(`${srv.baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.test',
        password: 'WrongPassword!',
      }),
    });
    assert.equal(badPwdRes.status, 401);

    // Step 1 valid password from new device
    const step1Res = await fetch(`${srv.baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.test',
        password: 'DharRide@Admin2026',
        deviceFingerprint: 'browser-workstation-01',
      }),
    });
    assert.equal(step1Res.status, 200);
    const challenge = (await step1Res.json()) as {
      challengeToken: string;
      maskedPhone: string;
      isNewDevice: boolean;
      mode: string;
    };
    assert.equal(challenge.mode, 'live_backend');
    assert.equal(challenge.isNewDevice, true);
    assert.match(sms.lastOtp, /^[A-Z]{6}$/);

    // Device mismatch during OTP verification must be rejected
    const mismatchRes = await fetch(`${srv.baseUrl}/api/admin/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken: challenge.challengeToken,
        otp: sms.lastOtp,
        deviceFingerprint: 'different-browser-99',
      }),
    });
    assert.equal(mismatchRes.status, 401);
    assert.equal(
      ((await mismatchRes.json()) as { code: string }).code,
      'DEVICE_MISMATCH',
    );

    // Step 2 verify OTP succeeds and sets HttpOnly cookie
    const step2Res = await fetch(`${srv.baseUrl}/api/admin/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken: challenge.challengeToken,
        otp: sms.lastOtp,
        deviceFingerprint: 'browser-workstation-01',
      }),
    });
    assert.equal(step2Res.status, 200);
    const setCookie = step2Res.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes('dharride_admin_token='));
    assert.ok(setCookie.includes('HttpOnly'));
    const verified = (await step2Res.json()) as {
      admin: { id: string; role: string };
      token: string;
    };
    assert.equal(verified.admin.id, 'adm_real');
    assert.equal(verified.admin.role, 'admin');

    // Cookie-authenticated GET /api/admin/auth/me works cleanly
    const cookieTokenPair = setCookie.split(';')[0];
    const meWithCookie = await fetch(`${srv.baseUrl}/api/admin/auth/me`, {
      headers: { Cookie: cookieTokenPair },
    });
    assert.equal(meWithCookie.status, 200);

    // Sensitive action from DIFFERENT device requires step-up 2FA
    const logoutAllNewDevice = await fetch(
      `${srv.baseUrl}/api/admin/auth/logout-all`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${verified.token}`,
          'X-Device-Fingerprint': 'untrusted-new-device',
        },
      },
    );
    assert.equal(logoutAllNewDevice.status, 403);
    assert.equal(
      ((await logoutAllNewDevice.json()) as { code: string }).code,
      'STEP_UP_2FA_REQUIRED',
    );

    // Sensitive action step-up verification succeeds and grants updated token
    const stepUpReq = await fetch(
      `${srv.baseUrl}/api/admin/auth/step-up/request`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${verified.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ deviceFingerprint: 'untrusted-new-device' }),
      },
    );
    assert.equal(stepUpReq.status, 200);
    const stepUpChallenge = (await stepUpReq.json()) as { challengeToken: string };

    const stepUpVerify = await fetch(
      `${srv.baseUrl}/api/admin/auth/step-up/verify`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${verified.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          challengeToken: stepUpChallenge.challengeToken,
          otp: sms.lastOtp,
          deviceFingerprint: 'untrusted-new-device',
        }),
      },
    );
    assert.equal(stepUpVerify.status, 200);
    const steppedUp = (await stepUpVerify.json()) as { token: string };

    const logoutAllOk = await fetch(`${srv.baseUrl}/api/admin/auth/logout-all`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${steppedUp.token}`,
        'X-Device-Fingerprint': 'untrusted-new-device',
      },
    });
    assert.equal(logoutAllOk.status, 200);
  } finally {
    await srv.close();
  }
});

test('Redis failure fails safely with 503 REDIS_UNAVAILABLE instead of bypassing rate limits', async () => {
  const srv = await startAuthTestServer({
    redisClient: null,
    smsGateway: new CapturingSmsGateway(),
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822012345' }),
    });
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { code: string }).code, 'REDIS_UNAVAILABLE');
  } finally {
    await srv.close();
  }
});

test('Profile DB unavailability fails safely with 503 DATABASE_UNAVAILABLE without mock fallbacks', async () => {
  const sms = new CapturingSmsGateway();
  const dbDownRepo = new MongooseAuthRepository(() => null);
  const srv = await startAuthTestServer({
    authRepo: dbDownRepo,
    smsGateway: sms,
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.test',
        password: 'DharRide@Admin2026',
      }),
    });
    assert.equal(res.status, 503);
    assert.equal(
      ((await res.json()) as { code: string }).code,
      'DATABASE_UNAVAILABLE',
    );
  } finally {
    await srv.close();
  }
});

test('Admin bootstrap creates initial admin with scrypt hash once and blocks duplicate or weak attempts', async () => {
  const authRepo = new InMemoryAuthRepository();
  const createdHashes: string[] = [];

  const bootstrapRepo: AdminBootstrapRepository = {
    async hasExistingAdmin() {
      return Array.from(authRepo.users.values()).some((u) => u.role === 'admin');
    },
    async findConflictByPhoneOrEmail(phone, email) {
      return Array.from(authRepo.users.values()).some(
        (u) => u.phone === phone || (email && u.email === email),
      );
    },
    async createInitialAdmin(params) {
      createdHashes.push(params.passwordHash);
      const created: InternalAuthUser = {
        id: 'adm_boot_1',
        name: params.name,
        phone: params.phone,
        email: params.email,
        role: 'admin',
        language: 'en',
        isSuspended: false,
        totalRides: 0,
        passwordHash: params.passwordHash,
        knownDeviceHashes: [],
        createdAt: new Date().toISOString(),
      };
      authRepo.seedUser(created);
      return {
        id: created.id,
        name: created.name,
        phone: created.phone,
        email: created.email,
        role: created.role,
        language: created.language,
        isSuspended: created.isSuspended,
        totalRides: created.totalRides,
        createdAt: created.createdAt,
      };
    },
  };

  // Weak password rejected before DB creation
  await assert.rejects(
    () =>
      bootstrapInitialAdmin(
        {
          name: 'Admin',
          phone: '9999900000',
          email: 'admin@dharride.test',
          password: 'weak',
        },
        bootstrapRepo,
      ),
    (err: { code?: string }) => err.code === 'VALIDATION_ERROR',
  );

  const created = await bootstrapInitialAdmin(
    {
      name: 'Primary Admin',
      phone: '+91 9999900000',
      email: 'admin@dharride.test',
      password: 'Strong@Admin#2026',
    },
    bootstrapRepo,
  );
  assert.equal(created.role, 'admin');
  assert.equal(created.phone, '9999900000');
  assert.equal(createdHashes.length, 1);
  assert.ok(createdHashes[0].startsWith('scrypt:'));
  assert.equal(createdHashes[0].includes('Strong@Admin#2026'), false);

  // Second run must be permanently blocked
  await assert.rejects(
    () =>
      bootstrapInitialAdmin(
        {
          name: 'Second Rogue Admin',
          phone: '9888800000',
          email: 'rogue@dharride.test',
          password: 'AnotherStrong@2026',
        },
        bootstrapRepo,
      ),
    (err: { code?: string }) => err.code === 'ADMIN_ALREADY_BOOTSTRAPPED',
  );

  // No public admin signup HTTP route exists
  const srv = await startAuthTestServer({ authRepo });
  try {
    const pubSignup = await fetch(`${srv.baseUrl}/api/v1/admin/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9888800000', password: 'Strong@Admin#2026' }),
    });
    assert.equal(pubSignup.status, 404);
  } finally {
    await srv.close();
  }
});

test('concurrent refresh token requests allow only one winner and revoke the compromised family', async () => {
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'cust_race',
    name: 'Race Customer',
    phone: '9812345678',
    role: 'customer',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  const srv = await startAuthTestServer({ authRepo: repo, smsGateway: sms });

  try {
    await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9812345678' }),
    });
    const verifyRes = await fetch(`${srv.baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9812345678', otp: sms.lastOtp }),
    });
    const loginBody = (await verifyRes.json()) as {
      accessToken: string;
      refreshToken: string;
    };

    const [resA, resB] = await Promise.all([
      fetch(`${srv.baseUrl}/api/v1/app/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: loginBody.refreshToken }),
      }),
      fetch(`${srv.baseUrl}/api/v1/app/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: loginBody.refreshToken }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 401]);

    const loserRes = resA.status === 401 ? resA : resB;
    const loserBody = (await loserRes.json()) as { code: string };
    assert.equal(loserBody.code, 'REFRESH_TOKEN_REUSE_DETECTED');

    // Family was marked compromised, so even the winning rotated refresh token is now revoked
    const winnerRes = resA.status === 200 ? resA : resB;
    const winnerBody = (await winnerRes.json()) as {
      accessToken: string;
      refreshToken: string;
    };
    const followUpRefresh = await fetch(`${srv.baseUrl}/api/v1/app/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: winnerBody.refreshToken }),
    });
    assert.equal(followUpRefresh.status, 401);
  } finally {
    await srv.close();
  }
});

test('JWT verification rejects alg=none, wrong alg/signature, bad issuer/audience, expiry, and token type confusion', async () => {
  const jwtService = new JwtService({
    jwtAccessSecret: TEST_ACCESS_SECRET,
    jwtRefreshSecret: TEST_REFRESH_SECRET,
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 3600,
  });

  const pair = jwtService.issueSessionTokens({
    userId: 'usr_jwt_1',
    role: 'customer',
    sessionId: 'sess_1',
    familyId: 'fam_1',
    amr: ['otp'],
  });

  // Token type swap: refresh token cannot pass access verification & vice versa
  assert.throws(
    () => jwtService.verifyAccessToken(pair.refreshToken),
    (err: { code?: string }) => err.code === 'UNAUTHORIZED',
  );
  assert.throws(
    () => jwtService.verifyRefreshToken(pair.accessToken),
    (err: { code?: string }) => err.code === 'REFRESH_TOKEN_INVALID',
  );

  // Unsigned alg:none token rejected
  const headerNone = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
    'base64url',
  );
  const payloadFake = Buffer.from(
    JSON.stringify({
      sub: 'usr_jwt_1',
      role: 'admin',
      sid: 'sess_1',
      fid: 'fam_1',
      jti: 'j1',
      amr: ['pwd', 'otp'],
      typ: 'access',
      iss: 'dharride-api',
      aud: 'dharride-app-access',
    }),
  ).toString('base64url');
  assert.throws(
    () => jwtService.verifyAccessToken(`${headerNone}.${payloadFake}.`),
    (err: { code?: string }) => err.code === 'UNAUTHORIZED',
  );

  // Wrong algorithm (HS384) signed with the same secret rejected
  const wrongAlg = jwt.sign(
    {
      sub: 'usr_jwt_1',
      role: 'customer',
      sid: 'sess_1',
      fid: 'fam_1',
      jti: 'j1',
      amr: ['otp'],
      typ: 'access',
    },
    TEST_ACCESS_SECRET,
    {
      algorithm: 'HS384',
      issuer: 'dharride-api',
      audience: 'dharride-app-access',
      expiresIn: 300,
    },
  );
  assert.throws(
    () => jwtService.verifyAccessToken(wrongAlg),
    (err: { code?: string }) => err.code === 'UNAUTHORIZED',
  );

  // Wrong audience rejected
  const wrongAud = jwt.sign(
    {
      sub: 'usr_jwt_1',
      role: 'customer',
      sid: 'sess_1',
      fid: 'fam_1',
      jti: 'j1',
      amr: ['otp'],
      typ: 'access',
    },
    TEST_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'dharride-api',
      audience: 'wrong-audience',
      expiresIn: 300,
    },
  );
  assert.throws(
    () => jwtService.verifyAccessToken(wrongAud),
    (err: { code?: string }) => err.code === 'UNAUTHORIZED',
  );

  // Expired access token rejected
  const expired = jwt.sign(
    {
      sub: 'usr_jwt_1',
      role: 'customer',
      sid: 'sess_1',
      fid: 'fam_1',
      jti: 'j1',
      amr: ['otp'],
      typ: 'access',
    },
    TEST_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'dharride-api',
      audience: 'dharride-app-access',
      expiresIn: -10,
    },
  );
  assert.throws(
    () => jwtService.verifyAccessToken(expired),
    (err: { code?: string }) => err.code === 'UNAUTHORIZED',
  );
});

test('suspended Admin mid-session is blocked, device-header stripping fails step-up, and cookies enforce Secure + HttpOnly in production', async () => {
  const sms = new CapturingSmsGateway();
  const repo = new InMemoryAuthRepository();
  repo.seedUser({
    id: 'adm_prod',
    name: 'Prod Admin',
    phone: '9999900001',
    email: 'prodadmin@dharride.test',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: await hashPassword('ProdAdmin!2026#'),
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  // Env config enforces distinct secrets and Secure cookie in production
  assert.throws(
    () =>
      parseEnvConfig({
        NODE_ENV: 'production',
        PROFILE_MONGODB_URI: 'mongodb://localhost/p',
        RIDE_MONGODB_URI: 'mongodb://localhost/r',
        UPSTASH_REDIS_REST_URL: 'https://test.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'token-abc',
        CORS_ALLOWED_ORIGINS: 'https://admin.dharride.test',
        JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
        JWT_REFRESH_SECRET: TEST_ACCESS_SECRET,
        OTP_HASH_SECRET: TEST_OTP_SECRET,
      }),
    /must be distinct/,
  );

  assert.throws(
    () =>
      parseEnvConfig({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
        PROFILE_MONGODB_URI: 'mongodb://localhost/p',
        RIDE_MONGODB_URI: 'mongodb://localhost/r',
        UPSTASH_REDIS_REST_URL: 'https://test.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'token-abc',
        CORS_ALLOWED_ORIGINS: 'https://admin.dharride.test',
        JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
        JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
        OTP_HASH_SECRET: TEST_OTP_SECRET,
      }),
    /COOKIE_SECURE cannot be disabled in production/,
  );

  const srv = await startAuthTestServer({
    authRepo: repo,
    smsGateway: sms,
    envOverrides: { cookieSecure: true },
  });

  try {
    const step1 = await fetch(`${srv.baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'prodadmin@dharride.test',
        password: 'ProdAdmin!2026#',
        deviceFingerprint: 'bound-laptop-fp',
      }),
    });
    const { challengeToken } = (await step1.json()) as { challengeToken: string };

    const step2 = await fetch(`${srv.baseUrl}/api/admin/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken,
        otp: sms.lastOtp,
        deviceFingerprint: 'bound-laptop-fp',
      }),
    });
    assert.equal(step2.status, 200);
    const setCookie = step2.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('Secure'));
    assert.ok(setCookie.includes('SameSite=Strict'));

    const { token } = (await step2.json()) as { token: string };

    // Stripping X-Device-Fingerprint header on device-bound sensitive action fails step-up check
    const strippedFp = await fetch(`${srv.baseUrl}/api/admin/auth/logout-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(strippedFp.status, 403);
    assert.equal(
      ((await strippedFp.json()) as { code: string }).code,
      'STEP_UP_2FA_REQUIRED',
    );

    // Suspending the Admin immediately invalidates active tokens and clears access
    const adminUser = repo.users.get('adm_prod')!;
    adminUser.isSuspended = true;

    const meWhileSuspended = await fetch(`${srv.baseUrl}/api/admin/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meWhileSuspended.status, 403);
    assert.equal(
      ((await meWhileSuspended.json()) as { code: string }).code,
      'ACCOUNT_SUSPENDED',
    );

    // Logout clears Admin cookie with Secure + HttpOnly + SameSite=Strict
    const logoutRes = await fetch(`${srv.baseUrl}/api/admin/auth/logout`, {
      method: 'POST',
    });
    assert.equal(logoutRes.status, 200);
    const clearCookieHeader = logoutRes.headers.get('set-cookie') ?? '';
    assert.ok(clearCookieHeader.includes('dharride_admin_token=;'));
    assert.ok(clearCookieHeader.includes('HttpOnly'));
    assert.ok(clearCookieHeader.includes('Secure'));
    assert.ok(clearCookieHeader.includes('SameSite=Strict'));
  } finally {
    await srv.close();
  }
});
