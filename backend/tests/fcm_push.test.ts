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
import { createMobileAppModule } from '../src/modules/app';
import { type MobileAppRepository } from '../src/modules/app/mobileApp.repository';
import {
  type AppComplaintDto,
  type AppNotificationCategory,
  type AppNotificationDto,
  type AppNotificationSettingsDto,
  type CreateAppNotificationInput,
  type PublicAppUpdateConfigDto,
} from '../src/modules/app/mobileApp.types';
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
  type UserRole,
} from '../src/modules/auth/auth.types';
import { hashPassword, sha256Hex } from '../src/modules/auth/cryptoService';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import { type SmsGatewayAdapter } from '../src/modules/auth/smsGateway';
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
  createFcmGatewayFromConfig,
  FirebaseAdminFcmGateway,
  type CreatePushJobInput,
  type DueScheduledCampaignRecord,
  type FcmGateway,
  type FcmTokenSendInput,
  type FcmTokenSendResult,
  type PushNotificationRepository,
  PushNotificationService,
} from '../src/modules/notifications';
import {
  type DevicePlatform,
  type DeviceTokenPublicDto,
  type DeviceTokenRecord,
  type PushDeliveryJobRecord,
  type PushDeliveryJobStatus,
  type RecipientPushContext,
} from '../src/modules/notifications/push.types';
import { createRideModule } from '../src/modules/rides';
import { type ProfileRideBridge } from '../src/modules/rides/profileBridge';
import {
  type CreateRideInput,
  type DispatchDriverSnapshot,
  type RideRepository,
} from '../src/modules/rides/ride.repository';
import {
  type RideCancellationRecord,
  type RideCompletionOutboxRecord,
  type RideDispatchBatchRecord,
  type RideRecord,
  type SuspiciousCancellationAlert,
} from '../src/modules/rides/ride.types';
import { RideRedisStore } from '../src/modules/rides/rideRedisStore';
import { type RedisDispatchCommandClient } from '../src/redis/redisClient';
import { type PrivateStorageProvider } from '../src/storage/privateStorage';
import { AppError } from '../src/utils/appError';
import { RideBackgroundWorkers } from '../src/workers/rideWorkers';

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
    if (!e || !e.expiresAtMs) return -1;
    return Math.max(0, Math.ceil((e.expiresAtMs - Date.now()) / 1000));
  }
  public async sadd(key: string, ...members: string[]) {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set<string>();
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
    let removed = 0;
    for (const m of members) if (set.delete(m)) removed++;
    return removed;
  }
  public async smembers(key: string) {
    return Array.from(this.sets.get(key) ?? []);
  }
}

class TestSmsGateway implements SmsGatewayAdapter {
  public readonly isConfigured = true;
  public readonly providerName = 'test-sms';
  public lastOtp = '';
  public async sendOtp(params: { phone: string; otp: string }) {
    this.lastOtp = params.otp;
    return { accepted: true, providerMessageId: 'test-msg' };
  }
}

class MemoryStorageProvider implements PrivateStorageProvider {
  public readonly providerName = 'memory-r2';
  public isConfigured() {
    return true;
  }
  public async uploadPrivateObject() {
    return;
  }
  public async createSignedReadUrl(key: string) {
    return `https://r2.invalid/signed/${encodeURIComponent(key)}`;
  }
  public async verifyConnectivity() {
    return { status: 'up' as const };
  }
}

class InjectableTestFcmGateway implements FcmGateway {
  public readonly isConfigured = true;
  public readonly providerName = 'test-fcm-injectable';
  public readonly sentMessages: FcmTokenSendInput[] = [];
  public readonly tokenResponses = new Map<string, FcmTokenSendResult[]>();

  public queueResponse(token: string, result: FcmTokenSendResult) {
    const q = this.tokenResponses.get(token) ?? [];
    q.push(result);
    this.tokenResponses.set(token, q);
  }

  public async sendToToken(input: FcmTokenSendInput): Promise<FcmTokenSendResult> {
    this.sentMessages.push(input);
    const q = this.tokenResponses.get(input.token);
    if (q && q.length > 0) {
      return q.shift()!;
    }
    return {
      ok: true,
      messageId: `fcm_msg_${crypto.randomUUID()}`,
      permanentInvalidToken: false,
      retryable: false,
    };
  }
}

class MemoryAuthRepo implements AuthRepository {
  public readonly users = new Map<string, InternalAuthUser>();
  public readonly sessions = new Map<string, AuthSessionRecord>();

  public generateSessionId() {
    return new Array(24)
      .fill('0')
      .join('')
      .replace(/0/g, () => Math.floor(Math.random() * 16).toString(16));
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
      if (u.role === 'admin' && (u.email?.toLowerCase() === clean || u.phone === clean)) {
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
      id: `user_${crypto.randomUUID()}`,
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
    const u = this.users.get(userId);
    if (u && !u.knownDeviceHashes.includes(deviceHash)) {
      u.knownDeviceHashes.push(deviceHash);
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
    if (s) {
      s.stepUpAt = stepUpAt;
      s.currentTokenIdHash = nextTokenIdHash;
      if (deviceHash) s.deviceHash = deviceHash;
      if (!s.amr.includes('otp')) s.amr.push('otp');
    }
  }
  public async updateUserProfile(params: {
    userId: string;
    name?: string;
    language?: AppLanguage;
  }): Promise<InternalAuthUser | null> {
    const u = this.users.get(params.userId);
    if (!u) return null;
    if (params.name !== undefined) u.name = params.name.trim();
    if (params.language !== undefined) u.language = params.language;
    return { ...u };
  }
}

class MemoryDriverRepo implements DriverRepository {
  public readonly drivers = new Map<string, DriverProfileRecord>();
  public readonly docs = new Map<string, DriverKycDocumentsRecord>();
  public readonly logs: KycAuditLogRecord[] = [];
  private readonly authRepo: MemoryAuthRepo;

  constructor(authRepo: MemoryAuthRepo) {
    this.authRepo = authRepo;
  }

  public async registerDriver(params: {
    userId: string;
    name: string;
    phone: string;
    autoNumber: string;
    upiId?: string;
  }): Promise<DriverProfileRecord> {
    const user = this.authRepo.users.get(params.userId);
    if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    user.role = 'driver';
    user.name = params.name.trim();
    for (const s of this.authRepo.sessions.values()) {
      if (s.userId === params.userId && s.status === 'active') {
        s.role = 'driver';
      }
    }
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
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.drivers.set(record.id, record);
    return record;
  }
  public async findDriverByUserId(userId: string) {
    for (const d of this.drivers.values()) if (d.userId === userId) return d;
    return null;
  }
  public async findDriverById(driverId: string) {
    return this.drivers.get(driverId) ?? null;
  }
  public async listDrivers(status?: DriverVerificationStatus) {
    return Array.from(this.drivers.values()).filter(
      (d) => !status || d.verificationStatus === status,
    );
  }
  public async updateDisplayName(driverId: string, userId: string, name: string) {
    const d = this.drivers.get(driverId)!;
    d.name = name.trim();
    const u = this.authRepo.users.get(userId);
    if (u) u.name = name.trim();
    return d;
  }
  public async updateAvailability(driverId: string, availability: DriverAvailability) {
    const d = this.drivers.get(driverId)!;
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
  }) {
    const existing: DriverKycDocumentsRecord = this.docs.get(params.driverId) ?? {
      driverId: params.driverId,
      userId: params.userId,
      documentConsentGiven: false,
      updatedAt: new Date().toISOString(),
    };
    existing[params.meta.slot] = params.meta;
    if (params.documentConsentGiven) existing.documentConsentGiven = true;
    this.docs.set(params.driverId, existing);
    return existing;
  }
  public async markKycResubmitted(params: {
    driverId: string;
    userId: string;
    documentConsentGiven: boolean;
  }) {
    const d = this.drivers.get(params.driverId)!;
    d.verificationStatus = 'pending';
    return d;
  }
  public async approveDriver(params: { driverId: string }) {
    const d = this.drivers.get(params.driverId)!;
    d.verificationStatus = 'approved';
    d.isSuspended = false;
    return d;
  }
  public async rejectDriver(params: { driverId: string; reason: string }) {
    const d = this.drivers.get(params.driverId)!;
    d.verificationStatus = 'rejected';
    d.rejectionReason = params.reason;
    return d;
  }
  public async suspendDriver(params: { driverId: string }) {
    const d = this.drivers.get(params.driverId)!;
    d.verificationStatus = 'suspended';
    d.isSuspended = true;
    d.availability = 'offline';
    return d;
  }
  public async reactivateDriver(params: { driverId: string }) {
    const d = this.drivers.get(params.driverId)!;
    d.verificationStatus = 'approved';
    d.isSuspended = false;
    return d;
  }
  public async recordAuditLog(input: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    documentSlot?: KycDocumentSlot;
  }) {
    this.logs.push({
      id: `log_${crypto.randomUUID()}`,
      ...input,
      createdAt: new Date().toISOString(),
    });
  }
  public async getAuditLogsByDriverId(driverId: string) {
    return this.logs.filter((l) => l.driverId === driverId);
  }
}

class MemoryProfileBridge implements ProfileRideBridge {
  private readonly driverRepo: MemoryDriverRepo;
  private readonly authRepo: MemoryAuthRepo;
  constructor(driverRepo: MemoryDriverRepo, authRepo: MemoryAuthRepo) {
    this.driverRepo = driverRepo;
    this.authRepo = authRepo;
  }
  public async filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]> {
    const res: DispatchDriverSnapshot[] = [];
    for (const id of driverIds) {
      const d = await this.driverRepo.findDriverById(id);
      if (d && d.verificationStatus === 'approved' && !d.isSuspended && d.availability === 'online') {
        res.push({
          driverId: d.id,
          userId: d.userId,
          name: d.name,
          phone: d.phone,
          autoNumber: d.autoNumber,
          rating: d.rating,
          upiId: d.upiId,
        });
      }
    }
    return res;
  }
  public async incrementLifetimeCounters(params: {
    rideId: string;
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }) {
    const cust = this.authRepo.users.get(params.customerUserId);
    if (cust) cust.totalRides += 1;
    const drvUser = this.authRepo.users.get(params.driverUserId);
    if (drvUser) drvUser.totalRides += 1;
    const drv = this.driverRepo.drivers.get(params.driverId);
    if (drv) {
      drv.totalRides += 1;
      drv.totalEarnings += params.finalFare;
    }
  }
}

class MemoryRideRepo implements RideRepository {
  public readonly rides = new Map<string, RideRecord>();
  public readonly batches = new Map<string, RideDispatchBatchRecord>();
  public readonly outboxes = new Map<string, RideCompletionOutboxRecord>();
  public readonly cancellations: RideCancellationRecord[] = [];
  public readonly alerts: SuspiciousCancellationAlert[] = [];

  public async createRide(input: CreateRideInput): Promise<RideRecord> {
    const now = new Date();
    const rec: RideRecord = {
      id: `ride_${crypto.randomUUID()}`,
      rideCode: `RIDE-${Math.floor(1000 + Math.random() * 9000)}`,
      customerUserId: input.customerUserId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      pickup: input.pickup,
      destination: input.destination,
      distanceKm: input.distanceKm,
      passengerCount: input.passengerCount,
      suggestedFare: input.suggestedFare,
      customerProposedFare: input.customerProposedFare,
      fareAgreementStatus: 'pending',
      paymentMethod: input.paymentMethod,
      paymentStatus: 'pending',
      status: 'searching',
      activeBatchNumber: 0,
      attemptedDriverIds: [],
      createIdempotencyKey: input.createIdempotencyKey,
      arrivalCodeVerified: false,
      archiveAfter: new Date(now.getTime() + 30 * 86400_000).toISOString(),
      expiresAt: new Date(now.getTime() + 90 * 86400_000).toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    this.rides.set(rec.id, rec);
    return { ...rec };
  }
  public async rollbackOrphanedSearchingRide(rideId: string) {
    this.rides.delete(rideId);
  }
  public async findRideById(rideId: string) {
    const r = this.rides.get(rideId);
    return r ? { ...r } : null;
  }
  public async findRideByIdempotencyKey(customerUserId: string, key: string) {
    for (const r of this.rides.values()) {
      if (r.customerUserId === customerUserId && r.createIdempotencyKey === key) return { ...r };
    }
    return null;
  }
  public async findActiveRideForCustomer(customerUserId: string) {
    for (const r of this.rides.values()) {
      if (
        r.customerUserId === customerUserId &&
        ['searching', 'driver_assigned', 'driver_arriving', 'driver_arrived', 'in_progress'].includes(r.status)
      ) {
        return { ...r };
      }
    }
    return null;
  }
  public async findActiveRideForDriverUser(driverUserId: string) {
    for (const r of this.rides.values()) {
      if (
        r.driverUserId === driverUserId &&
        ['driver_assigned', 'driver_arriving', 'driver_arrived', 'in_progress'].includes(r.status)
      ) {
        return { ...r };
      }
    }
    return null;
  }
  public async findBusyDriverUserIds(driverUserIds: string[]) {
    const busy = new Set<string>();
    for (const r of this.rides.values()) {
      if (
        r.driverUserId &&
        driverUserIds.includes(r.driverUserId) &&
        ['driver_assigned', 'driver_arriving', 'driver_arrived', 'in_progress'].includes(r.status)
      ) {
        busy.add(r.driverUserId);
      }
    }
    return Array.from(busy);
  }
  public async listRidesForParticipant(params: {
    userId: string;
    role: 'customer' | 'driver';
    scope: 'active' | 'archived';
  }) {
    return Array.from(this.rides.values()).filter((r) =>
      params.role === 'customer' ? r.customerUserId === params.userId : r.driverUserId === params.userId,
    );
  }
  public async findRidesByIds(rideIds: string[]) {
    return rideIds.map((id) => this.rides.get(id)).filter((r): r is RideRecord => Boolean(r));
  }
  public async createDispatchBatch(params: {
    rideId: string;
    batchNumber: number;
    driverIds: string[];
    driverUserIds: string[];
    dispatchedAt: Date;
    expiresAt: Date;
  }) {
    const batch: RideDispatchBatchRecord = {
      id: `batch_${crypto.randomUUID()}`,
      rideId: params.rideId,
      batchNumber: params.batchNumber,
      driverIds: [...params.driverIds],
      driverUserIds: [...params.driverUserIds],
      declinedDriverIds: [],
      status: 'active',
      dispatchedAt: params.dispatchedAt.toISOString(),
      expiresAt: params.expiresAt.toISOString(),
    };
    this.batches.set(batch.id, batch);
    const ride = this.rides.get(params.rideId);
    if (ride) {
      ride.activeBatchId = batch.id;
      ride.activeBatchNumber = params.batchNumber;
      ride.attemptedDriverIds = Array.from(new Set([...ride.attemptedDriverIds, ...params.driverIds]));
    }
    return batch;
  }
  public async findBatchById(batchId: string) {
    return this.batches.get(batchId) ?? null;
  }
  public async findActiveBatchForRide(rideId: string) {
    for (const b of this.batches.values()) {
      if (b.rideId === rideId && b.status === 'active') return b;
    }
    return null;
  }
  public async findExpiredActiveBatchRideIds() {
    return [];
  }
  public async closeBatchIfStillActive(params: {
    batchId: string;
    nextStatus: 'expired' | 'declined' | 'cancelled';
  }) {
    const b = this.batches.get(params.batchId);
    if (!b || b.status !== 'active') return false;
    b.status = params.nextStatus;
    return true;
  }
  public async recordDriverDeclineOnActiveBatch() {
    return null;
  }
  public async markRideNoDriverAvailable() {
    return null;
  }
  public async acceptRideAtomically(params: {
    rideId: string;
    batchId: string;
    driver: DispatchDriverSnapshot;
    agreedFare: number;
    acceptedAt: Date;
  }) {
    const r = this.rides.get(params.rideId)!;
    const b = this.batches.get(params.batchId)!;
    b.status = 'accepted';
    b.acceptedDriverId = params.driver.driverId;
    r.status = 'driver_assigned';
    r.driverId = params.driver.driverId;
    r.driverUserId = params.driver.userId;
    r.driverName = params.driver.name;
    r.driverPhone = params.driver.phone;
    r.autoNumber = params.driver.autoNumber;
    r.driverRating = params.driver.rating;
    r.driverUpiId = params.driver.upiId;
    r.agreedFare = params.agreedFare;
    r.finalFare = params.agreedFare;
    r.fareAgreementStatus = 'mutually_agreed';
    r.acceptedAt = params.acceptedAt.toISOString();
    return { ...r };
  }
  public async markDriverArrivedAtomically(params: {
    rideId: string;
    driverUserId: string;
    arrivalCodeHash: string;
    arrivalCodeExpiresAt: Date;
    arrivedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r || r.driverUserId !== params.driverUserId) return null;
    r.status = 'driver_arrived';
    r.arrivalCodeHash = params.arrivalCodeHash;
    r.arrivalCodeExpiresAt = params.arrivalCodeExpiresAt.toISOString();
    r.arrivedAt = params.arrivedAt.toISOString();
    return { ...r };
  }
  public async markArrivalCodeVerifiedAtomically(params: {
    rideId: string;
    driverUserId: string;
    verifiedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r || r.driverUserId !== params.driverUserId || r.status !== 'driver_arrived') return null;
    r.arrivalCodeVerified = true;
    r.arrivalCodeVerifiedAt = params.verifiedAt.toISOString();
    return { ...r };
  }
  public async startRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    startedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r || r.driverUserId !== params.driverUserId || r.status !== 'driver_arrived' || !r.arrivalCodeVerified) {
      return null;
    }
    r.status = 'in_progress';
    r.startedAt = params.startedAt.toISOString();
    return { ...r };
  }
  public async completeRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    completedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r || r.driverUserId !== params.driverUserId || r.status !== 'in_progress') return null;
    r.status = 'completed';
    r.completedAt = params.completedAt.toISOString();
    r.paymentStatus = 'confirmed';
    this.outboxes.set(r.id, {
      id: `outbox_${r.id}`,
      rideId: r.id,
      customerUserId: r.customerUserId,
      driverId: r.driverId!,
      driverUserId: r.driverUserId!,
      finalFare: r.finalFare ?? r.suggestedFare,
      status: 'pending',
      attempts: 0,
      createdAt: params.completedAt.toISOString(),
      updatedAt: params.completedAt.toISOString(),
    });
    return { ...r };
  }
  public async findCompletionOutboxByRideId(rideId: string) {
    return this.outboxes.get(rideId) ?? null;
  }
  public async claimPendingCompletionOutboxes() {
    return [];
  }
  public async markCompletionOutboxCompleted(rideId: string, syncedAt: Date) {
    const o = this.outboxes.get(rideId);
    if (o) {
      o.status = 'completed';
      o.syncedAt = syncedAt.toISOString();
    }
  }
  public async recordCompletionOutboxFailure() {
    return;
  }
  public async cancelRideAtomically(params: {
    rideId: string;
    actorUserId: string;
    actorRole: 'customer' | 'driver';
    reason?: string;
    reasonCode?: string;
    cancelledAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (!r) return null;
    r.previousStatusBeforeCancel = r.status;
    r.status = 'cancelled';
    r.cancelledByUserId = params.actorUserId;
    r.cancelledByRole = params.actorRole;
    r.cancelReason = params.reason;
    r.cancellationReasonCode = params.reasonCode;
    r.cancelledAt = params.cancelledAt.toISOString();
    this.cancellations.push({
      id: `canc_${crypto.randomUUID()}`,
      rideId: r.id,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      previousStatus: r.previousStatusBeforeCancel,
      reasonCode: params.reasonCode,
      reason: params.reason,
      createdAt: params.cancelledAt.toISOString(),
    });
    return { ...r };
  }
  public async countRecentCancellations(actorUserId: string) {
    return this.cancellations.filter((c) => c.actorUserId === actorUserId).length;
  }
  public async saveAdminAlert(alert: SuspiciousCancellationAlert) {
    this.alerts.push(alert);
  }
}

class MemoryMobileAppRepo implements MobileAppRepository {
  public readonly complaints: AdminComplaintDto[] = [];
  public readonly notifications: AppNotificationDto[] = [];
  public readonly settings = new Map<string, AppNotificationSettingsDto>();

  public async verifyUserOwnsRide() {
    return null;
  }
  public async createComplaint(): Promise<{
    complaint: AppComplaintDto;
    idempotentReplay: boolean;
  }> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async listComplaintsForUser() {
    return [];
  }
  public async createNotification(
    input: CreateAppNotificationInput,
  ): Promise<AppNotificationDto> {
    const now = new Date().toISOString();
    const item: AppNotificationDto = {
      id: `not_${crypto.randomUUID()}`,
      type: input.type,
      category: input.category,
      titleEn: input.titleEn,
      titleMr: input.titleMr,
      bodyEn: input.bodyEn,
      bodyMr: input.bodyMr,
      timestamp: now,
      createdAt: now,
      isRead: false,
      ...(input.rideId ? { rideId: input.rideId } : {}),
      targetRole: input.targetRole,
      targetUserId: input.userId,
      ...(input.deepLink ? { deepLink: input.deepLink } : {}),
    };
    this.notifications.unshift(item);
    return item;
  }
  public async listNotificationsForUser(params: {
    userId: string;
    category: 'all' | AppNotificationCategory;
    unreadOnly: boolean;
    page: number;
    limit: number;
  }) {
    const owned = this.notifications.filter((n) => n.targetUserId === params.userId);
    return {
      notifications: owned,
      unreadCount: owned.filter((n) => !n.isRead).length,
    };
  }
  public async getUnreadNotificationCount(userId: string) {
    return this.notifications.filter((n) => n.targetUserId === userId && !n.isRead).length;
  }
  public async markNotificationRead() {
    return { notification: null, forbidden: false };
  }
  public async markAllNotificationsRead() {
    return 0;
  }
  public async getNotificationSettings(userId: string): Promise<AppNotificationSettingsDto> {
    return (
      this.settings.get(userId) ?? {
        rideUpdates: true,
        bookingAlerts: true,
        notificationSounds: true,
        vibration: true,
        promotionalAlerts: true,
      }
    );
  }
  public async upsertNotificationSettings(
    userId: string,
    patch: Partial<Omit<AppNotificationSettingsDto, 'updatedAt'>>,
  ) {
    const cur = await this.getNotificationSettings(userId);
    const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
    this.settings.set(userId, next);
    return next;
  }
  public async getPublicAppUpdateConfig(): Promise<PublicAppUpdateConfigDto | null> {
    return null;
  }
}

class MemoryPushRepo implements PushNotificationRepository {
  public readonly tokens = new Map<string, DeviceTokenRecord>();
  public readonly jobs = new Map<string, PushDeliveryJobRecord>();
  public readonly campaigns = new Map<string, AdminPushNotificationDto>();
  private readonly authRepo: MemoryAuthRepo;
  private readonly appRepo: MemoryMobileAppRepo;

  constructor(authRepo: MemoryAuthRepo, appRepo: MemoryMobileAppRepo) {
    this.authRepo = authRepo;
    this.appRepo = appRepo;
  }

  public async upsertDeviceToken(params: {
    userId: string;
    role: UserRole;
    token: string;
    platform: DevicePlatform;
    deviceId?: string;
    appVersion?: string;
    previousToken?: string;
  }): Promise<DeviceTokenPublicDto> {
    const clean = params.token.trim();
    const tokenHash = sha256Hex(clean);
    const now = new Date().toISOString();

    if (params.previousToken) {
      const prevHash = sha256Hex(params.previousToken.trim());
      const prev = this.tokens.get(prevHash);
      if (prev && prev.userId === params.userId && prevHash !== tokenHash) {
        prev.isActive = false;
        prev.invalidatedAt = now;
        prev.invalidationReason = 'token_refreshed';
      }
    }

    if (params.deviceId && params.deviceId.trim().length > 0) {
      const cleanDev = params.deviceId.trim();
      for (const rec of this.tokens.values()) {
        if (
          rec.userId === params.userId &&
          rec.deviceId === cleanDev &&
          rec.tokenHash !== tokenHash &&
          rec.isActive
        ) {
          rec.isActive = false;
          rec.invalidatedAt = now;
          rec.invalidationReason = 'device_token_replaced';
        }
      }
    }

    const existing = this.tokens.get(tokenHash);
    const record: DeviceTokenRecord = {
      id: existing?.id ?? `dev_${crypto.randomUUID()}`,
      userId: params.userId,
      role: params.role,
      tokenHash,
      token: clean,
      platform: params.platform,
      deviceId: params.deviceId ?? existing?.deviceId,
      appVersion: params.appVersion ?? existing?.appVersion,
      isActive: true,
      lastSeenAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.tokens.set(tokenHash, record);
    return {
      id: record.id,
      platform: record.platform,
      ...(record.deviceId ? { deviceId: record.deviceId } : {}),
      ...(record.appVersion ? { appVersion: record.appVersion } : {}),
      isActive: record.isActive,
      lastSeenAt: record.lastSeenAt,
      updatedAt: record.updatedAt,
    };
  }

  public async deactivateUserDeviceTokens(params: {
    userId: string;
    token?: string;
    deviceId?: string;
    reason: string;
  }): Promise<number> {
    let count = 0;
    const targetHash = params.token ? sha256Hex(params.token.trim()) : undefined;
    for (const rec of this.tokens.values()) {
      if (rec.userId !== params.userId || !rec.isActive) continue;
      if (targetHash && rec.tokenHash !== targetHash) continue;
      if (!targetHash && params.deviceId && rec.deviceId !== params.deviceId) continue;
      rec.isActive = false;
      rec.invalidatedAt = new Date().toISOString();
      rec.invalidationReason = params.reason;
      count += 1;
    }
    return count;
  }

  public async markTokenPermanentlyInvalid(tokenHash: string, reason: string) {
    const rec = this.tokens.get(tokenHash);
    if (rec) {
      rec.isActive = false;
      rec.invalidatedAt = new Date().toISOString();
      rec.invalidationReason = reason;
    }
  }

  public async listUserDevices(userId: string): Promise<DeviceTokenPublicDto[]> {
    return Array.from(this.tokens.values())
      .filter((t) => t.userId === userId && t.isActive)
      .map((t) => ({
        id: t.id,
        platform: t.platform,
        ...(t.deviceId ? { deviceId: t.deviceId } : {}),
        ...(t.appVersion ? { appVersion: t.appVersion } : {}),
        isActive: t.isActive,
        lastSeenAt: t.lastSeenAt,
        updatedAt: t.updatedAt,
      }));
  }

  public async findActiveTokensForUser(userId: string): Promise<DeviceTokenRecord[]> {
    return Array.from(this.tokens.values()).filter(
      (t) => t.userId === userId && t.isActive,
    );
  }

  public async getRecipientPushContext(
    userId: string,
  ): Promise<RecipientPushContext | null> {
    const u = this.authRepo.users.get(userId);
    if (!u) return null;
    const s = await this.appRepo.getNotificationSettings(userId);
    return {
      userId: u.id,
      role: u.role,
      language: u.language,
      isSuspended: u.isSuspended,
      rideUpdatesEnabled: s.rideUpdates,
      bookingAlertsEnabled: s.bookingAlerts,
      promotionalAlertsEnabled: s.promotionalAlerts,
      notificationSoundsEnabled: s.notificationSounds,
      vibrationEnabled: s.vibration,
    };
  }

  public async resolveAudienceUserIds(params: {
    targetAudience: 'all_users' | 'customers' | 'drivers' | 'specific_user';
    specificUserQuery?: string;
  }): Promise<Array<{ userId: string; role: UserRole }>> {
    const users = Array.from(this.authRepo.users.values()).filter((u) => !u.isSuspended);
    if (params.targetAudience === 'specific_user') {
      const q = params.specificUserQuery?.trim() ?? '';
      if (!q) return [];
      const cleanPhone = q.replace(/^\+91/, '').replace(/[\s-]/g, '');
      const match = users.find(
        (u) =>
          (u.role === 'customer' || u.role === 'driver') &&
          (u.id === q || u.phone === cleanPhone),
      );
      return match ? [{ userId: match.id, role: match.role }] : [];
    }
    return users
      .filter((u) => {
        if (params.targetAudience === 'customers') return u.role === 'customer';
        if (params.targetAudience === 'drivers') return u.role === 'driver';
        return u.role === 'customer' || u.role === 'driver';
      })
      .map((u) => ({ userId: u.id, role: u.role }));
  }

  public async createOrGetPushJob(input: CreatePushJobInput) {
    for (const existing of this.jobs.values()) {
      if (existing.dedupKey === input.dedupKey) {
        return { job: { ...existing }, created: false };
      }
    }
    const now = new Date().toISOString();
    const rec: PushDeliveryJobRecord = {
      id: `job_${crypto.randomUUID()}`,
      ...input,
      deliveredTokenHashes: [],
      status: 'pending',
      attempts: 0,
      totalDevicesTargeted: 0,
      successCount: 0,
      failureCount: 0,
      invalidTokensRemoved: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(rec.id, rec);
    return { job: { ...rec }, created: true };
  }

  public async claimPendingPushJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<PushDeliveryJobRecord[]> {
    const claimed: PushDeliveryJobRecord[] = [];
    for (const j of this.jobs.values()) {
      if (claimed.length >= params.limit) break;
      if (j.status !== 'pending' && j.status !== 'retrying') continue;
      if (j.attempts >= params.maxAttempts) continue;
      if (j.lockedUntil && new Date(j.lockedUntil).getTime() > params.now.getTime()) continue;
      if (j.nextRetryAt && new Date(j.nextRetryAt).getTime() > params.now.getTime()) continue;
      j.lockedUntil = params.lockUntil.toISOString();
      j.lockedBy = params.workerId;
      claimed.push({ ...j, deliveredTokenHashes: [...j.deliveredTokenHashes] });
    }
    return claimed;
  }

  public async updatePushJobOutcome(params: {
    jobId: string;
    status: PushDeliveryJobStatus;
    attempts: number;
    deliveredTokenHashes: string[];
    totalDevicesTargeted: number;
    successCount: number;
    failureCount: number;
    invalidTokensRemoved: number;
    nextRetryAt?: Date;
    lastError?: string;
    sentAt?: Date;
  }) {
    const j = this.jobs.get(params.jobId);
    if (!j) return null;
    j.status = params.status;
    j.attempts = params.attempts;
    j.deliveredTokenHashes = [...params.deliveredTokenHashes];
    j.totalDevicesTargeted = params.totalDevicesTargeted;
    j.successCount = params.successCount;
    j.failureCount = params.failureCount;
    j.invalidTokensRemoved = params.invalidTokensRemoved;
    j.nextRetryAt = params.nextRetryAt?.toISOString();
    j.lastError = params.lastError;
    j.sentAt = params.sentAt?.toISOString();
    j.lockedUntil = undefined;
    j.lockedBy = undefined;
    j.updatedAt = new Date().toISOString();
    return { ...j, deliveredTokenHashes: [...j.deliveredTokenHashes] };
  }

  public async claimDueScheduledAdminCampaigns(params: {
    now: Date;
    limit: number;
  }): Promise<DueScheduledCampaignRecord[]> {
    const due: DueScheduledCampaignRecord[] = [];
    for (const c of this.campaigns.values()) {
      if (due.length >= params.limit) break;
      if (c.status !== 'scheduled') continue;
      if (c.scheduledFor && new Date(c.scheduledFor).getTime() > params.now.getTime()) {
        continue;
      }
      c.status = 'sending';
      due.push({
        id: c.id,
        title: c.title,
        message: c.message,
        notificationType: c.notificationType,
        targetAudience: c.targetAudience,
        specificUserQuery: c.specificUserQuery,
        deepLink: c.deepLink,
        createdByAdminId: 'admin_1',
      });
    }
    return due;
  }

  public async updateAdminCampaignDeliverySummary(params: {
    campaignId: string;
    status: 'sent' | 'partially_sent' | 'failed';
    deliverySummary: {
      totalRecipients: number;
      totalDevicesTargeted: number;
      successCount: number;
      failureCount: number;
      invalidTokensRemoved: number;
    };
    sentAt?: Date;
    lastError?: string;
  }) {
    const c = this.campaigns.get(params.campaignId);
    if (c) {
      c.status = params.status;
      c.deliverySummary = params.deliverySummary;
      c.sentAt = params.sentAt?.toISOString();
      c.lastError = params.lastError;
    }
  }

  public async recomputeAdminCampaignStatusFromJobs(campaignId: string) {
    const prefix = `admin_campaign:${campaignId}:`;
    const matched = Array.from(this.jobs.values()).filter((j) =>
      j.dedupKey.startsWith(prefix),
    );
    if (matched.length === 0) return;

    let totalDevicesTargeted = 0;
    let successCount = 0;
    let failureCount = 0;
    let invalidTokensRemoved = 0;
    for (const j of matched) {
      totalDevicesTargeted += j.totalDevicesTargeted;
      successCount += j.successCount;
      failureCount +=
        j.failureCount > 0
          ? j.failureCount
          : j.status === 'failed' || j.status === 'exhausted'
            ? 1
            : 0;
      invalidTokensRemoved += j.invalidTokensRemoved;
    }
    const status: 'sent' | 'partially_sent' | 'failed' =
      successCount > 0 && failureCount === 0
        ? 'sent'
        : successCount > 0
          ? 'partially_sent'
          : 'failed';
    const c = this.campaigns.get(campaignId);
    if (c) {
      c.status = status;
      c.deliverySummary = {
        totalRecipients: matched.length,
        totalDevicesTargeted,
        successCount,
        failureCount,
        invalidTokensRemoved,
      };
    }
  }
}

class MemoryAdminRepo implements AdminRepository {
  private readonly pushRepo: MemoryPushRepo;
  constructor(pushRepo: MemoryPushRepo) {
    this.pushRepo = pushRepo;
  }
  public async getDashboardStats(): Promise<DashboardStatsDto> {
    return {
      totalCustomers: 0,
      totalDrivers: 0,
      pendingDrivers: 0,
      approvedDrivers: 0,
      rejectedDrivers: 0,
      suspendedDrivers: 0,
      totalRides: 0,
      activeRides: 0,
      completedRides: 0,
      cancelledRides: 0,
      ratedRides: 0,
      openComplaints: 0,
      unreadAlerts: 0,
    };
  }
  public async listOperationalAlerts() {
    return [];
  }
  public async listCustomers() {
    return [];
  }
  public async findCustomerById() {
    return null;
  }
  public async listRidesForCustomer() {
    return [];
  }
  public async toggleCustomerSuspension(): Promise<{ customer: PublicUserDto; suspendedNow: boolean }> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async listRides(): Promise<AdminPanelRideDto[]> {
    return [];
  }
  public async getRideDetails() {
    return null;
  }
  public async moderateRideReview(): Promise<AdminPanelRideDto> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async listComplaints() {
    return [];
  }
  public async findComplaintById() {
    return null;
  }
  public async updateComplaint(): Promise<AdminComplaintDto> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async listNotifications(): Promise<AdminNotificationDto[]> {
    return [];
  }
  public async markNotificationRead() {
    return;
  }
  public async markAllNotificationsRead() {
    return;
  }
  public async getAppUpdateConfig(): Promise<AdminAppUpdateConfigDto | null> {
    return null;
  }
  public async saveAppUpdateConfig(): Promise<AdminAppUpdateConfigDto> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async listPushNotifications(): Promise<AdminPushNotificationDto[]> {
    return Array.from(this.pushRepo.campaigns.values());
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
      ...(params.specificUserQuery ? { specificUserQuery: params.specificUserQuery } : {}),
      ...(params.deepLink ? { deepLink: params.deepLink } : {}),
      scheduleMode: params.scheduleMode,
      ...(params.scheduledFor ? { scheduledFor: params.scheduledFor } : {}),
      createdAt: new Date().toISOString(),
      status: params.status,
    };
    this.pushRepo.campaigns.set(rec.id, rec);
    return rec;
  }
  public async deletePushNotification(id: string) {
    return this.pushRepo.campaigns.delete(id);
  }
  public async listBackups(): Promise<BackupRecordDto[]> {
    return [];
  }
  public async listBackupAuditLogs(): Promise<BackupAuditLogDto[]> {
    return [];
  }
  public async recordAuditLog(_entry: Omit<AdminAuditLogEntry, 'id' | 'createdAt'>) {
    return;
  }
}

function createTestEnv(): EnvConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    timezone: 'Asia/Kolkata',
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    trustProxyHops: 0,
    corsAllowedOrigins: ['http://localhost:5173'],
    logLevel: 'silent',
    requestLoggingEnabled: false,
    jwtAccessSecret: 'test-access-secret-minimum-32-characters-1234',
    jwtRefreshSecret: 'test-refresh-secret-minimum-32-characters-5678',
    otpHashSecret: 'test-otp-secret-minimum-32-characters-9012',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604800,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: false,
    cookieSecure: false,
    r2Region: 'auto',
    socketAdapterMode: 'single-instance',
    dispatchSweepIntervalMs: 2000,
    outboxSweepIntervalMs: 5000,
    outboxMaxAttempts: 10,
    outboxRetryBaseDelayMs: 5000,
    outboxLockTtlMs: 30000,
    locationBroadcastIntervalMs: 30000,
  };
}

async function createPhase8Harness(options?: { fcmConfigured?: boolean }) {
  const env = createTestEnv();
  const logger = createLogger('silent');
  const redis = new InMemoryRedis();
  const sms = new TestSmsGateway();
  const authRepo = new MemoryAuthRepo();
  const driverRepo = new MemoryDriverRepo(authRepo);
  const rideRepo = new MemoryRideRepo();
  const appRepo = new MemoryMobileAppRepo();
  const pushRepo = new MemoryPushRepo(authRepo, appRepo);
  const otpStore = new RedisOtpStore({ getRedisClient: () => redis, logger });
  const rideRedisStore = new RideRedisStore({ getRedisClient: () => redis, logger });

  const adminUser: InternalAuthUser = {
    id: `admin_${crypto.randomUUID()}`,
    name: 'Admin One',
    phone: '9999900000',
    email: 'admin@dharride.in',
    role: 'admin',
    language: 'en',
    isSuspended: false,
    totalRides: 0,
    passwordHash: await hashPassword('StrongAdmin!2026'),
    knownDeviceHashes: [],
    createdAt: new Date().toISOString(),
  };
  authRepo.users.set(adminUser.id, adminUser);

  let fakeNowMs = Date.now();
  const injectableGateway = new InjectableTestFcmGateway();
  const fcmGateway: FcmGateway =
    options?.fcmConfigured === false
      ? createFcmGatewayFromConfig({ config: { enabled: false }, logger })
      : injectableGateway;

  const pushService = new PushNotificationService({
    pushRepo,
    fcmGateway,
    createPersistentNotification: (input) => appRepo.createNotification(input),
    logger,
    maxAttempts: 4,
    retryBaseDelayMs: 1000,
    nowProvider: () => fakeNowMs,
  });

  const authModule = createAuthModule({ env, logger, authRepo, otpStore, smsGateway: sms });
  authModule.authService.setSessionInvalidatedHook(async ({ userId, reason }) => {
    if (reason === 'logout_all_devices' && userId) {
      await pushService.deactivateAllTokensForUserOnLogout(userId, reason);
    }
  });

  const driverModule = createDriverModule({
    env,
    logger,
    driverRepo,
    authRepo,
    authMiddleware: authModule.authMiddleware,
    otpStore,
    storageProvider: new MemoryStorageProvider(),
  });
  const rideModule = createRideModule({
    env,
    logger,
    rideRepo,
    rideRedisStore,
    profileBridge: new MemoryProfileBridge(driverRepo, authRepo),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    userNotificationRecorder: (input) => appRepo.createNotification(input),
    pushService,
  });
  const mobileAppModule = createMobileAppModule({
    repo: appRepo,
    rideRedisStore,
    pushService,
    authMiddleware: authModule.authMiddleware,
    logger,
  });
  const adminModule = createAdminPanelModule({
    adminRepo: new MemoryAdminRepo(pushRepo),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    logger,
    pushService,
    userNotificationRecorder: (input) => appRepo.createNotification(input),
  });

  const workers = new RideBackgroundWorkers({
    rideService: rideModule.rideService,
    pushService,
    logger,
    dispatchSweepIntervalMs: 5000,
    outboxSweepIntervalMs: 5000,
    outboxMaxAttempts: 5,
    outboxRetryBaseDelayMs: 1000,
    outboxLockTtlMs: 30000,
  });

  const healthDependencyProvider: HealthDependencyProvider = {
    getDatabaseHealthSnapshots: () => ({
      profileDb: { status: 'up', connected: true },
      rideDb: { status: 'up', connected: true },
    }),
    verifyRedisConnection: async () => ({ status: 'up' }),
  };

  const app = createApp({
    env,
    logger,
    healthDependencyProvider,
    authModule,
    driverModule,
    rideModule,
    mobileAppModule,
    adminModule,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    sms,
    authRepo,
    driverRepo,
    rideRepo,
    appRepo,
    pushRepo,
    pushService,
    injectableGateway,
    workers,
    advanceClockMs: (ms: number) => {
      fakeNowMs += ms;
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}

async function loginCustomer(
  h: Awaited<ReturnType<typeof createPhase8Harness>>,
  phone: string,
  name: string,
  language: AppLanguage = 'en',
) {
  await fetch(`${h.baseUrl}/api/v1/app/auth/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const vRes = await fetch(`${h.baseUrl}/api/v1/app/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp: h.sms.lastOtp }),
  });
  const vJson = (await vRes.json()) as { verifiedPhoneToken: string };
  const regRes = await fetch(`${h.baseUrl}/api/v1/app/auth/customer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      verifiedPhoneToken: vJson.verifiedPhoneToken,
      name,
      language,
    }),
  });
  return (await regRes.json()) as { user: PublicUserDto; accessToken: string };
}

async function loginAdmin(h: Awaited<ReturnType<typeof createPhase8Harness>>) {
  const s1 = await fetch(`${h.baseUrl}/api/admin/auth/login-step1`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Fingerprint': 'admin-device-1234',
    },
    body: JSON.stringify({
      identifier: 'admin@dharride.in',
      password: 'StrongAdmin!2026',
    }),
  });
  const s1Json = (await s1.json()) as { challengeToken: string };
  const v2 = await fetch(`${h.baseUrl}/api/admin/auth/verify-otp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Fingerprint': 'admin-device-1234',
    },
    body: JSON.stringify({
      challengeToken: s1Json.challengeToken,
      otp: h.sms.lastOtp,
    }),
  });
  const v2Json = (await v2.json()) as { accessToken: string };
  return v2Json.accessToken;
}

test('Unconfigured Firebase FCM fails closed cleanly without crashing startup', async () => {
  const logger = createLogger('silent');
  const unconfigured = new FirebaseAdminFcmGateway({
    config: { enabled: true }, // missing credentials
    logger,
  });
  assert.equal(unconfigured.isConfigured, false);
  const sendRes = await unconfigured.sendToToken({
    token: 'fcm_token_placeholder_1234567890',
    title: 'Test',
    body: 'Body',
    data: {},
  });
  assert.equal(sendRes.ok, false);
  assert.equal(sendRes.errorCode, 'FCM_NOT_CONFIGURED');

  const h = await createPhase8Harness({ fcmConfigured: false });
  try {
    const cust = await loginCustomer(h, '9822055501', 'Cust One');
    const regRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: 'fcm_device_token_1234567890', platform: 'android' }),
    });
    assert.equal(regRes.status, 503);
    const regJson = (await regRes.json()) as { code: string };
    assert.equal(regJson.code, 'FCM_NOT_CONFIGURED');

    const adminToken = await loginAdmin(h);
    const adminPushRes = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Notice',
        message: 'Testing fail-closed',
        notificationType: 'general_announcement',
        targetAudience: 'all_users',
        scheduleMode: 'send_now',
        status: 'published_preview',
      }),
    });
    assert.equal(adminPushRes.status, 503);
  } finally {
    await h.close();
  }
});

test('Device token registration, multi-device support, deduplication, refresh, logout removal & token privacy', async () => {
  const h = await createPhase8Harness();
  try {
    const cust = await loginCustomer(h, '9822055502', 'Priya Kale');
    const adminToken = await loginAdmin(h);

    // Admin cannot register mobile FCM device token (403)
    const adminRegRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: 'fcm_admin_forbidden_token_12345', platform: 'android' }),
    });
    assert.equal(adminRegRes.status, 403);

    // Register 2 devices for cust (client-supplied spoofed userId/role are ignored)
    const token1 = 'fcm_token_device_one_abcdefghijklmnop';
    const token2 = 'fcm_token_device_two_qrstuvwxyz123456';
    const r1 = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fcmToken: token1,
        userId: 'spoofed_other_user',
        role: 'admin',
        platform: 'android',
        deviceId: 'pixel-7',
      }),
    });
    assert.equal(r1.status, 200);

    // Duplicate registration of token1 does not create duplicate record
    const r1Dup = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: token1, platform: 'android', deviceId: 'pixel-7' }),
    });
    assert.equal(r1Dup.status, 200);

    const r2 = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: token2, platform: 'android', deviceId: 'redmi-12' }),
    });
    assert.equal(r2.status, 200);

    const listRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/devices`, {
      headers: { Authorization: `Bearer ${cust.accessToken}` },
    });
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    const listJson = JSON.parse(listText) as {
      devices: DeviceTokenPublicDto[];
      count: number;
    };
    assert.equal(listJson.count, 2);
    // Raw FCM tokens must never be returned in API responses
    assert.equal(listText.includes(token1), false);
    assert.equal(listText.includes(token2), false);

    // Refresh token1 -> token1Refreshed
    const token1Refreshed = 'fcm_token_device_one_refreshed_0987654321';
    const refRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/refresh`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fcmToken: token1Refreshed,
        previousToken: token1,
        platform: 'android',
        deviceId: 'pixel-7',
      }),
    });
    assert.equal(refRes.status, 200);
    const activeTokens = await h.pushRepo.findActiveTokensForUser(cust.user.id);
    assert.equal(activeTokens.length, 2);
    assert.equal(activeTokens.some((t) => t.token === token1), false);
    assert.equal(activeTokens.some((t) => t.token === token1Refreshed), true);

    // Unregister token2
    const unregRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/unregister`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: token2 }),
    });
    assert.equal(unregRes.status, 200);
    assert.equal((await h.pushRepo.findActiveTokensForUser(cust.user.id)).length, 1);

    // Logout-all revokes remaining device token
    await fetch(`${h.baseUrl}/api/v1/app/auth/logout-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cust.accessToken}` },
    });
    assert.equal((await h.pushRepo.findActiveTokensForUser(cust.user.id)).length, 0);
  } finally {
    await h.close();
  }
});

test('Ride lifecycle delivers localized FCM pushes, excludes arrival code from payloads, and respects preferences', async () => {
  const h = await createPhase8Harness();
  try {
    // Customer prefers Marathi
    const cust = await loginCustomer(h, '9822055503', 'Sneha More', 'mr');
    const drvUser = await loginCustomer(h, '9422055503', 'Ganesh Mane', 'en');

    const regDrv = await fetch(`${h.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${drvUser.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Ganesh Mane',
        autoNumber: 'MH-25-CD-1111',
        upiId: 'ganesh@ybl',
      }),
    });
    const regDrvJson = (await regDrv.json()) as {
      driver: { id: string };
      accessToken: string;
    };
    const driverToken = regDrvJson.accessToken;
    await h.driverRepo.approveDriver({ driverId: regDrvJson.driver.id });

    await fetch(`${h.baseUrl}/api/v1/app/drivers/me/availability`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ availability: 'online' }),
    });
    await fetch(`${h.baseUrl}/api/v1/app/drivers/me/location`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ latitude: 18.1861, longitude: 76.0419 }),
    });

    const custFcm = 'fcm_cust_sneha_token_1234567890';
    const drvFcm = 'fcm_drv_ganesh_token_1234567890';
    await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: custFcm, platform: 'android' }),
    });
    await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: drvFcm, platform: 'android' }),
    });

    // Book ride -> Driver receives newRideRequest push
    const createRes = await fetch(`${h.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: {
          placeName: 'Bus Stand',
          address: 'Main Road',
          latitude: 18.1861,
          longitude: 76.0419,
        },
        destination: {
          placeName: 'Railway Station',
          address: 'Station Road',
          latitude: 18.1912,
          longitude: 76.0485,
        },
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(createRes.status, 201);
    const rideId = ((await createRes.json()) as { ride: { id: string } }).ride.id;
    assert.ok(
      h.injectableGateway.sentMessages.some(
        (m) => m.token === drvFcm && m.data.type === 'newRideRequest' && m.data.rideId === rideId,
      ),
    );

    // Accept -> Arrived -> Verify Code -> Start -> Complete
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/accept`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/arrived`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });

    const activeRideRes = await fetch(`${h.baseUrl}/api/v1/app/rides/active`, {
      headers: { Authorization: `Bearer ${cust.accessToken}` },
    });
    const arrivalCode = ((await activeRideRes.json()) as {
      ride: { arrivalVerificationCode: string };
    }).ride.arrivalVerificationCode;

    // Verify arrival code is NEVER included in any FCM push payload
    for (const msg of h.injectableGateway.sentMessages) {
      assert.equal(JSON.stringify(msg).includes(arrivalCode), false);
    }

    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/verify-arrival-code`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: arrivalCode }),
    });
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });

    const custMsgs = h.injectableGateway.sentMessages.filter((m) => m.token === custFcm);
    const custTypes = custMsgs.map((m) => m.data.type);
    assert.ok(custTypes.includes('rideAccepted'));
    assert.ok(custTypes.includes('driverArrived'));
    assert.ok(custTypes.includes('systemAlert')); // arrival code verified
    assert.ok(custTypes.includes('rideStarted'));
    assert.ok(custTypes.includes('rideCompleted'));
    // Marathi localization applied on OS notification banner
    assert.equal(custMsgs[0]?.title, 'चालकाने तुमची राइड स्वीकारली!');

    // Driver also receives rideCompleted push
    assert.ok(
      h.injectableGateway.sentMessages.some(
        (m) => m.token === drvFcm && m.data.type === 'rideCompleted',
      ),
    );

    // Disable rideUpdates preference -> subsequent ride_event push skipped
    await fetch(`${h.baseUrl}/api/v1/app/notifications/settings`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ rideUpdates: false }),
    });
    const skippedJob = await h.pushService.enqueueAndDispatchPush({
      sourceType: 'ride_event',
      sourceId: 'notif_pref_test',
      dedupKey: 'pref_test_1',
      targetUserId: cust.user.id,
      targetRole: 'customer',
      notificationType: 'rideCancelled',
      category: 'rides',
      preferenceKey: 'rideUpdates',
      titleEn: 'Cancelled',
      titleMr: 'रद्द',
      bodyEn: 'Cancelled',
      bodyMr: 'रद्द',
      rideId,
    });
    assert.equal(skippedJob?.status, 'skipped');
  } finally {
    await h.close();
  }
});

test('Invalid token cleanup, partial multi-device failure, backoff retry without duplicates, and Admin send_now + scheduled flows', async () => {
  const h = await createPhase8Harness();
  try {
    const cust = await loginCustomer(h, '9822055504', 'Kiran Patil', 'en');
    const otherCust = await loginCustomer(h, '9822055505', 'Other User', 'en');
    const adminToken = await loginAdmin(h);

    const deadToken = 'fcm_dead_unregistered_token_123456';
    const flakyToken = 'fcm_flaky_transient_token_1234567';
    const healthyToken = 'fcm_healthy_valid_token_1234567890';

    for (const [tok, devId] of [
      [deadToken, 'old-phone'],
      [flakyToken, 'tablet'],
      [healthyToken, 'new-phone'],
    ] as const) {
      await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cust.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fcmToken: tok, platform: 'android', deviceId: devId }),
      });
    }

    // Dead token fails permanently; flaky fails transiently once then succeeds; healthy succeeds immediately
    h.injectableGateway.queueResponse(deadToken, {
      ok: false,
      errorCode: 'messaging/registration-token-not-registered',
      errorMessage: 'Token not registered',
      permanentInvalidToken: true,
      retryable: false,
    });
    h.injectableGateway.queueResponse(flakyToken, {
      ok: false,
      errorCode: 'messaging/unavailable',
      errorMessage: 'Transient FCM outage',
      permanentInvalidToken: false,
      retryable: true,
    });

    // Admin send_now targeting specific_user without query rejects 400
    const missingQueryRes = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Account Notice',
        message: 'Hello',
        notificationType: 'important_notice',
        targetAudience: 'specific_user',
        scheduleMode: 'send_now',
        status: 'sending',
      }),
    });
    assert.equal(missingQueryRes.status, 400);

    // Admin send_now targeting cust -> healthyToken succeeds, deadToken is removed, flakyToken schedules retry
    const sendNowRes = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Service Update',
        message: 'DharRide fares updated.',
        notificationType: 'service_update',
        targetAudience: 'specific_user',
        specificUserQuery: '9822055504',
        deepLink: '/customer/notifications',
        scheduleMode: 'send_now',
        status: 'sending',
      }),
    });
    assert.equal(sendNowRes.status, 201);
    const sendNowJson = (await sendNowRes.json()) as AdminPushNotificationDto;
    assert.equal(sendNowJson.status, 'partially_sent');
    assert.equal(sendNowJson.deliverySummary?.totalRecipients, 1);
    assert.equal(sendNowJson.deliverySummary?.successCount, 1);
    assert.equal(sendNowJson.deliverySummary?.invalidTokensRemoved, 1);

    // Dead token is deactivated permanently; 2 active tokens remain
    const activeAfter = await h.pushRepo.findActiveTokensForUser(cust.user.id);
    assert.equal(activeAfter.length, 2);
    assert.equal(activeAfter.some((t) => t.token === deadToken), false);

    // Count how many times healthyToken & deadToken were attempted before retry
    const healthyCountBefore = h.injectableGateway.sentMessages.filter(
      (m) => m.token === healthyToken,
    ).length;
    const deadCountBefore = h.injectableGateway.sentMessages.filter(
      (m) => m.token === deadToken,
    ).length;

    // Advance clock past backoff & run worker sweep -> retries ONLY flakyToken!
    h.advanceClockMs(5000);
    const sweepRes = await h.workers.runPushSweepOnce();
    assert.equal(sweepRes.claimed, 1);
    assert.equal(sweepRes.sent, 1);

    // Verify healthyToken and deadToken were NOT re-sent during retry!
    assert.equal(
      h.injectableGateway.sentMessages.filter((m) => m.token === healthyToken).length,
      healthyCountBefore,
    );
    assert.equal(
      h.injectableGateway.sentMessages.filter((m) => m.token === deadToken).length,
      deadCountBefore,
    );
    assert.equal(
      h.injectableGateway.sentMessages.filter((m) => m.token === flakyToken).length,
      2,
    );

    // Duplicate dedupKey does NOT re-send
    await h.pushService.enqueueAndDispatchPush({
      sourceType: 'admin_campaign',
      sourceId: sendNowJson.id,
      dedupKey: `admin_campaign:${sendNowJson.id}:${cust.user.id}`,
      targetUserId: cust.user.id,
      targetRole: 'customer',
      notificationType: 'announcement',
      category: 'alerts',
      preferenceKey: 'always',
      titleEn: 'Service Update',
      titleMr: 'Service Update',
      bodyEn: 'DharRide fares updated.',
      bodyMr: 'DharRide fares updated.',
    });
    assert.equal(
      h.injectableGateway.sentMessages.filter((m) => m.token === healthyToken).length,
      healthyCountBefore,
    );

    // Scheduled Admin campaign -> claimed and dispatched once by background worker
    const schedRes = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Scheduled Promo',
        message: 'Morning rides in Dharashiv!',
        notificationType: 'promotional',
        targetAudience: 'customers',
        scheduleMode: 'schedule',
        scheduledFor: new Date(Date.now() - 1000).toISOString(),
        status: 'scheduled',
      }),
    });
    assert.equal(schedRes.status, 201);
    const schedJson = (await schedRes.json()) as AdminPushNotificationDto;
    assert.equal(schedJson.status, 'scheduled');

    const schedSweep = await h.workers.runPushSweepOnce();
    assert.equal(schedSweep.campaignsDispatched, 1);
    const storedCampaign = h.pushRepo.campaigns.get(schedJson.id);
    assert.equal(storedCampaign?.status, 'partially_sent'); // otherCust has no token, cust succeeded

    // Non-admin customer cannot create admin push campaign (403)
    const unauthAdminPush = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${otherCust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Spam',
        message: 'Unauthorized',
        notificationType: 'custom',
        targetAudience: 'all_users',
        scheduleMode: 'send_now',
        status: 'sending',
      }),
    });
    assert.equal(unauthAdminPush.status, 403);
  } finally {
    await h.close();
  }
});

test('Same deviceId replaces stale token, cross-user unregister is blocked, and concurrent worker sweeps do not duplicate', async () => {
  const h = await createPhase8Harness();
  try {
    const userA = await loginCustomer(h, '9822066601', 'User A', 'en');
    const userB = await loginCustomer(h, '9822066602', 'User B', 'en');
    const adminToken = await loginAdmin(h);

    const oldTok = 'fcm_user_a_old_install_token_12345';
    const newTok = 'fcm_user_a_new_install_token_67890';
    await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userA.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: oldTok, platform: 'android', deviceId: 'moto-g84' }),
    });
    // Re-register with same deviceId without previousToken -> oldTok deactivated automatically
    await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userA.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: newTok, platform: 'android', deviceId: 'moto-g84' }),
    });
    const activeA = await h.pushRepo.findActiveTokensForUser(userA.user.id);
    assert.equal(activeA.length, 1);
    assert.equal(activeA[0]?.token, newTok);

    // User B cannot unregister User A's token
    const idorUnreg = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/unregister`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${userB.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fcmToken: newTok }),
    });
    assert.equal(idorUnreg.status, 200);
    const idorJson = (await idorUnreg.json()) as { deactivatedCount: number };
    assert.equal(idorJson.deactivatedCount, 0);
    assert.equal((await h.pushRepo.findActiveTokensForUser(userA.user.id)).length, 1);

    // Transient failure on newTok -> retry via concurrent workers transitions campaign to 'sent' with failureCount=0
    h.injectableGateway.queueResponse(newTok, {
      ok: false,
      errorCode: 'messaging/unavailable',
      errorMessage: 'Temporary timeout',
      permanentInvalidToken: false,
      retryable: true,
    });
    const campRes = await fetch(`${h.baseUrl}/api/admin/push-notifications`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Retry Test',
        message: 'Testing transient recovery',
        notificationType: 'important_notice',
        targetAudience: 'specific_user',
        specificUserQuery: userA.user.id,
        scheduleMode: 'send_now',
        status: 'sending',
      }),
    });
    const campJson = (await campRes.json()) as AdminPushNotificationDto;
    assert.equal(campJson.status, 'failed');

    h.advanceClockMs(5000);
    // Two concurrent worker sweeps race on the same retrying job -> only 1 claims and sends
    const worker2 = new RideBackgroundWorkers({
      rideService: (h as unknown as { rideModule?: never }).rideModule as never,
      pushService: h.pushService,
      logger: createLogger('silent'),
      dispatchSweepIntervalMs: 5000,
      outboxSweepIntervalMs: 5000,
      outboxMaxAttempts: 5,
      outboxRetryBaseDelayMs: 1000,
      outboxLockTtlMs: 30000,
    });
    const [w1, w2] = await Promise.all([
      h.workers.runPushSweepOnce(),
      worker2.runPushSweepOnce(),
    ]);
    assert.equal(w1.claimed + w2.claimed, 1);
    assert.equal(w1.sent + w2.sent, 1);

    const updatedCampaign = h.pushRepo.campaigns.get(campJson.id);
    assert.equal(updatedCampaign?.status, 'sent');
    assert.equal(updatedCampaign?.deliverySummary?.failureCount, 0);
    assert.equal(updatedCampaign?.deliverySummary?.successCount, 1);

    // Customer booking ride with no nearby drivers receives no_driver_available push
    const createNoDriverRes = await fetch(`${h.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userA.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: {
          placeName: 'Point X',
          address: 'X Rd',
          latitude: 18.1861,
          longitude: 76.0419,
        },
        destination: {
          placeName: 'Point Y',
          address: 'Y Rd',
          latitude: 18.1912,
          longitude: 76.0485,
        },
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(createNoDriverRes.status, 201);
    const noDriverRideId = ((await createNoDriverRes.json()) as { ride: { id: string } }).ride.id;
    assert.ok(
      h.injectableGateway.sentMessages.some(
        (m) =>
          m.token === newTok &&
          m.data.rideId === noDriverRideId &&
          m.title === 'No Drivers Available Nearby',
      ),
    );
  } finally {
    await h.close();
  }
});

