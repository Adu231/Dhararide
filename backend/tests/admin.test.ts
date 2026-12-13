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
  public async expire(key: string, seconds: number) {
    const e = this.kv.get(key);
    if (!e) return 0;
    e.expiresAtMs = Date.now() + seconds * 1000;
    return 1;
  }
  public async ttl(key: string) {
    const e = this.kv.get(key);
    if (!e?.expiresAtMs) return -1;
    return Math.max(0, Math.ceil((e.expiresAtMs - Date.now()) / 1000));
  }
  public async sadd(key: string, ...members: string[]) {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set();
      this.sets.set(key, set);
    }
    let added = 0;
    for (const m of members) {
      if (!set.has(m)) {
        set.add(m);
        added++;
      }
    }
    return added;
  }
  public async srem(key: string, ...members: string[]) {
    const set = this.sets.get(key);
    if (!set) return 0;
    let rem = 0;
    for (const m of members) if (set.delete(m)) rem++;
    return rem;
  }
  public async smembers(key: string) {
    return Array.from(this.sets.get(key) ?? []);
  }
}

class MemoryAuthRepo implements AuthRepository {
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

class MemoryDriverRepo implements DriverRepository {
  public readonly drivers = new Map<string, DriverProfileRecord>();
  public readonly docs = new Map<string, DriverKycDocumentsRecord>();
  public readonly audits: KycAuditLogRecord[] = [];
  private readonly authRepo: MemoryAuthRepo;

  constructor(authRepo: MemoryAuthRepo) {
    this.authRepo = authRepo;
  }

  public async registerDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }
  public async findDriverByUserId(userId: string) {
    for (const d of this.drivers.values()) if (d.userId === userId) return { ...d };
    return null;
  }
  public async findDriverById(driverId: string) {
    const d = this.drivers.get(driverId);
    return d ? { ...d } : null;
  }
  public async listDrivers(status?: DriverVerificationStatus) {
    return Array.from(this.drivers.values())
      .filter((d) => !status || d.verificationStatus === status)
      .map((d) => ({ ...d }));
  }
  public async updateDisplayName() {
    throw new Error('Unused');
  }
  public async updateAvailability(driverId: string, availability: DriverAvailability) {
    const d = this.drivers.get(driverId);
    if (!d || d.verificationStatus !== 'approved' || d.isSuspended) {
      throw new AppError('Not approved.', 403, 'DRIVER_NOT_APPROVED');
    }
    d.availability = availability;
    return { ...d };
  }
  public async findDocumentsByDriverId(driverId: string) {
    return this.docs.get(driverId) ?? null;
  }
  public async upsertDocumentSlot(): Promise<DriverKycDocumentsRecord> {
    throw new Error('Unused');
  }
  public async markKycResubmitted(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }
  public async approveDriver(params: {
    driverId: string;
    adminUserId: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Not found', 404, 'DRIVER_NOT_FOUND');
    if (d.verificationStatus !== 'pending' || d.isSuspended) {
      throw new AppError('Invalid transition', 400, 'INVALID_STATUS_TRANSITION');
    }
    d.verificationStatus = 'approved';
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'kyc_approved',
      previousStatus: 'pending',
      newStatus: 'approved',
      requestId: params.requestId,
    });
    return { ...d };
  }
  public async rejectDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Not found', 404, 'DRIVER_NOT_FOUND');
    if (d.verificationStatus !== 'pending' || d.isSuspended) {
      throw new AppError('Invalid transition', 400, 'INVALID_STATUS_TRANSITION');
    }
    d.verificationStatus = 'rejected';
    d.rejectionReason = params.reason;
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'kyc_rejected',
      previousStatus: 'pending',
      newStatus: 'rejected',
      reason: params.reason,
      requestId: params.requestId,
    });
    return { ...d };
  }
  public async suspendDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Not found', 404, 'DRIVER_NOT_FOUND');
    const prev = d.verificationStatus;
    d.isSuspended = true;
    d.verificationStatus = 'suspended';
    d.availability = 'offline';
    d.rejectionReason = params.reason;
    const u = this.authRepo.users.get(d.userId);
    if (u) u.isSuspended = true;
    await this.authRepo.revokeAllUserSessions(d.userId, 'driver_suspended');
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'driver_suspended',
      previousStatus: prev,
      newStatus: 'suspended',
      reason: params.reason,
      requestId: params.requestId,
    });
    return { ...d };
  }
  public async reactivateDriver(params: {
    driverId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string;
  }) {
    const d = this.drivers.get(params.driverId);
    if (!d) throw new AppError('Not found', 404, 'DRIVER_NOT_FOUND');
    if (!d.isSuspended && d.verificationStatus !== 'suspended') {
      throw new AppError('Not suspended', 409, 'INVALID_STATUS_TRANSITION');
    }
    const lastKyc = this.audits.find(
      (a) =>
        a.driverId === d.id &&
        (a.action === 'kyc_approved' || a.action === 'kyc_rejected'),
    );
    const restored: DriverVerificationStatus =
      lastKyc?.action === 'kyc_approved'
        ? 'approved'
        : lastKyc?.action === 'kyc_rejected'
          ? 'rejected'
          : 'pending';
    d.isSuspended = false;
    d.verificationStatus = restored;
    d.rejectionReason = undefined;
    const u = this.authRepo.users.get(d.userId);
    if (u) u.isSuspended = false;
    await this.recordAuditLog({
      driverId: d.id,
      actorUserId: params.adminUserId,
      actorRole: 'admin',
      action: 'driver_reactivated',
      previousStatus: 'suspended',
      newStatus: restored,
      reason: params.reason,
      requestId: params.requestId,
    });
    return { ...d };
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

class MemoryAdminRepo implements AdminRepository {
  public readonly rides = new Map<string, AdminPanelRideDto>();
  public readonly batches = new Map<string, RideDispatchBatchRecord[]>();
  public readonly events = new Map<string, RideLifecycleEventRecord[]>();
  public readonly cancellations = new Map<string, RideCancellationRecord>();
  public readonly complaints = new Map<string, AdminComplaintDto>();
  public readonly notifications = new Map<string, AdminNotificationDto>();
  public readonly pushNotifications = new Map<string, AdminPushNotificationDto>();
  public readonly audits: AdminAuditLogEntry[] = [];
  public appUpdateConfig: AdminAppUpdateConfigDto | null = null;
  public backups: BackupRecordDto[] = [];
  public backupAudits: BackupAuditLogDto[] = [];
  private readonly authRepo: MemoryAuthRepo;
  private readonly driverRepo: MemoryDriverRepo;

  constructor(authRepo: MemoryAuthRepo, driverRepo: MemoryDriverRepo) {
    this.authRepo = authRepo;
    this.driverRepo = driverRepo;
  }

  public async getDashboardStats(): Promise<DashboardStatsDto> {
    const customers = Array.from(this.authRepo.users.values()).filter(
      (u) => u.role === 'customer',
    );
    const drivers = Array.from(this.driverRepo.drivers.values());
    const rides = Array.from(this.rides.values());
    const completed = rides.filter((r) => r.status === 'rideCompleted');
    const active = rides.filter((r) =>
      [
        'searching',
        'driverAccepted',
        'driverArriving',
        'driverArrived',
        'rideStarted',
      ].includes(r.status),
    );
    return {
      totalCustomers: customers.length,
      totalDrivers: drivers.length,
      pendingDrivers: drivers.filter((d) => d.verificationStatus === 'pending')
        .length,
      approvedDrivers: drivers.filter(
        (d) => d.verificationStatus === 'approved' && !d.isSuspended,
      ).length,
      rejectedDrivers: drivers.filter((d) => d.verificationStatus === 'rejected')
        .length,
      suspendedDrivers: drivers.filter(
        (d) => d.isSuspended || d.verificationStatus === 'suspended',
      ).length,
      totalRides: rides.length,
      activeRides: active.length,
      completedRides: completed.length,
      cancelledRides: rides.filter((r) => r.status === 'cancelled').length,
      totalDriverFareVolume: completed.reduce(
        (acc, r) => acc + (r.finalFare ?? r.suggestedFare),
        0,
      ),
      unreadOperationalAlerts: Array.from(this.notifications.values()).filter(
        (n) => !n.isRead,
      ).length,
    };
  }

  public async listOperationalAlerts() {
    return [];
  }

  public async listCustomers(params: {
    page: number;
    limit: number;
    search?: string;
    status: 'all' | 'active' | 'suspended';
  }): Promise<PublicUserDto[]> {
    const q = params.search?.trim().toLowerCase() ?? '';
    const filtered = Array.from(this.authRepo.users.values())
      .filter((u) => u.role === 'customer')
      .filter((u) => {
        if (params.status === 'active' && u.isSuspended) return false;
        if (params.status === 'suspended' && !u.isSuspended) return false;
        if (
          q &&
          !u.name.toLowerCase().includes(q) &&
          !u.phone.includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map(toPublicUserDto);
    const start = (params.page - 1) * params.limit;
    return filtered.slice(start, start + params.limit);
  }

  public async findCustomerById(userId: string) {
    const u = this.authRepo.users.get(userId);
    if (!u || u.role !== 'customer') return null;
    return toPublicUserDto(u);
  }

  public async listRidesForCustomer(userId: string, limit = 100) {
    return Array.from(this.rides.values())
      .filter((r) => r.customerId === userId)
      .slice(0, limit);
  }

  public async toggleCustomerSuspension(params: {
    userId: string;
    adminUserId: string;
    reason?: string;
  }) {
    const u = this.authRepo.users.get(params.userId);
    if (!u || u.role !== 'customer') {
      throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
    }
    u.isSuspended = !u.isSuspended;
    if (u.isSuspended) {
      await this.authRepo.revokeAllUserSessions(u.id, 'customer_suspended');
    }
    return {
      customer: toPublicUserDto(u),
      suspendedNow: u.isSuspended,
    };
  }

  public async listRides(params: {
    page: number;
    limit: number;
    status?: string;
    rated: 'all' | 'rated' | 'unrated';
    ratingScore?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }) {
    const q = params.search?.trim().toLowerCase() ?? '';
    const rows = Array.from(this.rides.values()).filter((r) => {
      if (params.status && params.status !== 'all') {
        if (params.status === 'completed' || params.status === 'rideCompleted') {
          if (r.status !== 'rideCompleted') return false;
        } else if (r.status !== params.status) {
          return false;
        }
      }
      if (params.rated === 'rated' && r.ratingGiven === undefined) return false;
      if (params.rated === 'unrated' && r.ratingGiven !== undefined) return false;
      if (params.ratingScore !== undefined && r.ratingGiven !== params.ratingScore) {
        return false;
      }
      if (
        q &&
        !r.rideCode.toLowerCase().includes(q) &&
        !r.customerName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const start = (params.page - 1) * params.limit;
    return rows.slice(start, start + params.limit);
  }

  public async getRideDetails(rideId: string) {
    const ride = this.rides.get(rideId);
    if (!ride) return null;
    return {
      ride: { ...ride },
      batches: this.batches.get(rideId) ?? [],
      lifecycleEvents: this.events.get(rideId) ?? [],
      cancellation: this.cancellations.get(rideId) ?? null,
      complaints: Array.from(this.complaints.values()).filter(
        (c) => c.rideId === rideId,
      ),
    };
  }

  public async moderateRideReview(params: {
    rideId: string;
    status: ReviewModerationStatus;
    note?: string;
    adminUserId: string;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r) throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    if (r.ratingGiven === undefined) {
      throw new AppError('Ride has no rating.', 409, 'RIDE_UNRATED');
    }
    r.reviewModerationStatus = params.status;
    r.reviewModerationNote = params.note;
    r.reviewModeratedAt = new Date().toISOString();
    r.reviewModeratedBy = params.adminUserId;
    return { ...r };
  }

  public async listComplaints(params: {
    page: number;
    limit: number;
    status: 'all' | ComplaintStatus;
    userRole: 'all' | 'customer' | 'driver' | 'admin';
    search?: string;
  }) {
    const q = params.search?.trim().toLowerCase() ?? '';
    return Array.from(this.complaints.values())
      .filter((c) => {
        if (params.status !== 'all' && c.status !== params.status) return false;
        if (params.userRole !== 'all' && c.userRole !== params.userRole) {
          return false;
        }
        if (
          q &&
          !c.category.toLowerCase().includes(q) &&
          !c.description.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .slice((params.page - 1) * params.limit, params.page * params.limit);
  }

  public async findComplaintById(complaintId: string) {
    return this.complaints.get(complaintId) ?? null;
  }

  public async updateComplaint(params: {
    complaintId: string;
    status: ComplaintStatus;
    adminNotes?: string;
    adminUserId: string;
  }) {
    const c = this.complaints.get(params.complaintId);
    if (!c) {
      throw new AppError('Complaint not found.', 404, 'COMPLAINT_NOT_FOUND');
    }
    c.status = params.status;
    if (params.adminNotes !== undefined) c.adminNotes = params.adminNotes;
    c.updatedByAdminId = params.adminUserId;
    c.updatedAt = new Date().toISOString();
    return { ...c };
  }

  public async listNotifications() {
    return Array.from(this.notifications.values());
  }

  public async markNotificationRead(id: string) {
    const n = this.notifications.get(id);
    if (n) n.isRead = true;
  }

  public async markAllNotificationsRead() {
    for (const n of this.notifications.values()) n.isRead = true;
  }

  public async getAppUpdateConfig() {
    return this.appUpdateConfig ? { ...this.appUpdateConfig } : null;
  }

  public async saveAppUpdateConfig(params: {
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    updateType: 'mandatory' | 'optional';
    title: string;
    description: string;
    releaseNotes: string;
    enabled: boolean;
  }): Promise<AdminAppUpdateConfigDto> {
    this.appUpdateConfig = {
      latestVersionName: params.latestVersionName,
      latestVersionCode: params.latestVersionCode,
      minSupportedVersionCode: params.minSupportedVersionCode,
      updateType: params.updateType,
      title: params.title,
      description: params.description,
      releaseNotes: params.releaseNotes,
      enabled: params.enabled,
      updatedAt: new Date().toISOString(),
      source: 'backend',
    };
    return { ...this.appUpdateConfig };
  }

  public async listPushNotifications() {
    return Array.from(this.pushNotifications.values());
  }

  public async savePushNotification(params: {
    title: string;
    message: string;
    notificationType: AdminPushNotificationDto['notificationType'];
    targetAudience: AdminPushNotificationDto['targetAudience'];
    specificUserQuery?: string;
    deepLink?: string;
    scheduleMode: 'send_now' | 'schedule';
    scheduledFor?: string;
    status: 'draft' | 'scheduled';
  }): Promise<AdminPushNotificationDto> {
    const rec: AdminPushNotificationDto = {
      id: `push_${crypto.randomUUID()}`,
      title: params.title,
      message: params.message,
      notificationType: params.notificationType,
      targetAudience: params.targetAudience,
      specificUserQuery: params.specificUserQuery,
      deepLink: params.deepLink,
      scheduleMode: params.scheduleMode,
      scheduledFor: params.scheduledFor,
      createdAt: new Date().toISOString(),
      status: params.status,
    };
    this.pushNotifications.set(rec.id, rec);
    return { ...rec };
  }

  public async deletePushNotification(id: string) {
    return this.pushNotifications.delete(id);
  }

  public async listBackups() {
    return [...this.backups];
  }

  public async listBackupAuditLogs() {
    return [...this.backupAudits];
  }

  public async recordAuditLog(entry: Omit<AdminAuditLogEntry, 'id' | 'createdAt'>) {
    this.audits.push({
      id: `aud_${this.audits.length + 1}`,
      ...entry,
      createdAt: new Date().toISOString(),
    });
  }
}

class MemorySignedStorage implements PrivateStorageProvider {
  public readonly providerName = 'memory-test-r2';
  public readonly isConfigured = true;
  public async putPrivateObject() {
    throw new Error('Unused');
  }
  public async deleteObject() {}
  public async createSignedReadUrl(key: string) {
    return {
      signedUrl: `https://private-r2.example/${encodeURIComponent(key)}?X-Amz-Signature=ok`,
      expiresInSeconds: 120,
    };
  }
}

async function createPhase6TestServer() {
  const env: EnvConfig = {
    nodeEnv: 'test',
    port: 0,
    timezone: 'Asia/Kolkata',
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    corsAllowedOrigins: ['http://localhost:5173'],
    logLevel: 'silent',
    requestLoggingEnabled: false,
    jwtAccessSecret: 'phase6_access_secret_minimum_32_characters_len',
    jwtRefreshSecret: 'phase6_refresh_secret_minimum_32_characters_len',
    otpHashSecret: 'phase6_otp_hmac_secret_minimum_32_characters_len',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 2592000,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: true,
    cookieSecure: false,
    socketAdapterMode: 'single-instance',
    dispatchSweepIntervalMs: 2000,
    outboxSweepIntervalMs: 5000,
    outboxMaxAttempts: 10,
    outboxRetryBaseDelayMs: 5000,
    outboxLockTtlMs: 30000,
    locationBroadcastIntervalMs: 30000,
    trustProxyHops: 0,
  };

  const logger = createLogger('silent');
  const redis = new InMemoryRedis();
  const authRepo = new MemoryAuthRepo();
  const driverRepo = new MemoryDriverRepo(authRepo);
  const adminRepo = new MemoryAdminRepo(authRepo, driverRepo);
  const sentOtps: string[] = [];

  const authModule = createAuthModule({
    env,
    logger,
    authRepo,
    otpStore: new RedisOtpStore({ getRedisClient: () => redis, logger }),
    smsGateway: {
      isConfigured: true,
      providerName: 'test-sms',
      sendOtp: async (input) => {
        sentOtps.push(input.otp);
        return { accepted: true };
      },
    },
  });

  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo,
    authRepo,
    authMiddleware: authModule.authMiddleware,
    otpStore: new RedisOtpStore({ getRedisClient: () => redis, logger }),
    storageProvider: new MemorySignedStorage(),
  });

  const adminModule = createAdminPanelModule({
    adminRepo,
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    logger,
  });

  const healthProvider: HealthDependencyProvider = {
    getDatabaseHealthSnapshots: () => [
      { name: 'profileDb', label: 'Profile', configured: true, status: 'connected', lastCheckedAt: '' },
      { name: 'rideDb', label: 'Ride', configured: true, status: 'connected', lastCheckedAt: '' },
    ],
    verifyRedisConnection: async () => ({
      name: 'redis',
      label: 'Redis',
      configured: true,
      status: 'connected',
      lastCheckedAt: '',
    }),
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
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Seed Admin, Customer (with spreadsheet formula name to test export protection), Drivers, Ride, Complaint, Notification
  const adminPass = await hashPassword('Phase6Admin@2026');
  authRepo.users.set('admin_1', {
    id: 'admin_1',
    name: 'Super Admin',
    phone: '9999900000',
    email: 'admin@dharride.in',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: adminPass,
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  });

  authRepo.users.set('cust_1', {
    id: 'cust_1',
    name: '=cmd|"/c calc"!A0',
    phone: '9800010001',
    role: 'customer',
    language: 'mr',
    isSuspended: false,
    totalRides: 3,
    knownDeviceHashes: [],
    createdAt: '2026-12-10T10:00:00.000Z',
  });

  authRepo.users.set('drv_user_1', {
    id: 'drv_user_1',
    name: 'Ramesh Shinde',
    phone: '9800020001',
    role: 'driver',
    language: 'mr',
    isSuspended: false,
    totalRides: 10,
    knownDeviceHashes: [],
    createdAt: '2026-12-10T10:00:00.000Z',
  });

  driverRepo.drivers.set('drv_1', {
    id: 'drv_1',
    userId: 'drv_user_1',
    name: 'Ramesh Shinde',
    phone: '9800020001',
    autoNumber: 'MH-25-AZ-4589',
    upiId: 'ramesh@ybl',
    verificationStatus: 'pending',
    isSuspended: false,
    availability: 'offline',
    rating: 4.8,
    totalRides: 10,
    totalEarnings: 450,
    createdAt: '2026-12-10T10:00:00.000Z',
  });

  const docMeta = (slot: KycDocumentSlot): StoredKycDocumentMeta => ({
    slot,
    storageKey: `kyc/drv_1/${slot}/secret-uuid-file.jpg`,
    mimeType: 'image/jpeg',
    fileSizeBytes: 12345,
    sha256Digest: 'sha256',
    isMasked: true,
    uploadedAt: '2026-12-10T10:05:00.000Z',
  });
  driverRepo.docs.set('drv_1', {
    driverId: 'drv_1',
    userId: 'drv_user_1',
    aadhaarFront: docMeta('aadhaarFront'),
    aadhaarBack: docMeta('aadhaarBack'),
    drivingLicenceFront: docMeta('drivingLicenceFront'),
    rcBook: docMeta('rcBook'),
    driverPhoto: docMeta('driverPhoto'),
    documentConsentGiven: true,
    consentTimestamp: '2026-12-10T10:06:00.000Z',
    submittedAt: '2026-12-10T10:06:00.000Z',
    updatedAt: '2026-12-10T10:06:00.000Z',
  });

  adminRepo.rides.set('ride_1', {
    id: 'ride_1',
    rideCode: 'RIDE-1001',
    customerId: 'cust_1',
    customerName: '=cmd|"/c calc"!A0',
    customerPhone: '9800010001',
    driverId: 'drv_1',
    driverName: 'Ramesh Shinde',
    driverPhone: '9800020001',
    autoNumber: 'MH-25-AZ-4589',
    pickup: {
      placeName: 'Bus Stand',
      address: 'Dharashiv',
      latitude: 18.185,
      longitude: 76.041,
    },
    destination: {
      placeName: 'Civil Hospital',
      address: 'Dharashiv',
      latitude: 18.195,
      longitude: 76.051,
    },
    suggestedFare: 35,
    finalFare: 35,
    status: 'rideCompleted',
    paymentMethod: 'cash',
    paymentStatus: 'confirmed',
    passengerCount: 2,
    ratingGiven: 5,
    ratingComment: '+Great smooth ride!',
    ratingCreatedAt: '2026-12-11T09:00:00.000Z',
    createdAt: '2026-12-11T08:30:00.000Z',
    completedAt: '2026-12-11T08:50:00.000Z',
    arrivalCodeVerified: true,
  });

  adminRepo.complaints.set('cmp_1', {
    id: 'cmp_1',
    userId: 'cust_1',
    userName: 'Aditya',
    userRole: 'customer',
    rideId: 'ride_1',
    category: 'Fare Dispute',
    description: 'Need receipt verification',
    status: 'open',
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
  });

  adminRepo.notifications.set('notif_1', {
    id: 'notif_1',
    type: 'ride_alert',
    title: 'Suspicious Cancellation Alert',
    message: 'Check ride cancellation pattern',
    timestamp: '2026-12-11T11:00:00.000Z',
    isRead: false,
    targetRoute: '/rides',
  });

  const loginAdmin = async () => {
    const step1 = await fetch(`${baseUrl}/api/admin/auth/login-step1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'admin@dharride.in',
        password: 'Phase6Admin@2026',
      }),
    });
    const step1Body = (await step1.json()) as { challengeToken: string };
    const otp = sentOtps[sentOtps.length - 1];
    const verify = await fetch(`${baseUrl}/api/admin/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken: step1Body.challengeToken,
        otp,
      }),
    });
    const verifyBody = (await verify.json()) as { token: string };
    return verifyBody.token;
  };

  const issueCustomerToken = async () => {
    await fetch(`${baseUrl}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9800010001' }),
    });
    const otp = sentOtps[sentOtps.length - 1];
    const verify = await fetch(`${baseUrl}/api/v1/app/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9800010001', otp }),
    });
    const body = (await verify.json()) as { accessToken: string };
    return body.accessToken;
  };

  return {
    baseUrl,
    authRepo,
    driverRepo,
    adminRepo,
    loginAdmin,
    issueCustomerToken,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}

test('Phase 6 Admin Panel APIs enforce 2FA/RBAC, serve compatible Dashboard/Driver/Customer/Ride/Complaint/AppUpdate data, and fail closed on unconfigured Backup/Push delivery', async () => {
  const s = await createPhase6TestServer();
  try {
    const custToken = await s.issueCustomerToken();

    // 1. Non-admin Customer blocked with 403 across /api/admin/*
    const custDash = await fetch(`${s.baseUrl}/api/admin/dashboard/stats`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(custDash.status, 403);

    const adminToken = await s.loginAdmin();
    const authHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    // 2. Dashboard stats from actual DB records (zero hardcoded fakes)
    const dashRes = await fetch(`${s.baseUrl}/api/admin/dashboard/stats`, {
      headers: authHeaders,
    });
    assert.equal(dashRes.status, 200);
    const stats = (await dashRes.json()) as DashboardStatsDto;
    assert.equal(stats.totalCustomers, 1);
    assert.equal(stats.totalDrivers, 1);
    assert.equal(stats.pendingDrivers, 1);
    assert.equal(stats.completedRides, 1);
    assert.equal(stats.totalDriverFareVolume, 35);

    // 3. Driver compatibility endpoints (/api/admin/drivers* + preserved /api/v1/admin/drivers*)
    const drvListRes = await fetch(`${s.baseUrl}/api/admin/drivers`, {
      headers: authHeaders,
    });
    assert.equal(drvListRes.status, 200);
    const drvList = (await drvListRes.json()) as Array<{
      id: string;
      documents: { driverPhoto?: { secureStorageKey: string } };
    }>;
    assert.equal(drvList.length, 1);
    // Real private R2 key is NEVER leaked as secureStorageKey
    assert.equal(
      drvList[0].documents.driverPhoto?.secureStorageKey,
      'driverProfilePhoto',
    );
    assert.ok(
      !JSON.stringify(drvList).includes('secret-uuid-file.jpg'),
      'Internal R2 object key must stay private on driver listing',
    );

    // Preserved /api/v1/admin/drivers still returns wrapped { drivers } contract
    const v1DrvRes = await fetch(`${s.baseUrl}/api/v1/admin/drivers`, {
      headers: authHeaders,
    });
    assert.equal(v1DrvRes.status, 200);
    const v1Body = (await v1DrvRes.json()) as { success: boolean; drivers: unknown[] };
    assert.equal(v1Body.success, true);
    assert.equal(v1Body.drivers.length, 1);

    // Signed URL access via ?key= query compatibility endpoint + path traversal blocked
    const signRes = await fetch(
      `${s.baseUrl}/api/admin/drivers/drv_1/documents/sign?key=${encodeURIComponent(
        drvList[0].documents.driverPhoto!.secureStorageKey,
      )}`,
      { headers: authHeaders },
    );
    assert.equal(signRes.status, 200);
    const signBody = (await signRes.json()) as { signedUrl: string };
    assert.ok(signBody.signedUrl.includes('private-r2.example'));

    const badSignRes = await fetch(
      `${s.baseUrl}/api/admin/drivers/drv_1/documents/sign?key=${encodeURIComponent(
        '../../other-driver/secret.jpg',
      )}`,
      { headers: authHeaders },
    );
    assert.equal(badSignRes.status, 400);

    // Approve -> Suspend (PATCH compatibility, no body) -> Reactivate preserves approved KYC status
    const approveRes = await fetch(`${s.baseUrl}/api/admin/drivers/drv_1/approve`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(approveRes.status, 200);
    assert.equal(s.driverRepo.drivers.get('drv_1')?.verificationStatus, 'approved');

    const suspendRes = await fetch(`${s.baseUrl}/api/admin/drivers/drv_1/suspend`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    assert.equal(suspendRes.status, 200);
    assert.equal(s.driverRepo.drivers.get('drv_1')?.isSuspended, true);

    const reactivateRes = await fetch(
      `${s.baseUrl}/api/admin/drivers/drv_1/reactivate`,
      { method: 'PATCH', headers: authHeaders },
    );
    assert.equal(reactivateRes.status, 200);
    assert.equal(s.driverRepo.drivers.get('drv_1')?.isSuspended, false);
    assert.equal(s.driverRepo.drivers.get('drv_1')?.verificationStatus, 'approved');

    // 4. Customer listing, details, rides, and suspension control
    const custRes = await fetch(`${s.baseUrl}/api/admin/customers`, {
      headers: authHeaders,
    });
    assert.equal(custRes.status, 200);
    const custList = (await custRes.json()) as Array<{ id: string }>;
    assert.equal(custList[0].id, 'cust_1');

    const toggleCustRes = await fetch(
      `${s.baseUrl}/api/admin/customers/cust_1/toggle-suspension`,
      { method: 'PATCH', headers: authHeaders },
    );
    assert.equal(toggleCustRes.status, 200);
    assert.equal(s.authRepo.users.get('cust_1')?.isSuspended, true);
    // Cannot toggle Admin via customer suspension route
    const toggleAdminFail = await fetch(
      `${s.baseUrl}/api/admin/customers/admin_1/toggle-suspension`,
      { method: 'PATCH', headers: authHeaders },
    );
    assert.equal(toggleAdminFail.status, 404);

    // 5. Ride listing, details, and review moderation
    const ridesRes = await fetch(`${s.baseUrl}/api/admin/rides?rated=rated&ratingScore=5`, {
      headers: authHeaders,
    });
    assert.equal(ridesRes.status, 200);
    const ridesList = (await ridesRes.json()) as AdminPanelRideDto[];
    assert.equal(ridesList.length, 1);
    assert.equal(ridesList[0].status, 'rideCompleted');

    const modRes = await fetch(
      `${s.baseUrl}/api/admin/rides/ride_1/review-moderation`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'flagged', note: 'Under check' }),
      },
    );
    assert.equal(modRes.status, 200);
    const modRide = (await modRes.json()) as AdminPanelRideDto;
    assert.equal(modRide.reviewModerationStatus, 'flagged');

    // 6. Complaints listing, detail, update + audit log
    const cmpRes = await fetch(`${s.baseUrl}/api/admin/complaints?status=open`, {
      headers: authHeaders,
    });
    assert.equal(cmpRes.status, 200);
    assert.equal(((await cmpRes.json()) as unknown[]).length, 1);

    const updCmpRes = await fetch(`${s.baseUrl}/api/admin/complaints/cmp_1`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status: 'resolved', adminNotes: 'Verified receipt' }),
    });
    assert.equal(updCmpRes.status, 200);
    assert.equal(s.adminRepo.complaints.get('cmp_1')?.status, 'resolved');

    // 7. Notifications read/read-all
    const notifReadRes = await fetch(
      `${s.baseUrl}/api/admin/notifications/notif_1/read`,
      { method: 'PATCH', headers: authHeaders },
    );
    assert.equal(notifReadRes.status, 200);
    assert.equal(s.adminRepo.notifications.get('notif_1')?.isRead, true);

    // 8. App Update GET (null initially) -> PUT validated -> GET persisted
    const updNullRes = await fetch(`${s.baseUrl}/api/admin/app-update`, {
      headers: authHeaders,
    });
    assert.equal(await updNullRes.json(), null);

    const badUpdRes = await fetch(`${s.baseUrl}/api/admin/app-update`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        latestVersionName: '1.2.0',
        latestVersionCode: 10,
        minSupportedVersionCode: 20, // invalid: min > latest
        updateType: 'mandatory',
        title: 'Update',
        description: 'Update required',
        releaseNotes: 'Fixes',
        enabled: true,
      }),
    });
    assert.equal(badUpdRes.status, 400);

    const goodUpdRes = await fetch(`${s.baseUrl}/api/admin/app-update`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        latestVersionName: '1.2.0',
        latestVersionCode: 12,
        minSupportedVersionCode: 10,
        updateType: 'optional',
        title: 'DharRide v1.2',
        description: 'Stability improvements',
        releaseNotes: '- Faster dispatch',
        enabled: true,
      }),
    });
    assert.equal(goodUpdRes.status, 200);
    const savedUpd = (await goodUpdRes.json()) as AdminAppUpdateConfigDto;
    assert.equal(savedUpd.source, 'backend');

    // 9. Report export applies formula-injection neutralization
    const expRes = await fetch(`${s.baseUrl}/api/admin/reports/export?type=customers`, {
      headers: authHeaders,
    });
    assert.equal(expRes.status, 200);
    const expRows = (await expRes.json()) as Array<Record<string, unknown>>;
    assert.equal(expRows[0]['Full Name'], '\'=cmd|"/c calc"!A0');

    // 10. Push live dispatch & Backup execution fail closed cleanly
    const pushSendFail = await fetch(`${s.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'Promo',
        message: 'Hello Dharashiv riders',
        notificationType: 'general_announcement',
        targetAudience: 'all_users',
        scheduleMode: 'send_now',
        status: 'published_preview',
      }),
    });
    assert.equal(pushSendFail.status, 503);

    const backupTriggerFail = await fetch(`${s.baseUrl}/api/admin/backups/manual`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(backupTriggerFail.status, 503);

    // Step-up check: stale stepUpAt blocks sensitive mutations (403 STEP_UP_2FA_REQUIRED)
    const adminSessions = Array.from(s.authRepo.sessions.values()).filter(
      (sess) => sess.userId === 'admin_1',
    );
    adminSessions[0].stepUpAt = new Date(Date.now() - 3600_000);
    const staleSuspend = await fetch(`${s.baseUrl}/api/admin/drivers/drv_1/suspend`, {
      method: 'PATCH',
      headers: authHeaders,
    });
    assert.equal(staleSuspend.status, 403);

    // Confirm sensitive Admin actions wrote audit logs
    assert.ok(s.adminRepo.audits.length >= 5);
  } finally {
    await s.close();
  }
});

