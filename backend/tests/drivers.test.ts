import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app';
import { type EnvConfig } from '../src/config/env';
import { createLogger } from '../src/logs/logger';
import { createAuthModule } from '../src/modules/auth';
import {
  type AuthRepository,
  type CreateSessionInput,
} from '../src/modules/auth/auth.repository';
import {
  type AppLanguage,
  type AuthSessionRecord,
  type InternalAuthUser,
} from '../src/modules/auth/auth.types';
import { hashPassword } from '../src/modules/auth/cryptoService';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import {
  type SmsDispatchResult,
  type SmsGatewayAdapter,
  type SmsOtpDispatchInput,
} from '../src/modules/auth/smsGateway';
import { createDriverModule } from '../src/modules/drivers';
import { type DriverRepository } from '../src/modules/drivers/driver.repository';
import {
  ALL_KYC_SLOTS,
  type DriverAvailability,
  type DriverKycDocumentsRecord,
  type DriverProfileRecord,
  type DriverVerificationStatus,
  type KycAuditAction,
  type KycAuditLogRecord,
  type KycDocumentSlot,
  type StoredKycDocumentMeta,
} from '../src/modules/drivers/driver.types';
import { type HealthDependencyProvider } from '../src/modules/health/health.types';
import { type RedisCommandClient } from '../src/redis/redisClient';
import {
  type PrivateStorageProvider,
  type PutPrivateObjectInput,
  type PutPrivateObjectResult,
  type SignedUrlResult,
} from '../src/storage/privateStorage';
import { CloudflareR2StorageProvider } from '../src/storage/r2StorageProvider';
import { AppError } from '../src/utils/appError';

class InMemoryRedis implements RedisCommandClient {
  private readonly store = new Map<string, { value: string; expiresAtMs?: number }>();

  private getValid(key: string) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs !== undefined && Date.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  public async ping(): Promise<string> {
    return 'PONG';
  }

  public async get<TData = string>(key: string): Promise<TData | null> {
    const e = this.getValid(key);
    return e ? (e.value as unknown as TData) : null;
  }

  public async set(
    key: string,
    value: string,
    options?: { ex?: number },
  ): Promise<string | null> {
    this.store.set(key, {
      value,
      expiresAtMs: options?.ex ? Date.now() + options.ex * 1000 : undefined,
    });
    return 'OK';
  }

  public async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) if (this.store.delete(k)) count++;
    return count;
  }

  public async incr(key: string): Promise<number> {
    const cur = this.getValid(key);
    const next = (cur ? Number(cur.value) : 0) + 1;
    this.store.set(key, { value: String(next), expiresAtMs: cur?.expiresAtMs });
    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const cur = this.getValid(key);
    if (!cur) return 0;
    cur.expiresAtMs = Date.now() + seconds * 1000;
    return 1;
  }

  public async ttl(key: string): Promise<number> {
    const cur = this.getValid(key);
    if (!cur) return -2;
    if (!cur.expiresAtMs) return -1;
    return Math.max(0, Math.ceil((cur.expiresAtMs - Date.now()) / 1000));
  }
}

class TestAuthRepo implements AuthRepository {
  public readonly users = new Map<string, InternalAuthUser>();
  public readonly sessions = new Map<string, AuthSessionRecord>();

  public generateSessionId(): string {
    return crypto.randomUUID();
  }

  public seedUser(u: InternalAuthUser): void {
    this.users.set(u.id, { ...u, knownDeviceHashes: [...u.knownDeviceHashes] });
  }

  public async findUserById(userId: string) {
    return this.users.get(userId) ?? null;
  }

  public async findUserByPhone(phone: string) {
    for (const u of this.users.values()) {
      if (u.phone === phone) return u;
    }
    return null;
  }

  public async findAdminByIdentifier(identifier: string) {
    const clean = identifier.trim().toLowerCase();
    const cleanPhone = identifier.trim().replace(/^\+91/, '').replace(/[\s-]/g, '');
    for (const u of this.users.values()) {
      if (
        u.role === 'admin' &&
        (u.email?.toLowerCase() === clean || u.phone === cleanPhone)
      ) {
        return u;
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

  public async registerKnownDevice(userId: string, deviceHash: string) {
    const user = this.users.get(userId);
    if (user && !user.knownDeviceHashes.includes(deviceHash)) {
      user.knownDeviceHashes.push(deviceHash);
    }
  }

  public async createSession(input: CreateSessionInput): Promise<AuthSessionRecord> {
    const s: AuthSessionRecord = {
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
    this.sessions.set(s.id, s);
    return s;
  }

  public async findSessionById(sessionId: string) {
    return this.sessions.get(sessionId) ?? null;
  }

  public async findSessionByFamilyId(familyId: string) {
    for (const s of this.sessions.values()) {
      if (s.familyId === familyId) return s;
    }
    return null;
  }

  public async rotateSessionTokenIfMatch(params: {
    sessionId: string;
    expectedTokenIdHash: string;
    nextTokenIdHash: string;
    nextExpiresAt: Date;
  }): Promise<boolean> {
    const s = this.sessions.get(params.sessionId);
    if (
      !s ||
      s.status !== 'active' ||
      s.currentTokenIdHash !== params.expectedTokenIdHash ||
      s.expiresAt.getTime() <= Date.now()
    ) {
      return false;
    }
    s.currentTokenIdHash = params.nextTokenIdHash;
    s.expiresAt = params.nextExpiresAt;
    return true;
  }

  public async markSessionCompromised(familyId: string, reason: string) {
    for (const s of this.sessions.values()) {
      if (s.familyId === familyId) {
        s.status = 'compromised';
        s.revokedReason = reason;
      }
    }
  }

  public async revokeSessionById(sessionId: string, reason: string) {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.status = 'revoked';
      s.revokedReason = reason;
    }
  }

  public async revokeAllUserSessions(userId: string, reason: string) {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && s.status === 'active') {
        s.status = 'revoked';
        s.revokedReason = reason;
      }
    }
  }

  public async updateSessionStepUp(
    sessionId: string,
    stepUpAt: Date,
    nextTokenIdHash: string,
    deviceHash?: string,
  ) {
    const s = this.sessions.get(sessionId);
    if (s && s.status === 'active') {
      s.stepUpAt = stepUpAt;
      s.currentTokenIdHash = nextTokenIdHash;
      if (deviceHash) s.deviceHash = deviceHash;
    }
  }
}

class InMemoryDriverRepo implements DriverRepository {
  private readonly authRepo: TestAuthRepo;
  public readonly drivers = new Map<string, DriverProfileRecord>();
  public readonly docs = new Map<string, DriverKycDocumentsRecord>();
  public readonly audits: KycAuditLogRecord[] = [];

  constructor(authRepo: TestAuthRepo) {
    this.authRepo = authRepo;
  }

  public async registerDriver(params: {
    userId: string;
    name: string;
    phone: string;
    autoNumber: string;
    upiId?: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    const user = this.authRepo.users.get(params.userId);
    if (!user) {
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }
    for (const d of this.drivers.values()) {
      if (d.userId === params.userId || d.autoNumber === params.autoNumber) {
        throw new AppError(
          'Duplicate Driver registration: account or vehicle already registered.',
          409,
          'DRIVER_ALREADY_REGISTERED',
        );
      }
    }

    const now = new Date().toISOString();
    const record: DriverProfileRecord = {
      id: `drv_${crypto.randomUUID()}`,
      userId: params.userId,
      name: params.name.trim(),
      phone: user.phone,
      autoNumber: params.autoNumber,
      upiId: params.upiId,
      verificationStatus: 'pending',
      isSuspended: false,
      availability: 'offline',
      rating: 4.8,
      totalRides: 0,
      totalEarnings: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.drivers.set(record.id, record);

    if (user.role === 'customer') {
      user.role = 'driver';
      for (const sess of this.authRepo.sessions.values()) {
        if (sess.userId === user.id && sess.status === 'active') {
          sess.role = 'driver';
        }
      }
    }

    await this.recordAuditLog({
      driverId: record.id,
      actorUserId: params.userId,
      actorRole: 'driver',
      action: 'driver_registered',
      newStatus: 'pending',
      requestId: params.requestId,
    });
    return record;
  }

  public async findDriverByUserId(userId: string) {
    for (const d of this.drivers.values()) {
      if (d.userId === userId) return d;
    }
    return null;
  }

  public async findDriverById(driverId: string) {
    return this.drivers.get(driverId) ?? null;
  }

  public async listDrivers(status?: DriverVerificationStatus) {
    const all = Array.from(this.drivers.values());
    return status ? all.filter((d) => d.verificationStatus === status) : all;
  }

  public async updateDisplayName(driverId: string, userId: string, name: string) {
    const d = this.drivers.get(driverId);
    if (!d || d.userId !== userId) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }
    d.name = name.trim();
    const user = this.authRepo.users.get(userId);
    if (user) user.name = name.trim();
    return d;
  }

  public async updateAvailability(driverId: string, availability: DriverAvailability) {
    const d = this.drivers.get(driverId);
    if (!d || d.verificationStatus !== 'approved' || d.isSuspended) {
      throw new AppError('Driver must be approved and active.', 403, 'DRIVER_NOT_APPROVED');
    }
    d.availability = availability;
    return d;
  }

  public async findDocumentsByDriverId(driverId: string) {
    return this.docs.get(driverId) ?? null;
  }

  public async upsertDocumentSlot(params: {
    driverId: string;
    userId: string;
    meta: StoredKycDocumentMeta;
    documentConsentGiven?: boolean;
    requestId?: string;
  }) {
    const now = new Date().toISOString();
    let rec = this.docs.get(params.driverId);
    if (!rec) {
      rec = {
        driverId: params.driverId,
        userId: params.userId,
        documentConsentGiven: false,
        submittedAt: now,
        updatedAt: now,
      };
      this.docs.set(params.driverId, rec);
    }
    rec[params.meta.slot] = params.meta;
    rec.updatedAt = now;
    if (params.documentConsentGiven) {
      rec.documentConsentGiven = true;
      rec.consentTimestamp = now;
    }

    await this.recordAuditLog({
      driverId: params.driverId,
      actorUserId: params.userId,
      actorRole: 'driver',
      action: 'document_uploaded',
      documentSlot: params.meta.slot,
      requestId: params.requestId,
    });
    return rec;
  }

  public async markKycResubmitted(params: {
    driverId: string;
    userId: string;
    documentConsentGiven: boolean;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d || d.verificationStatus !== 'rejected' || d.isSuspended) {
      throw new AppError('Cannot resubmit KYC.', 400, 'KYC_RESUBMIT_NOT_ALLOWED');
    }
    d.verificationStatus = 'pending';
    d.rejectionReason = undefined;
    d.availability = 'offline';
    const doc = this.docs.get(d.id);
    if (doc && params.documentConsentGiven) {
      doc.documentConsentGiven = true;
      doc.consentTimestamp = new Date().toISOString();
      doc.submittedAt = new Date().toISOString();
    }
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.userId,
      actorRole: 'driver',
      action: 'kyc_resubmitted',
      previousStatus: 'rejected',
      newStatus: 'pending',
      requestId: params.requestId,
    });
    return d;
  }

  public async approveDriver(params: {
    driverId: string;
    adminUserId: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    if (d.verificationStatus !== 'pending' || d.isSuspended) {
      throw new AppError('Invalid transition.', 400, 'INVALID_STATUS_TRANSITION');
    }
    const prev = d.verificationStatus;
    d.verificationStatus = 'approved';
    d.rejectionReason = undefined;
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'kyc_approved',
      previousStatus: prev,
      newStatus: 'approved',
      requestId: params.requestId,
    });
    return d;
  }

  public async rejectDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    if (d.verificationStatus !== 'pending' || d.isSuspended) {
      throw new AppError('Invalid transition.', 400, 'INVALID_STATUS_TRANSITION');
    }
    const prev = d.verificationStatus;
    d.verificationStatus = 'rejected';
    d.rejectionReason = params.reason.trim();
    d.availability = 'offline';
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'kyc_rejected',
      previousStatus: prev,
      newStatus: 'rejected',
      reason: params.reason.trim(),
      requestId: params.requestId,
    });
    return d;
  }

  public async suspendDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    const prev = d.verificationStatus;
    d.isSuspended = true;
    d.verificationStatus = 'suspended';
    d.availability = 'offline';
    d.rejectionReason = params.reason.trim();

    const user = this.authRepo.users.get(d.userId);
    if (user) user.isSuspended = true;
    await this.authRepo.revokeAllUserSessions(d.userId, 'driver_suspended');

    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'driver_suspended',
      previousStatus: prev,
      newStatus: 'suspended',
      reason: params.reason.trim(),
      requestId: params.requestId,
    });
    return d;
  }

  public async reactivateDriver(params: {
    driverId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    if (!d.isSuspended && d.verificationStatus !== 'suspended') {
      throw new AppError('Invalid transition.', 409, 'INVALID_STATUS_TRANSITION');
    }
    const lastDecision = this.audits.find(
      (a) =>
        a.driverId === d.id &&
        (a.action === 'kyc_approved' || a.action === 'kyc_rejected'),
    );
    const restored: DriverVerificationStatus =
      lastDecision?.action === 'kyc_approved'
        ? 'approved'
        : lastDecision?.action === 'kyc_rejected'
          ? 'rejected'
          : 'pending';
    d.isSuspended = false;
    d.verificationStatus = restored;
    d.rejectionReason = undefined;
    const user = this.authRepo.users.get(d.userId);
    if (user) user.isSuspended = false;
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'driver_reactivated',
      previousStatus: 'suspended',
      newStatus: restored,
      reason: params.reason?.trim(),
      requestId: params.requestId,
    });
    return d;
  }

  public async recordAuditLog(input: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    previousStatus?: DriverVerificationStatus;
    newStatus?: DriverVerificationStatus;
    documentSlot?: KycDocumentSlot;
    reason?: string;
    requestId?: string;
  }) {
    this.audits.unshift({
      id: `aud_${this.audits.length + 1}`,
      ...input,
      createdAt: new Date().toISOString(),
    });
  }

  public async getAuditLogsByDriverId(driverId: string) {
    return this.audits.filter((a) => a.driverId === driverId);
  }
}

class InMemoryPrivateStorage implements PrivateStorageProvider {
  public readonly isConfigured = true;
  public readonly providerName = 'in-memory-private';
  public readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  public readonly deletedKeys: string[] = [];
  public failNextUpload = false;

  public async putPrivateObject(
    input: PutPrivateObjectInput,
  ): Promise<PutPrivateObjectResult> {
    if (this.failNextUpload) {
      this.failNextUpload = false;
      throw new AppError(
        'Failed to upload document to private object storage.',
        502,
        'STORAGE_UPLOAD_FAILED',
      );
    }
    this.objects.set(input.key, {
      body: Buffer.from(input.body),
      contentType: input.contentType,
    });
    return {
      key: input.key,
      etag: 'etag-test',
      sizeBytes: input.body.length,
    };
  }

  public async deleteObject(key: string): Promise<void> {
    this.deletedKeys.push(key);
    this.objects.delete(key);
  }

  public async createSignedReadUrl(
    key: string,
    expiresInSeconds = 120,
  ): Promise<SignedUrlResult> {
    return {
      signedUrl: `https://r2-private.dharride.test/bucket/${encodeURIComponent(key)}?X-Amz-Expires=${expiresInSeconds}&X-Amz-Signature=sig`,
      expiresInSeconds,
    };
  }
}

class CapturingSms implements SmsGatewayAdapter {
  public readonly isConfigured = true;
  public readonly providerName = 'test-sms';
  public lastOtp = '';

  public async sendOtp(input: SmsOtpDispatchInput): Promise<SmsDispatchResult> {
    this.lastOtp = input.otp;
    return { accepted: true, providerMessageId: 'sms-1' };
  }
}

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const FAKE_EXE = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
const FAKE_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function buildMultipartBody(params: {
  fields?: Record<string, string>;
  file?: {
    fieldName?: string;
    filename: string;
    contentType: string;
    data: Buffer;
  };
}): { contentType: string; body: Buffer } {
  const boundary = `----DharRideTest${crypto.randomBytes(6).toString('hex')}`;
  const chunks: Buffer[] = [];

  for (const [k, v] of Object.entries(params.fields ?? {})) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8',
      ),
    );
  }

  if (params.file) {
    const f = params.file;
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.fieldName ?? 'file'}"; filename="${f.filename}"\r\nContent-Type: ${f.contentType}\r\n\r\n`,
        'utf8',
      ),
    );
    chunks.push(f.data);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

function createPhase3TestEnv(): EnvConfig {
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
    jwtAccessSecret: 'test_access_secret_minimum_32_characters_long_key_1',
    jwtRefreshSecret: 'test_refresh_secret_minimum_32_characters_long_key_2',
    otpHashSecret: 'test_otp_hmac_secret_minimum_32_characters_long_key_3',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 2592000,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: false,
    kycMaxFileSizeBytes: 2048,
    kycSignedUrlTtlSeconds: 120,
  };
}

const healthDeps: HealthDependencyProvider = {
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

async function startPhase3Server(options?: { storageProvider?: PrivateStorageProvider }) {
  const env = createPhase3TestEnv();
  const logger = createLogger('silent');
  const authRepo = new TestAuthRepo();
  const driverRepo = new InMemoryDriverRepo(authRepo);
  const redis = new InMemoryRedis();
  const sms = new CapturingSms();
  const storage = options?.storageProvider ?? new InMemoryPrivateStorage();

  const otpStore = new RedisOtpStore({
    getRedisClient: () => redis,
    logger,
  });

  const authModule = createAuthModule({
    env,
    logger,
    authRepo,
    otpStore,
    smsGateway: sms,
  });

  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo,
    authRepo,
    authMiddleware: authModule.authMiddleware,
    otpStore,
    storageProvider: storage,
  });

  const app = createApp({
    env,
    logger,
    healthDependencyProvider: healthDeps,
    authModule,
    driverModule,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const loginAppUser = async (phone: string, name: string) => {
    await fetch(`http://127.0.0.1:${port}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const vRes = await fetch(`http://127.0.0.1:${port}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, otp: sms.lastOtp }),
    });
    const vJson = (await vRes.json()) as {
      exists: boolean;
      verifiedPhoneToken?: string;
      accessToken?: string;
    };
    if (vJson.exists && vJson.accessToken) {
      return vJson.accessToken;
    }
    const rRes = await fetch(
      `http://127.0.0.1:${port}/api/v1/app/auth/customer/register`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verifiedPhoneToken: vJson.verifiedPhoneToken,
          name,
          language: 'en',
        }),
      },
    );
    const rJson = (await rRes.json()) as { accessToken: string };
    return rJson.accessToken;
  };

  const loginAdmin = async (deviceFingerprint: string) => {
    const step1 = await fetch(
      `http://127.0.0.1:${port}/api/admin/auth/login-step1`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'admin@dharride.test',
          password: 'Strong@Admin#2026',
          deviceFingerprint,
        }),
      },
    );
    const { challengeToken } = (await step1.json()) as { challengeToken: string };
    const step2 = await fetch(
      `http://127.0.0.1:${port}/api/admin/auth/verify-otp`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken,
          otp: sms.lastOtp,
          deviceFingerprint,
        }),
      },
    );
    const body = (await step2.json()) as { token: string };
    return body.token;
  };

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    authRepo,
    driverRepo,
    storage,
    loginAppUser,
    loginAdmin,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}

test('CloudflareR2StorageProvider fails safely when unconfigured and signs private SigV4 URLs when configured', async () => {
  const logger = createLogger('silent');
  const unconfigured = new CloudflareR2StorageProvider({ logger });
  assert.equal(unconfigured.isConfigured, false);
  await assert.rejects(
    () =>
      unconfigured.putPrivateObject({
        key: 'kyc/test.jpg',
        body: VALID_JPEG,
        contentType: 'image/jpeg',
      }),
    (err: { code?: string }) => err.code === 'STORAGE_UNCONFIGURED',
  );

  const configured = new CloudflareR2StorageProvider({
    accountId: 'acc12345',
    bucketName: 'dharride-kyc-private',
    accessKeyId: 'r2keyid123',
    secretAccessKey: 'r2secretkey123456',
    logger,
  });
  assert.equal(configured.isConfigured, true);
  const signed = await configured.createSignedReadUrl('kyc/drv1/aadhaar/a.jpg', 90);
  assert.ok(
    signed.signedUrl.startsWith(
      'https://acc12345.r2.cloudflarestorage.com/dharride-kyc-private/kyc/drv1/aadhaar/a.jpg?',
    ),
  );
  assert.ok(signed.signedUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
  assert.ok(signed.signedUrl.includes('X-Amz-Expires=90'));
  assert.equal(signed.expiresInSeconds, 90);
});

test('Driver registration prevents duplicates, restricts profile edits to display name, and blocks unapproved availability', async () => {
  const srv = await startPhase3Server();
  try {
    const userToken = await srv.loginAppUser('9422054321', 'Ramesh Shinde');

    // Client attempting to supply role/verificationStatus is blocked by strict Zod schema
    const massAssignAttempt = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/register`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Ramesh Shinde',
          autoNumber: 'MH-25-AZ-4589',
          verificationStatus: 'approved',
        }),
      },
    );
    assert.equal(massAssignAttempt.status, 400);

    // Valid Driver registration defaults to pending & offline
    const regRes = await fetch(`${srv.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Ramesh Shinde',
        autoNumber: 'MH25AZ4589',
        upiId: 'ramesh@ybl',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as {
      driver: {
        id: string;
        phone: string;
        autoNumber: string;
        verificationStatus: string;
        availability: string;
      };
      accessToken: string;
    };
    assert.equal(regJson.driver.phone, '9422054321');
    assert.equal(regJson.driver.autoNumber, 'MH-25-AZ-4589');
    assert.equal(regJson.driver.verificationStatus, 'pending');
    assert.equal(regJson.driver.availability, 'offline');
    const driverToken = regJson.accessToken;

    // Duplicate registration for same user fails 409
    const dupRes = await fetch(`${srv.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Ramesh Shinde',
        autoNumber: 'MH-25-AZ-9999',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Driver cannot edit phone, autoNumber, or verificationStatus
    const editVehicleAttempt = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/me`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'Ramesh S.',
          autoNumber: 'MH-12-XX-0001',
        }),
      },
    );
    assert.equal(editVehicleAttempt.status, 400);

    // Display-name-only edit succeeds
    const editNameOk = await fetch(`${srv.baseUrl}/api/v1/app/drivers/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Ramesh Tukaram Shinde' }),
    });
    assert.equal(editNameOk.status, 200);
    const updatedDriver = (await editNameOk.json()) as {
      name: string;
      documents?: unknown;
    };
    assert.equal(updatedDriver.name, 'Ramesh Tukaram Shinde');
    assert.equal(updatedDriver.documents, undefined);

    // Unapproved pending driver cannot go online
    const onlineAttempt = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/me/availability`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ availability: 'online' }),
      },
    );
    assert.equal(onlineAttempt.status, 403);
    assert.equal(
      ((await onlineAttempt.json()) as { code: string }).code,
      'DRIVER_NOT_APPROVED',
    );
  } finally {
    await srv.close();
  }
});

test('KYC upload rejects executables/SVG/mismatches, preserves prior docs on failure, and hides private keys from Drivers', async () => {
  const srv = await startPhase3Server();
  try {
    const custToken = await srv.loginAppUser('9811122233', 'Suresh Patil');
    const regRes = await fetch(`${srv.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Suresh Patil', autoNumber: 'MH-25-BB-1234' }),
    });
    const { accessToken: driverToken, driver } = (await regRes.json()) as {
      accessToken: string;
      driver: { id: string };
    };

    // 1. Disguised Windows EXE rejected via magic-byte check
    const exeMultipart = buildMultipartBody({
      fields: { documentType: 'aadhaarFront', isMasked: 'true' },
      file: {
        filename: 'evil.jpg',
        contentType: 'image/jpeg',
        data: FAKE_EXE,
      },
    });
    const exeRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': exeMultipart.contentType,
        },
        body: new Uint8Array(exeMultipart.body),
      },
    );
    assert.equal(exeRes.status, 400);
    assert.equal(
      ((await exeRes.json()) as { code: string }).code,
      'UNSUPPORTED_FILE_TYPE',
    );

    // 2. SVG XSS payload rejected
    const svgMultipart = buildMultipartBody({
      fields: { documentType: 'driverProfilePhoto' },
      file: {
        filename: 'avatar.svg',
        contentType: 'image/svg+xml',
        data: FAKE_SVG,
      },
    });
    const svgRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': svgMultipart.contentType,
        },
        body: new Uint8Array(svgMultipart.body),
      },
    );
    assert.equal(svgRes.status, 400);

    // 3. MIME/extension spoofing (PNG binary labelled .jpg) rejected
    const mismatchMultipart = buildMultipartBody({
      fields: { documentType: 'rcBook' },
      file: {
        filename: 'rc.jpg',
        contentType: 'image/jpeg',
        data: VALID_PNG,
      },
    });
    const mismatchRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': mismatchMultipart.contentType,
        },
        body: new Uint8Array(mismatchMultipart.body),
      },
    );
    assert.equal(mismatchRes.status, 400);
    assert.equal(
      ((await mismatchRes.json()) as { code: string }).code,
      'MIME_CONTENT_MISMATCH',
    );

    // 4. Valid upload succeeds with private UUID key and sanitized response
    const validUpload = buildMultipartBody({
      fields: {
        documentType: 'aadhaarFront',
        isMasked: 'true',
        documentConsentGiven: 'true',
      },
      file: {
        filename: 'secret_personal_name_aadhaar.jpg',
        contentType: 'image/jpeg',
        data: VALID_JPEG,
      },
    });
    const okRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': validUpload.contentType,
        },
        body: new Uint8Array(validUpload.body),
      },
    );
    assert.equal(okRes.status, 200);
    const okBodyRaw = await okRes.text();
    assert.equal(okBodyRaw.includes('secureStorageKey'), false);
    assert.equal(okBodyRaw.includes('signedPreviewUrl'), false);
    assert.equal(okBodyRaw.includes('secret_personal_name_aadhaar.jpg'), false);
    const okJson = JSON.parse(okBodyRaw) as {
      type: string;
      verificationStatus: string;
    };
    assert.equal(okJson.type, 'aadhaarFront');
    assert.equal(okJson.verificationStatus, 'awaitingVerification');

    const firstDocs = await srv.driverRepo.findDocumentsByDriverId(driver.id);
    const firstKey = firstDocs!.aadhaarFront!.storageKey;
    assert.ok(srv.storage instanceof InMemoryPrivateStorage);
    assert.equal(srv.storage.objects.has(firstKey), true);

    // 5. Failed replacement upload preserves previous stored file safely
    srv.storage.failNextUpload = true;
    const failedReplace = buildMultipartBody({
      fields: { documentType: 'aadhaarFront', isMasked: 'true' },
      file: {
        filename: 'replacement.png',
        contentType: 'image/png',
        data: VALID_PNG,
      },
    });
    const failedReplaceRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': failedReplace.contentType,
        },
        body: new Uint8Array(failedReplace.body),
      },
    );
    assert.equal(failedReplaceRes.status, 502);
    assert.equal(srv.storage.objects.has(firstKey), true);
    assert.equal(srv.storage.deletedKeys.includes(firstKey), false);

    // 6. Successful replacement cleans up old object AFTER new object is stored
    const okReplace = buildMultipartBody({
      fields: { documentType: 'aadhaarFront', isMasked: 'true' },
      file: {
        filename: 'replacement.png',
        contentType: 'image/png',
        data: VALID_PNG,
      },
    });
    const okReplaceRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': okReplace.contentType,
        },
        body: new Uint8Array(okReplace.body),
      },
    );
    assert.equal(okReplaceRes.status, 200);
    assert.equal(srv.storage.deletedKeys.includes(firstKey), true);

    // 7. Driver KYC status endpoint returns status + completed slots without keys/URLs/filenames
    const statusRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/status`,
      { headers: { Authorization: `Bearer ${driverToken}` } },
    );
    assert.equal(statusRes.status, 200);
    const statusRaw = await statusRes.text();
    assert.equal(statusRaw.includes('kyc/'), false);
    assert.equal(statusRaw.includes('signed'), false);
  } finally {
    await srv.close();
  }
});

test('Admin KYC review enforces 2FA/step-up, approve/reject/resubmit/suspend transitions, audit logs, and blocks Driver access to Admin routes', async () => {
  const srv = await startPhase3Server();
  srv.authRepo.seedUser({
    id: 'adm_kyc_1',
    name: 'KYC Admin',
    phone: '9999900000',
    email: 'admin@dharride.test',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: await hashPassword('Strong@Admin#2026'),
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  try {
    // Onboard driver and upload all 5 core required KYC slots
    const custToken = await srv.loginAppUser('9876500001', 'Mahesh Jadhav');
    const regRes = await fetch(`${srv.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Mahesh Jadhav', autoNumber: 'MH-25-XY-1122' }),
    });
    const { accessToken: driverToken, driver } = (await regRes.json()) as {
      accessToken: string;
      driver: { id: string };
    };

    // Driver cannot access Admin KYC endpoints
    const driverAdminList = await fetch(`${srv.baseUrl}/api/v1/admin/drivers`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    assert.equal(driverAdminList.status, 403);

    const adminToken = await srv.loginAdmin('admin-kyc-device');

    // Approving before documents are complete is blocked
    const incompleteApprove = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
        },
      },
    );
    assert.equal(incompleteApprove.status, 400);
    assert.equal(
      ((await incompleteApprove.json()) as { code: string }).code,
      'KYC_DOCUMENTS_INCOMPLETE',
    );

    // Upload all 5 core required slots
    for (const slot of ALL_KYC_SLOTS) {
      if (slot === 'drivingLicenceBack') continue;
      const docTypeField =
        slot === 'driverPhoto' ? 'driverProfilePhoto' : slot;
      const mp = buildMultipartBody({
        fields: {
          documentType: docTypeField,
          isMasked: slot.startsWith('aadhaar') ? 'true' : 'false',
          documentConsentGiven: 'true',
        },
        file: {
          filename: `${slot}.jpg`,
          contentType: 'image/jpeg',
          data: VALID_JPEG,
        },
      });
      const up = await fetch(
        `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${driverToken}`,
            'Content-Type': mp.contentType,
          },
          body: new Uint8Array(mp.body),
        },
      );
      assert.equal(up.status, 200);
    }

    // List pending drivers
    const pendingList = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers?status=pending`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(pendingList.status, 200);
    const pendingJson = (await pendingList.json()) as {
      drivers: Array<{ id: string }>;
    };
    assert.equal(pendingJson.drivers.some((d) => d.id === driver.id), true);

    // Admin sensitive action without matching X-Device-Fingerprint step-up fails 403
    const approveWrongDevice = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'unknown-device',
        },
      },
    );
    assert.equal(approveWrongDevice.status, 403);
    assert.equal(
      ((await approveWrongDevice.json()) as { code: string }).code,
      'STEP_UP_2FA_REQUIRED',
    );

    // Admin fetches private signed preview URL for document
    const signRes = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/kyc/documents/driverProfilePhoto`,
      {
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
        },
      },
    );
    assert.equal(signRes.status, 200);
    const signJson = (await signRes.json()) as {
      signedUrl: string;
      expiresInSeconds: number;
    };
    assert.ok(signJson.signedUrl.includes('X-Amz-Signature'));
    assert.equal(signJson.expiresInSeconds, 120);

    // Admin rejection requires non-empty valid reason
    const rejectNoReason = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/reject`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'bad' }),
      },
    );
    assert.equal(rejectNoReason.status, 400);

    const rejectOk = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/reject`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: 'Driving licence photograph is blurry; please re-upload.',
        }),
      },
    );
    assert.equal(rejectOk.status, 200);
    const rejectedDriver = (await rejectOk.json()) as {
      driver: { verificationStatus: string; rejectionReason: string };
    };
    assert.equal(rejectedDriver.driver.verificationStatus, 'rejected');

    // Rejected driver uploads clearer photo and resubmits
    const reupMp = buildMultipartBody({
      fields: { documentType: 'drivingLicence', documentConsentGiven: 'true' },
      file: {
        filename: 'dl_clear.png',
        contentType: 'image/png',
        data: VALID_PNG,
      },
    });
    const reupRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': reupMp.contentType,
        },
        body: new Uint8Array(reupMp.body),
      },
    );
    assert.equal(reupRes.status, 200);

    const resubmitRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/resubmit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ documentConsentGiven: true }),
      },
    );
    assert.equal(resubmitRes.status, 200);
    assert.equal(
      ((await resubmitRes.json()) as { verificationStatus: string }).verificationStatus,
      'pending',
    );

    // Admin approves application
    const approveOk = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/approve`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
        },
      },
    );
    assert.equal(approveOk.status, 200);
    assert.equal(
      ((await approveOk.json()) as { driver: { verificationStatus: string } }).driver
        .verificationStatus,
      'approved',
    );

    // Approved driver can now go online
    const onlineOk = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/me/availability`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ availability: 'online' }),
      },
    );
    assert.equal(onlineOk.status, 200);
    assert.equal(
      ((await onlineOk.json()) as { availability: string }).availability,
      'online',
    );

    // Approved driver cannot overwrite submitted KYC documents
    const lockedMp = buildMultipartBody({
      fields: { documentType: 'rcBook' },
      file: {
        filename: 'tamper.jpg',
        contentType: 'image/jpeg',
        data: VALID_JPEG,
      },
    });
    const lockedRes = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/kyc/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driverToken}`,
          'Content-Type': lockedMp.contentType,
        },
        body: new Uint8Array(lockedMp.body),
      },
    );
    assert.equal(lockedRes.status, 403);
    assert.equal(
      ((await lockedRes.json()) as { code: string }).code,
      'KYC_MODIFICATION_FORBIDDEN',
    );

    // Admin suspends Driver -> goes offline, sessions revoked, audit trail preserved
    const suspendOk = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}/suspend`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'X-Device-Fingerprint': 'admin-kyc-device',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: 'Repeated customer safety complaint verification pending.',
        }),
      },
    );
    assert.equal(suspendOk.status, 200);
    const suspendJson = (await suspendOk.json()) as {
      driver: {
        isSuspended: boolean;
        verificationStatus: string;
        availability: string;
      };
    };
    assert.equal(suspendJson.driver.isSuspended, true);
    assert.equal(suspendJson.driver.verificationStatus, 'suspended');
    assert.equal(suspendJson.driver.availability, 'offline');

    // Existing Driver token is immediately blocked
    const driverAfterSuspend = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/me`,
      { headers: { Authorization: `Bearer ${driverToken}` } },
    );
    assert.equal(driverAfterSuspend.status, 401);

    // Audit history contains all actions cleanly
    const detailsRes = await fetch(
      `${srv.baseUrl}/api/v1/admin/drivers/${driver.id}`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(detailsRes.status, 200);
    const detailsJson = (await detailsRes.json()) as {
      auditHistory: Array<{ action: string }>;
    };
    const actions = detailsJson.auditHistory.map((a) => a.action);
    assert.ok(actions.includes('driver_registered'));
    assert.ok(actions.includes('document_uploaded'));
    assert.ok(actions.includes('admin_viewed_document'));
    assert.ok(actions.includes('kyc_rejected'));
    assert.ok(actions.includes('kyc_resubmitted'));
    assert.ok(actions.includes('kyc_approved'));
    assert.ok(actions.includes('driver_suspended'));
  } finally {
    await srv.close();
  }
});

