import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app';
import { type EnvConfig } from '../src/config/env';
import { createLogger } from '../src/logs/logger';
import { createAdminPanelModule } from '../src/modules/admin';
import { type AdminRepository } from '../src/modules/admin/admin.repository';
import {
  type AdminAppUpdateConfigDto,
  type AdminAuditLogEntry,
  type AdminComplaintDto,
  type AdminNotificationDto,
  type AdminPanelRideDto,
  type AdminPushNotificationDto,
  type BackupAuditLogDto,
  type BackupRecordDto,
  type ComplaintStatus,
  type DashboardStatsDto,
} from '../src/modules/admin/admin.types';
import { createAuthModule } from '../src/modules/auth';
import {
  type AuthRepository,
  type CreateSessionInput,
  toPublicUserDto,
} from '../src/modules/auth/auth.repository';
import {
  type AppLanguage,
  type AuthSessionRecord,
  type InternalAuthUser,
  type PublicUserDto,
} from '../src/modules/auth/auth.types';
import { hashPassword, sha256Hex } from '../src/modules/auth/cryptoService';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import {
  BackupService,
  type BackupDataSourceAdapter,
  type BackupRepository,
  type CreateBackupJobInput,
} from '../src/modules/backup';
import {
  type BackupAuditAction,
  type BackupEnvironment,
  type BackupExportResult,
  type BackupJobRecord,
  type BackupRestoreJobRecord,
  type BackupSource,
  type BackupVerificationStatus,
  type RestoreExecutionResult,
} from '../src/modules/backup/backup.types';
import { createDriverModule } from '../src/modules/drivers';
import { type DriverRepository } from '../src/modules/drivers/driver.repository';
import {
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
import { RideRedisStore } from '../src/modules/rides/rideRedisStore';
import {
  type ReviewModerationStatus,
  type RideCancellationRecord,
  type RideDispatchBatchRecord,
  type RideLifecycleEventRecord,
} from '../src/modules/rides/ride.types';
import { type RedisDispatchCommandClient } from '../src/redis/redisClient';
import { type PrivateStorageProvider } from '../src/storage/privateStorage';
import { AppError } from '../src/utils/appError';

class InMemoryRedis implements RedisDispatchCommandClient {
  private readonly kv = new Map<string, { value: string; expiresAtMs?: number }>();
  private readonly sets = new Map<string, Set<string>>();

  public async ping() {
    return 'PONG';
  }
  public async get<TData = string>(key: string): Promise<TData | null> {
    const e = this.kv.get(key);
    if (!e) return null;
    if (e.expiresAtMs && Date.now() >= e.expiresAtMs) {
      this.kv.delete(key);
      return null;
    }
    return e.value as unknown as TData;
  }
  public async mget<TData = string>(...keys: string[]) {
    return Promise.all(keys.map((k) => this.get<TData>(k)));
  }
  public async set(key: string, value: string, options?: { ex?: number }) {
    this.kv.set(key, {
      value,
      expiresAtMs: options?.ex ? Date.now() + options.ex * 1000 : undefined,
    });
    return 'OK';
  }
  public async del(...keys: string[]) {
    let c = 0;
    for (const k of keys) if (this.kv.delete(k)) c++;
    return c;
  }
  public async incr(key: string) {
    const cur = Number((await this.get<string>(key)) ?? '0') + 1;
    await this.set(key, String(cur));
    return cur;
  }
  public async expire(key: string, ttlSeconds: number) {
    const e = this.kv.get(key);
    if (!e) return 0;
    e.expiresAtMs = Date.now() + ttlSeconds * 1000;
    return 1;
  }
  public async ttl(key: string) {
    const e = this.kv.get(key);
    if (!e?.expiresAtMs) return -1;
    return Math.max(0, Math.ceil((e.expiresAtMs - Date.now()) / 1000));
  }
  public async sadd(key: string, ...members: string[]) {
    let s = this.sets.get(key);
    if (!s) {
      s = new Set();
      this.sets.set(key, s);
    }
    let added = 0;
    for (const m of members) {
      if (!s.has(m)) {
        s.add(m);
        added++;
      }
    }
    return added;
  }
  public async srem(key: string, ...members: string[]) {
    const s = this.sets.get(key);
    if (!s) return 0;
    let rem = 0;
    for (const m of members) if (s.delete(m)) rem++;
    return rem;
  }
  public async smembers(key: string) {
    return Array.from(this.sets.get(key) ?? []);
  }
}

class InMemoryAuthRepo implements AuthRepository {
  public readonly users = new Map<string, InternalAuthUser>();
  public readonly sessions = new Map<string, AuthSessionRecord>();

  public generateSessionId(): string {
    return crypto.randomUUID();
  }
  public async findUserById(userId: string) {
    return this.users.get(userId) ?? null;
  }
  public async findUserByPhone(phone: string) {
    for (const u of this.users.values()) if (u.phone === phone) return u;
    return null;
  }
  public async findAdminByIdentifier(identifier: string) {
    const clean = identifier.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.role === 'admin' && (u.email === clean || u.phone === identifier.trim())) {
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
    const u: InternalAuthUser = {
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
    this.users.set(u.id, u);
    return u;
  }
  public async registerKnownDevice(userId: string, hash: string) {
    const u = this.users.get(userId);
    if (u && !u.knownDeviceHashes.includes(hash)) u.knownDeviceHashes.push(hash);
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
    for (const s of this.sessions.values()) if (s.familyId === familyId) return s;
    return null;
  }
  public async rotateSessionTokenIfMatch(params: {
    sessionId: string;
    expectedTokenIdHash: string;
    nextTokenIdHash: string;
    nextExpiresAt: Date;
  }) {
    const s = this.sessions.get(params.sessionId);
    if (!s || s.status !== 'active' || s.currentTokenIdHash !== params.expectedTokenIdHash) {
      return false;
    }
    s.currentTokenIdHash = params.nextTokenIdHash;
    s.expiresAt = params.nextExpiresAt;
    return true;
  }
  public async markSessionCompromised() {}
  public async revokeSessionById(sessionId: string, reason: string) {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.status = 'revoked';
      s.revokedReason = reason;
    }
  }
  public async revokeAllUserSessions(userId: string, reason: string) {
    for (const s of this.sessions.values()) {
      if (s.userId === userId) {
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
    if (s) {
      s.stepUpAt = stepUpAt;
      s.currentTokenIdHash = nextTokenIdHash;
      if (deviceHash) s.deviceHash = deviceHash;
    }
  }
}

class InMemoryDriverRepo implements DriverRepository {
  public readonly drivers = new Map<string, DriverProfileRecord>();
  public readonly documents = new Map<string, DriverKycDocumentsRecord>();
  public readonly auditLogs: KycAuditLogRecord[] = [];
  public async findById(driverId: string) {
    return this.drivers.get(driverId) ?? null;
  }
  public async findByUserId(userId: string) {
    return (
      Array.from(this.drivers.values()).find((d) => d.userId === userId) ?? null
    );
  }
  public async findByMobile(mobile: string) {
    return (
      Array.from(this.drivers.values()).find((d) => d.mobile === mobile) ?? null
    );
  }
  public async createDriverProfile() {
    throw new Error('not needed');
  }
  public async updateDisplayName() {
    return null;
  }
  public async updateAvailability() {
    return null;
  }
  public async upsertDocumentMeta() {
    throw new Error('not needed');
  }
  public async getDocumentsByDriverId(driverId: string) {
    return this.documents.get(driverId) ?? null;
  }
  public async listDrivers() {
    return Array.from(this.drivers.values());
  }
  public async updateVerificationStatus() {
    return null;
  }
  public async recordAuditLog(input: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin' | 'system';
    action: KycAuditAction;
    slot?: KycDocumentSlot;
    details?: string;
    ipAddress?: string;
  }) {
    this.auditLogs.push({
      id: `kyc-audit-${this.auditLogs.length + 1}`,
      ...input,
      createdAt: new Date().toISOString(),
    });
  }
  public async listAuditLogs(driverId: string) {
    return this.auditLogs.filter((l) => l.driverId === driverId);
  }
  public async incrementLifetimeStats() {
    return;
  }
}

class StubAdminRepo implements AdminRepository {
  public async getDashboardStats(): Promise<DashboardStatsDto> {
    return {
      totalCustomers: 0,
      totalDrivers: 0,
      approvedDrivers: 0,
      pendingDrivers: 0,
      suspendedDrivers: 0,
      totalRides: 0,
      activeRides: 0,
      completedRides: 0,
      cancelledRides: 0,
      totalOpenComplaints: 0,
      unreadAlerts: 0,
      ratedRidesCount: 0,
      averageDriverRating: 0,
    };
  }
  public async listCustomers() {
    return [] as PublicUserDto[];
  }
  public async findCustomerById() {
    return null;
  }
  public async updateCustomerAccountStatus() {
    return null;
  }
  public async listRides() {
    return [] as AdminPanelRideDto[];
  }
  public async findRideById() {
    return null;
  }
  public async listRideEvents() {
    return [] as RideLifecycleEventRecord[];
  }
  public async listRideDispatchBatches() {
    return [] as RideDispatchBatchRecord[];
  }
  public async getRideCancellationRecord(): Promise<RideCancellationRecord | null> {
    return null;
  }
  public async moderateRideReview() {
    return null;
  }
  public async listComplaints() {
    return [] as AdminComplaintDto[];
  }
  public async findComplaintById() {
    return null;
  }
  public async updateComplaint() {
    return null;
  }
  public async listNotifications() {
    return [] as AdminNotificationDto[];
  }
  public async markNotificationRead() {
    return null;
  }
  public async markAllNotificationsRead() {
    return 0;
  }
  public async getAppUpdateConfig(): Promise<AdminAppUpdateConfigDto> {
    return {
      latestVersion: '1.0.0',
      minSupportedVersion: '1.0.0',
      forceUpdate: false,
      updateTitle: 'Update',
      updateMessage: 'Update',
      playStoreUrl: 'https://play.google.com',
      updatedAt: new Date().toISOString(),
    };
  }
  public async saveAppUpdateConfig(
    input: Omit<AdminAppUpdateConfigDto, 'updatedAt' | 'updatedByAdminId'>,
    adminId: string,
  ): Promise<AdminAppUpdateConfigDto> {
    return {
      ...input,
      updatedAt: new Date().toISOString(),
      updatedByAdminId: adminId,
    };
  }
  public async listPushNotifications() {
    return [] as AdminPushNotificationDto[];
  }
  public async createPushNotification() {
    throw new Error('not needed');
  }
  public async deletePushNotification() {
    return false;
  }
  public async getBackupScheduleConfig() {
    return {
      autoBackupEnabled: false,
      frequency: 'daily' as const,
      retentionDays: 30,
      encryptionEnabled: true,
    };
  }
  public async listBackups() {
    return [] as BackupRecordDto[];
  }
  public async createManualBackupRecord() {
    throw new Error('not needed');
  }
  public async findBackupById() {
    return null;
  }
  public async listBackupAuditLogs() {
    return [] as BackupAuditLogDto[];
  }
  public async recordBackupAuditLog() {
    return;
  }
  public async listAdminAuditLogs() {
    return [] as AdminAuditLogEntry[];
  }
  public async recordAdminAuditLog() {
    return;
  }
}

class InMemoryR2Storage implements PrivateStorageProvider {
  public readonly providerName = 'cloudflare-r2';
  public isConfigured = true;
  public readonly objects = new Map<
    string,
    { buffer: Buffer; contentType: string }
  >();
  public putFailuresRemaining = 0;

  public async putPrivateObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ key: string; sizeBytes: number; etag?: string }> {
    if (this.putFailuresRemaining > 0) {
      this.putFailuresRemaining--;
      throw new AppError('Simulated R2 upload transient failure', 502, 'R2_PUT_FAILED');
    }
    this.objects.set(params.key, {
      buffer: Buffer.from(params.body),
      contentType: params.contentType,
    });
    return {
      key: params.key,
      sizeBytes: params.body.length,
      etag: `"${sha256Hex(params.body.toString('hex')).slice(0, 16)}"`,
    };
  }

  public async headObject(
    key: string,
  ): Promise<{ sizeBytes: number; etag?: string } | null> {
    const obj = this.objects.get(key);
    if (!obj) return null;
    return {
      sizeBytes: obj.buffer.length,
      etag: '"mock-etag"',
    };
  }

  public async getObject(key: string): Promise<Buffer> {
    const obj = this.objects.get(key);
    if (!obj) {
      throw new AppError('Object not found in R2.', 404, 'BACKUP_OBJECT_MISSING');
    }
    return Buffer.from(obj.buffer);
  }

  public async createSignedReadUrl(
    key: string,
    expiresInSeconds = 60,
  ): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    return {
      signedUrl: `https://r2.example.invalid/signed/${encodeURIComponent(key)}?ttl=${expiresInSeconds}`,
      expiresInSeconds,
    };
  }

  public async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

class InMemoryBackupRepository implements BackupRepository {
  public readonly backups = new Map<string, BackupJobRecord>();
  public readonly restores = new Map<string, BackupRestoreJobRecord>();
  public readonly auditLogs: BackupAuditLogDto[] = [];
  private seq = 1;
  private restoreSeq = 1;
  private nowProvider: () => number;

  constructor(nowProvider: () => number = () => Date.now()) {
    this.nowProvider = nowProvider;
  }

  public async createBackupJob(
    input: CreateBackupJobInput,
  ): Promise<{ job: BackupJobRecord; created: boolean }> {
    if (input.idempotencyKey) {
      const existing = Array.from(this.backups.values()).find(
        (b) => b.idempotencyKey === input.idempotencyKey,
      );
      if (existing) return { job: { ...existing }, created: false };
    }
    if (input.dedupKey) {
      const existing = Array.from(this.backups.values()).find(
        (b) => b.dedupKey === input.dedupKey,
      );
      if (existing) return { job: { ...existing }, created: false };
    }
    if (input.triggerType !== 'pre_restore_safety') {
      const activeSameSource = Array.from(this.backups.values()).find(
        (b) =>
          b.source === input.source &&
          b.environment === input.environment &&
          b.status === 'in_progress',
      );
      if (activeSameSource) {
        throw new AppError(
          `A backup for ${input.source} is already in progress.`,
          409,
          'BACKUP_ALREADY_IN_PROGRESS',
        );
      }
    }

    const nowIso = new Date(this.nowProvider()).toISOString();
    const job: BackupJobRecord = {
      id: `bkp-${this.seq++}`,
      type: input.type,
      source: input.source,
      triggerType: input.triggerType,
      environment: input.environment,
      sizeBytes: 0,
      plaintextSizeBytes: 0,
      status: 'in_progress',
      storageProvider: input.storageProvider,
      encrypted: true,
      verificationStatus: 'unverified',
      collectionsCount: 0,
      attempts: 0,
      maxAttempts: input.maxAttempts,
      isRestoring: false,
      isLatestKnownGood: false,
      dedupKey: input.dedupKey,
      idempotencyKey: input.idempotencyKey,
      createdByAdminId: input.createdByAdminId,
      createdAt: nowIso,
    };
    this.backups.set(job.id, job);
    return { job: { ...job }, created: true };
  }

  public async findBackupById(backupId: string) {
    const b = this.backups.get(backupId);
    return b ? { ...b } : null;
  }

  public async listBackups(limit = 100) {
    return Array.from(this.backups.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((b) => ({ ...b }));
  }

  public async findLatestBackupBySource(source: BackupSource) {
    const list = Array.from(this.backups.values())
      .filter((b) => b.source === source)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list[0] ? { ...list[0] } : null;
  }

  public async claimPendingBackupJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<BackupJobRecord[]> {
    const claimed: BackupJobRecord[] = [];
    for (const b of this.backups.values()) {
      if (claimed.length >= params.limit) break;
      if (b.status !== 'in_progress' || b.attempts >= params.maxAttempts) continue;
      if (b.nextRetryAt && new Date(b.nextRetryAt).getTime() > params.now.getTime()) {
        continue;
      }
      if (b.lockedUntil && new Date(b.lockedUntil).getTime() > params.now.getTime()) {
        continue;
      }
      b.lockedUntil = params.lockUntil.toISOString();
      b.lockedBy = params.workerId;
      b.startedAt = b.startedAt ?? params.now.toISOString();
      claimed.push({ ...b });
    }
    return claimed;
  }

  public async markBackupCompleted(params: {
    backupId: string;
    storageKey: string;
    sizeBytes: number;
    plaintextSizeBytes: number;
    plaintextSha256: string;
    ciphertextSha256: string;
    collectionsCount: number;
    completedAt: Date;
    expiresAt: Date;
  }) {
    const target = this.backups.get(params.backupId);
    if (!target) return null;
    for (const b of this.backups.values()) {
      if (
        b.source === target.source &&
        b.environment === target.environment &&
        b.id !== target.id
      ) {
        b.isLatestKnownGood = false;
      }
    }
    target.status = 'completed';
    target.storageKey = params.storageKey;
    target.sizeBytes = params.sizeBytes;
    target.plaintextSizeBytes = params.plaintextSizeBytes;
    target.plaintextSha256 = params.plaintextSha256;
    target.ciphertextSha256 = params.ciphertextSha256;
    target.collectionsCount = params.collectionsCount;
    target.verificationStatus = 'verified';
    target.verifiedAt = params.completedAt.toISOString();
    target.completedAt = params.completedAt.toISOString();
    target.expiresAt = params.expiresAt.toISOString();
    target.lockedUntil = undefined;
    target.lockedBy = undefined;
    target.errorMessage = undefined;
    target.isLatestKnownGood = true;
    return { ...target };
  }

  public async markBackupRetryOrFailed(params: {
    backupId: string;
    attempts: number;
    status: 'in_progress' | 'failed';
    errorMessage: string;
    nextRetryAt?: Date;
  }) {
    const b = this.backups.get(params.backupId);
    if (!b) return null;
    b.attempts = params.attempts;
    b.status = params.status;
    b.errorMessage = params.errorMessage;
    b.nextRetryAt = params.nextRetryAt?.toISOString();
    b.lockedUntil = undefined;
    b.lockedBy = undefined;
    return { ...b };
  }

  public async updateBackupVerification(params: {
    backupId: string;
    verificationStatus: BackupVerificationStatus;
    verifiedAt: Date;
    errorMessage?: string;
  }) {
    const b = this.backups.get(params.backupId);
    if (!b) return null;
    b.verificationStatus = params.verificationStatus;
    b.verifiedAt = params.verifiedAt.toISOString();
    if (params.errorMessage !== undefined) b.errorMessage = params.errorMessage;
    return { ...b };
  }

  public async findExpiredBackupsForCleanup(params: {
    now: Date;
    environment: BackupEnvironment;
    minKeepPerSource: number;
  }) {
    const result: BackupJobRecord[] = [];
    const sources: BackupSource[] = ['profile_db', 'ride_db', 'kyc_documents'];
    for (const source of sources) {
      const completed = Array.from(this.backups.values())
        .filter(
          (b) =>
            b.source === source &&
            b.environment === params.environment &&
            b.status === 'completed',
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const keepIds = new Set(
        completed.slice(0, params.minKeepPerSource).map((b) => b.id),
      );
      for (const b of completed) {
        if (keepIds.has(b.id) || b.isLatestKnownGood || b.isRestoring) continue;
        if (b.expiresAt && new Date(b.expiresAt).getTime() <= params.now.getTime()) {
          result.push({ ...b });
        }
      }
    }
    return result;
  }

  public async deleteBackupRecord(backupId: string) {
    return this.backups.delete(backupId);
  }

  public async acquireRestoreLock(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
    dryRun: boolean;
    adminId: string;
    adminName: string;
  }): Promise<BackupRestoreJobRecord> {
    const active = await this.findActiveRestoreJob();
    if (active) {
      throw new AppError(
        `Restore job ${active.id} is already in progress.`,
        409,
        'RESTORE_IN_PROGRESS',
      );
    }
    const target = this.backups.get(params.backupId);
    if (!target) {
      throw new AppError('Backup record not found.', 404, 'BACKUP_NOT_FOUND');
    }
    target.isRestoring = true;
    const job: BackupRestoreJobRecord = {
      id: `rst-${this.restoreSeq++}`,
      backupId: params.backupId,
      source: params.source,
      environment: params.environment,
      dryRun: params.dryRun,
      status: 'in_progress',
      restoredCollections: [],
      failedCollections: [],
      initiatedByAdminId: params.adminId,
      initiatedByAdminName: params.adminName,
      startedAt: new Date(this.nowProvider()).toISOString(),
    };
    this.restores.set(job.id, job);
    return { ...job };
  }

  public async completeRestoreJob(params: {
    restoreJobId: string;
    backupId: string;
    status: 'completed' | 'partially_failed' | 'failed';
    safetyBackupId?: string;
    restoredCollections: string[];
    failedCollections: Array<{ name: string; error: string }>;
    errorMessage?: string;
  }) {
    const b = this.backups.get(params.backupId);
    if (b) b.isRestoring = false;
    const r = this.restores.get(params.restoreJobId);
    if (!r) return null;
    r.status = params.status;
    r.safetyBackupId = params.safetyBackupId;
    r.restoredCollections = params.restoredCollections;
    r.failedCollections = params.failedCollections;
    r.errorMessage = params.errorMessage;
    r.completedAt = new Date(this.nowProvider()).toISOString();
    return { ...r };
  }

  public async findActiveRestoreJob() {
    const active = Array.from(this.restores.values()).find(
      (r) => r.status === 'in_progress',
    );
    return active ? { ...active } : null;
  }

  public async recordAuditLog(input: {
    action: BackupAuditAction;
    backupId: string;
    adminId: string;
    adminName: string;
    details: string;
  }) {
    this.auditLogs.unshift({
      id: `baud-${this.auditLogs.length + 1}`,
      ...input,
      createdAt: new Date(this.nowProvider()).toISOString(),
    });
  }

  public async listAuditLogs(limit = 100) {
    return this.auditLogs.slice(0, limit);
  }
}

class InMemoryBackupDataAdapter implements BackupDataSourceAdapter {
  public readonly sourceSnapshots: Record<
    BackupSource,
    Record<string, unknown[]>
  > = {
    profile_db: {
      users: [{ _id: 'u1', name: 'Asha' }],
      drivers: [{ _id: 'd1', kycStatus: 'approved' }],
    },
    ride_db: {
      rides: [{ _id: 'r1', fare: 40 }],
    },
    kyc_documents: {
      driver_kyc_documents: [{ _id: 'k1', driverId: 'd1' }],
    },
  };
  public simulatePartialRestoreFailure = false;
  public restoredCalls: Array<{
    source: BackupSource;
    dryRun: boolean;
  }> = [];

  public async exportSnapshot(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
  }): Promise<BackupExportResult> {
    const collections = this.sourceSnapshots[params.source];
    const payload = {
      formatVersion: 1,
      backupId: params.backupId,
      source: params.source,
      environment: params.environment,
      exportedAt: new Date().toISOString(),
      collections,
    };
    return {
      buffer: Buffer.from(JSON.stringify(payload), 'utf8'),
      collectionsCount: Object.keys(collections).length,
    };
  }

  public async restoreSnapshot(params: {
    snapshotBuffer: Buffer;
    expectedSource: BackupSource;
    expectedEnvironment: BackupEnvironment;
    dryRun: boolean;
  }): Promise<RestoreExecutionResult> {
    const parsed = JSON.parse(params.snapshotBuffer.toString('utf8')) as {
      source: BackupSource;
      environment: BackupEnvironment;
      collections: Record<string, unknown[]>;
    };
    this.restoredCalls.push({
      source: parsed.source,
      dryRun: params.dryRun,
    });
    const colNames = Object.keys(parsed.collections);
    if (!params.dryRun && this.simulatePartialRestoreFailure) {
      return {
        dryRun: false,
        status: 'partially_failed',
        collectionsCount: colNames.length,
        restoredCollections: colNames.slice(0, 1),
        failedCollections: [
          {
            name: colNames[1] ?? 'drivers',
            error: 'Simulated collection write error',
          },
        ],
      };
    }
    return {
      dryRun: params.dryRun,
      status: 'completed',
      collectionsCount: colNames.length,
      restoredCollections: colNames,
      failedCollections: [],
    };
  }
}

function buildTestEnv(): EnvConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    profileMongoUri: 'mongodb://localhost/profile',
    rideMongoUri: 'mongodb://localhost/ride',
    upstashRedisRestUrl: 'https://redis.example.invalid',
    upstashRedisRestToken: 'token',
    corsAllowedOrigins: ['http://localhost:5173'],
    logLevel: 'silent',
    jwtAccessSecret: 'test-access-secret-must-be-32-chars-minimum',
    jwtRefreshSecret: 'test-refresh-secret-must-be-32-chars-minimum',
    jwtIssuer: 'dharride-test',
    jwtAudience: 'dharride-test',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 3600,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    otpHashSecret: 'otp-secret-32-chars-minimum-value-here',
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: true,
    cookieSecure: false,
    socketAdapterMode: 'single-instance',
    r2Region: 'auto',
    r2BucketBackups: 'dharride-backups-test',
    backupEnabled: true,
    backupProfileIntervalHours: 12,
    backupRideIntervalHours: 24,
    backupKycIntervalHours: 48,
    backupRetentionDays: 30,
    backupRetentionMinKeep: 2,
    backupSweepIntervalMs: 60000,
    backupMaxAttempts: 3,
    backupRetryBaseDelayMs: 10,
  };
}

async function setupHarness(
  t: test.TestContext,
  options?: {
    backupEnabled?: boolean;
    encryptionKeyRaw?: string;
    nowProvider?: () => number;
  },
) {
  const env = buildTestEnv();
  const logger = createLogger('silent');
  const redis = new InMemoryRedis();
  const authRepo = new InMemoryAuthRepo();
  const driverRepo = new InMemoryDriverRepo();
  const adminRepo = new StubAdminRepo();
  const otpStore = new RedisOtpStore({ getRedisClient: () => redis, logger });
  const rideRedisStore = new RideRedisStore({
    getRedisClient: () => redis,
    logger,
  });

  const adminPasswordHash = await hashPassword('AdminPass@2026!');
  const adminUser: InternalAuthUser = {
    id: 'adm_1',
    name: 'Super Admin',
    phone: '9999900000',
    email: 'admin@dharride.in',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: adminPasswordHash,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  };
  authRepo.users.set(adminUser.id, adminUser);
  const customerUser = await authRepo.createCustomerUser({
    phone: '9822000111',
    name: 'Customer One',
    language: 'en',
  });

  const sentOtps: string[] = [];
  const authModule = createAuthModule({
    env,
    logger,
    authRepo,
    otpStore,
    smsGateway: {
      providerName: 'test-capture',
      isConfigured: true,
      async sendOtp(input: { otp: string }) {
        sentOtps.push(input.otp);
        return { accepted: true, providerMessageId: 'test-msg' };
      },
    },
  });

  const driverStorage = new InMemoryR2Storage();
  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo,
    authRepo,
    authMiddleware: authModule.authMiddleware,
    storageProvider: driverStorage,
  });

  const nowProvider = options?.nowProvider ?? (() => Date.now());
  const backupRepo = new InMemoryBackupRepository(nowProvider);
  const backupStorage = new InMemoryR2Storage();
  const dataAdapter = new InMemoryBackupDataAdapter();
  const encryptionKeyRaw =
    options?.encryptionKeyRaw !== undefined
      ? options.encryptionKeyRaw
      : crypto.randomBytes(32).toString('hex');

  const backupService = new BackupService({
    backupRepo,
    backupStorage,
    dataAdapter,
    policy: {
      enabled: options?.backupEnabled ?? true,
      environment: 'test',
      profileIntervalHours: 12,
      rideIntervalHours: 24,
      kycIntervalHours: 48,
      retentionDays: 30,
      retentionMinKeep: 2,
      maxAttempts: 3,
      retryBaseDelayMs: 10,
    },
    encryptionKeyRaw,
    rideRedisStore,
    logger,
    nowProvider,
  });

  const adminModule = createAdminPanelModule({
    logger,
    adminRepo,
    authRepo,
    driverRepo,
    driverService: driverModule.driverService,
    backupService,
    authMiddleware: authModule.authMiddleware,
  });

  const healthProvider: HealthDependencyProvider = {
    async checkDependencies() {
      return {
        profileDb: { status: 'up' },
        rideDb: { status: 'up' },
        redis: { status: 'up' },
      };
    },
  };

  const app = createApp({
    env,
    logger,
    healthDependencyProvider: healthProvider,
    authModule,
    driverModule,
    adminModule,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const step1 = await fetch(`${baseUrl}/api/admin/auth/login-step1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      identifier: 'admin@dharride.in',
      password: 'AdminPass@2026!',
    }),
  });
  assert.equal(step1.status, 200);
  const step1Json = (await step1.json()) as { challengeToken: string };
  const adminOtp = sentOtps[sentOtps.length - 1]!;
  const verifyAdmin = await fetch(`${baseUrl}/api/admin/auth/verify-otp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      challengeToken: step1Json.challengeToken,
      otp: adminOtp,
    }),
  });
  assert.equal(verifyAdmin.status, 200);
  const verifyAdminJson = (await verifyAdmin.json()) as { token: string };
  const adminToken = verifyAdminJson.token;

  await fetch(`${baseUrl}/api/v1/app/auth/otp/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '9822000111' }),
  });
  const customerOtp = sentOtps[sentOtps.length - 1]!;
  const verifyCust = await fetch(`${baseUrl}/api/v1/app/auth/otp/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '9822000111', otp: customerOtp }),
  });
  assert.equal(verifyCust.status, 200);
  const verifyCustJson = (await verifyCust.json()) as { accessToken: string };

  return {
    baseUrl,
    server,
    adminToken,
    customerToken: verifyCustJson.accessToken,
    adminUser,
    authRepo,
    backupRepo,
    backupStorage,
    dataAdapter,
    backupService,
  };
}

test('Phase 9: unconfigured/disabled backup fails closed with 503 and scheduled sweep is a safe no-op', async (t) => {
  const h = await setupHarness(t, {
    backupEnabled: false,
    encryptionKeyRaw: '',
  });

  const res = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  assert.equal(res.status, 503);
  const body = (await res.json()) as { code: string };
  assert.equal(body.code, 'BACKUP_SYSTEM_NOT_CONFIGURED');

  const sweep = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'w1',
    lockTtlMs: 30_000,
  });
  assert.deepEqual(sweep, {
    scheduledCreated: 0,
    claimed: 0,
    completed: 0,
    failed: 0,
    cleanedUp: 0,
  });
});

test('Phase 9: manual backups encrypt, upload to R2, compute checksums, redact internal keys, and enforce idempotency + RBAC', async (t) => {
  const h = await setupHarness(t);

  // Non-admin blocked (403)
  const customerAttempt = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.customerToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  assert.equal(customerAttempt.status, 403);

  // Manual backups for all three sources
  for (const source of ['profile_db', 'ride_db', 'kyc_documents'] as const) {
    const res = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
        'idempotency-key': `idem-${source}`,
      },
      body: JSON.stringify({ source }),
    });
    assert.equal(res.status, 201);
    const created = (await res.json()) as BackupRecordDto & {
      storageKey?: string;
      encryptionKey?: string;
    };
    assert.equal(created.source, source);
    assert.equal(created.status, 'completed');
    assert.equal(created.encrypted, true);
    assert.equal(created.verificationStatus, 'verified');
    assert.equal(created.isLatestKnownGood, true);
    assert.ok(
      created.ciphertextSha256 && created.ciphertextSha256.length === 64,
    );
    assert.ok(
      created.plaintextSha256 && created.plaintextSha256.length === 64,
    );
    assert.equal(created.storageKey, undefined);
    assert.equal(created.encryptionKey, undefined);
  }

  // Idempotent replay returns same backup without duplicating R2 objects
  const countBefore = h.backupStorage.objects.size;
  assert.equal(countBefore, 3);
  const replayRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
      'idempotency-key': 'idem-profile_db',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  assert.equal(replayRes.status, 201);
  assert.equal(h.backupStorage.objects.size, 3);

  // Verify encrypted payload starts with DRB1 magic header
  const firstObject = Array.from(h.backupStorage.objects.values())[0]!;
  assert.equal(firstObject.buffer.subarray(0, 4).toString('ascii'), 'DRB1');

  // Signed download endpoint issues short-lived URL and records audit log
  const listRes = await fetch(`${h.baseUrl}/api/admin/backups`, {
    headers: { authorization: `Bearer ${h.adminToken}` },
  });
  const listJson = (await listRes.json()) as BackupRecordDto[];
  const targetId = listJson[0]!.id;

  const dlRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${targetId}/download`,
    { headers: { authorization: `Bearer ${h.adminToken}` } },
  );
  assert.equal(dlRes.status, 200);
  const dlJson = (await dlRes.json()) as {
    signedUrl: string;
    expiresInSeconds: number;
  };
  assert.ok(dlJson.signedUrl.includes('ttl=60'));
  assert.equal(dlJson.expiresInSeconds, 60);
  assert.ok(
    h.backupRepo.auditLogs.some(
      (a) => a.action === 'backup_downloaded' && a.backupId === targetId,
    ),
  );
});

test('Phase 9: scheduler intervals (12h/24h/48h), duplicate slot prevention, and R2 retry recovery', async (t) => {
  let fakeNow = new Date('2026-01-01T00:00:00.000Z').getTime();
  const h = await setupHarness(t, { nowProvider: () => fakeNow });

  // Simulate 1 transient R2 upload failure; first sweep creates 3 scheduled jobs and retries 1
  h.backupStorage.putFailuresRemaining = 1;
  const sweep1 = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-1',
    lockTtlMs: 30_000,
  });
  assert.equal(sweep1.scheduledCreated, 3);
  assert.equal(sweep1.claimed, 3);
  assert.equal(sweep1.completed, 2);
  assert.equal(sweep1.failed, 1);

  // Immediate second sweep: no new scheduled jobs, failed job waiting for retry window
  const sweep2 = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-1',
    lockTtlMs: 30_000,
  });
  assert.equal(sweep2.scheduledCreated, 0);
  assert.equal(sweep2.claimed, 0);

  // Advance 1 second (past retryBaseDelayMs=10ms) -> failed job retried and completes!
  fakeNow += 1000;
  const sweep3 = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-1',
    lockTtlMs: 30_000,
  });
  assert.equal(sweep3.claimed, 1);
  assert.equal(sweep3.completed, 1);

  // Advance 13 hours -> only profile_db (12h) is due
  fakeNow += 13 * 3600_000;
  const sweep4 = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-1',
    lockTtlMs: 30_000,
  });
  assert.equal(sweep4.scheduledCreated, 1);
  assert.equal(sweep4.completed, 1);
});

test('Phase 9: tamper/checksum corruption and missing R2 object block restoration', async (t) => {
  const h = await setupHarness(t);

  const createRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'ride_db' }),
  });
  const backup = (await createRes.json()) as BackupRecordDto;
  const internalJob = await h.backupRepo.findBackupById(backup.id);
  assert.ok(internalJob?.storageKey);

  // Tamper R2 ciphertext bytes
  const stored = h.backupStorage.objects.get(internalJob.storageKey!)!;
  stored.buffer[stored.buffer.length - 1] ^= 0xff;

  const verifyRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/verify`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${h.adminToken}` },
    },
  );
  assert.equal(verifyRes.status, 422);
  const verifyJson = (await verifyRes.json()) as { code: string };
  assert.equal(verifyJson.code, 'BACKUP_CORRUPTED');

  const restoreTampered = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE RIDE_DB' }),
    },
  );
  assert.equal(restoreTampered.status, 422);

  // Missing R2 object -> 404 BACKUP_OBJECT_MISSING
  h.backupStorage.objects.delete(internalJob.storageKey!);
  const restoreMissing = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE RIDE_DB' }),
    },
  );
  assert.equal(restoreMissing.status, 404);
  const missingJson = (await restoreMissing.json()) as { code: string };
  assert.equal(missingJson.code, 'BACKUP_OBJECT_MISSING');
});

test('Phase 9: retention cleanup preserves minKeep, isLatestKnownGood, and isRestoring', async (t) => {
  let fakeNow = new Date('2026-01-01T00:00:00.000Z').getTime();
  const h = await setupHarness(t, { nowProvider: () => fakeNow });

  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    fakeNow += 1000;
    const job = await h.backupService.triggerManualBackup({
      adminAuth: {
        userId: h.adminUser.id,
        sessionId: 's1',
        role: 'admin',
        user: toPublicUserDto(h.adminUser),
      },
      source: 'profile_db',
    });
    ids.push(job.id);
  }

  // Mark oldest backup as currently restoring -> must NOT be deleted even when expired
  const oldest = h.backupRepo.backups.get(ids[0]!)!;
  oldest.isRestoring = true;

  // Advance 40 days past retentionDays=30
  fakeNow += 40 * 86400_000;
  const cleaned = await h.backupService.cleanupExpiredBackups();
  // ids[2] & ids[3] kept by minKeep=2 (and ids[3] isLatestKnownGood); ids[0] kept by isRestoring; only ids[1] deleted!
  assert.equal(cleaned, 1);
  assert.equal(h.backupRepo.backups.has(ids[1]!), false);
  assert.equal(h.backupRepo.backups.has(ids[0]!), true);
  assert.equal(h.backupRepo.backups.has(ids[2]!), true);
  assert.equal(h.backupRepo.backups.has(ids[3]!), true);
});

test('Phase 9: safe restore workflow (dry-run, safety backup, concurrent lock, cross-env block, partial failure)', async (t) => {
  const h = await setupHarness(t);

  const createRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  const backup = (await createRes.json()) as BackupRecordDto;

  // 1. Dry-run preflight succeeds without creating safety backup or mutating
  const dryRunRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        confirmationPhrase: 'DRY RUN CHECK',
        dryRun: true,
      }),
    },
  );
  assert.equal(dryRunRes.status, 200);
  const dryRunJson = (await dryRunRes.json()) as {
    dryRun: boolean;
    safetyBackupId: string;
    status: string;
  };
  assert.equal(dryRunJson.dryRun, true);
  assert.equal(dryRunJson.safetyBackupId, '');
  assert.equal(dryRunJson.status, 'completed');

  // 2. Concurrent restore lock blocks overlapping restore with 409 RESTORE_IN_PROGRESS
  const lock = await h.backupRepo.acquireRestoreLock({
    backupId: backup.id,
    source: 'profile_db',
    environment: 'test',
    dryRun: false,
    adminId: h.adminUser.id,
    adminName: h.adminUser.name,
  });
  const concurrentRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE NOW' }),
    },
  );
  assert.equal(concurrentRes.status, 409);
  const concurrentJson = (await concurrentRes.json()) as { code: string };
  assert.equal(concurrentJson.code, 'RESTORE_IN_PROGRESS');
  await h.backupRepo.completeRestoreJob({
    restoreJobId: lock.id,
    backupId: backup.id,
    status: 'completed',
    restoredCollections: [],
    failedCollections: [],
  });

  // Explicit destructive confirmation required when dryRun=false
  const missingConfirmRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        confirmationPhrase: 'RESTORE PROFILE_DB',
        confirmDestructive: false,
      }),
    },
  );
  assert.equal(missingConfirmRes.status, 400);
  const missingConfirmJson = (await missingConfirmRes.json()) as { code: string };
  assert.equal(missingConfirmJson.code, 'RESTORE_CONFIRMATION_REQUIRED');

  // 3. Real destructive restore creates pre-restore safety backup and completes
  const restoreRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE PROFILE_DB' }),
    },
  );
  assert.equal(restoreRes.status, 200);
  const restoreJson = (await restoreRes.json()) as {
    safetyBackupId: string;
    status: string;
    restoredCollections: string[];
  };
  assert.ok(restoreJson.safetyBackupId);
  assert.equal(restoreJson.status, 'completed');
  assert.deepEqual(restoreJson.restoredCollections, ['users', 'drivers']);

  // 4. Partial failure returns 500 RESTORE_PARTIALLY_FAILED without faking success
  h.dataAdapter.simulatePartialRestoreFailure = true;
  const partialRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE PROFILE_DB' }),
    },
  );
  assert.equal(partialRes.status, 500);
  const partialJson = (await partialRes.json()) as { code: string };
  assert.equal(partialJson.code, 'RESTORE_PARTIAL_OR_FAILED');
  h.dataAdapter.simulatePartialRestoreFailure = false;

  // Verify audit log trail
  const actions = h.backupRepo.auditLogs.map((l) => l.action);
  assert.ok(actions.includes('backup_created'));
  assert.ok(actions.includes('restore_dry_run'));
  assert.ok(actions.includes('restore_initiated'));
  assert.ok(actions.includes('restore_completed'));
  assert.ok(actions.includes('restore_failed'));
});

test('Phase 9: cross-environment restore is rejected with 403 CROSS_ENVIRONMENT_BACKUP_FORBIDDEN', async (t) => {
  const h = await setupHarness(t);

  const createRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  const backup = (await createRes.json()) as BackupRecordDto;

  const prodBackup = h.backupRepo.backups.get(backup.id)!;
  prodBackup.environment = 'production';
  const crossEnvRes = await fetch(
    `${h.baseUrl}/api/admin/backups/${backup.id}/restore`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${h.adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ confirmationPhrase: 'RESTORE PROFILE_DB' }),
    },
  );
  assert.equal(crossEnvRes.status, 403);
  const crossEnvJson = (await crossEnvRes.json()) as { code: string };
  assert.equal(crossEnvJson.code, 'CROSS_ENVIRONMENT_BACKUP_FORBIDDEN');
});


test('Phase 9: concurrent backup prevention, worker restart lock recovery, and admin step-up enforcement', async (t) => {
  let fakeNow = new Date('2026-01-01T00:00:00.000Z').getTime();
  const h = await setupHarness(t, { nowProvider: () => fakeNow });

  // 1. Concurrent backup prevention on same source
  const activeJob = await h.backupRepo.createBackupJob({
    type: 'manual',
    source: 'profile_db',
    triggerType: 'manual',
    environment: 'test',
    storageProvider: 'cloudflare-r2',
    maxAttempts: 3,
    createdByAdminId: h.adminUser.id,
  });
  const conflictRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'profile_db' }),
  });
  assert.equal(conflictRes.status, 409);
  const conflictJson = (await conflictRes.json()) as { code: string };
  assert.equal(conflictJson.code, 'BACKUP_ALREADY_IN_PROGRESS');

  // 2. Worker restart recovery: simulate stale lock from crashed worker-1, advance past lockUntil, worker-2 recovers it
  const jobRecord = h.backupRepo.backups.get(activeJob.job.id)!;
  jobRecord.lockedBy = 'crashed-worker-1';
  jobRecord.lockedUntil = new Date(fakeNow + 5000).toISOString();

  // Before lock expires, worker-2 does not steal the active profile_db job
  await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-2',
    lockTtlMs: 30_000,
  });
  const stillLocked = await h.backupRepo.findBackupById(activeJob.job.id);
  assert.equal(stillLocked?.status, 'in_progress');
  assert.equal(stillLocked?.lockedBy, 'crashed-worker-1');

  // After lock expires, worker-2 reclaims and completes it
  fakeNow += 10_000;
  const recoverySweep = await h.backupService.runScheduledAndRetrySweep({
    workerId: 'worker-2',
    lockTtlMs: 30_000,
  });
  assert.ok(recoverySweep.claimed >= 1);
  const recovered = await h.backupRepo.findBackupById(activeJob.job.id);
  assert.equal(recovered?.status, 'completed');

  // 3. Unauthenticated request rejected (401)
  const unauthRes = await fetch(`${h.baseUrl}/api/admin/backups`);
  assert.equal(unauthRes.status, 401);

  // 4. Expired step-up verification rejected (403) on sensitive backup endpoints
  for (const session of h.authRepo.sessions.values()) {
    if (session.userId === h.adminUser.id) {
      session.stepUpAt = new Date(Date.now() - 2 * 3600_000);
    }
  }
  const staleStepUpRes = await fetch(`${h.baseUrl}/api/admin/backups/manual`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${h.adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ source: 'ride_db' }),
  });
  assert.equal(staleStepUpRes.status, 403);
});
