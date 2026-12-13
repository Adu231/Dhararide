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
  type RideLifecycleEventRecord,
  type RideRecord,
  type SuspiciousCancellationAlert,
} from '../src/modules/rides/ride.types';
import { RideRedisStore } from '../src/modules/rides/rideRedisStore';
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
    const cur = Number((await this.get<string>(key)) ?? '0');
    const next = cur + 1;
    await this.set(key, String(next));
    return next;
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
    const rem = Math.ceil((e.expiresAtMs - Date.now()) / 1000);
    return rem > 0 ? rem : -2;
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

class MemoryAuthRepo implements AuthRepository {
  public readonly users = new Map<string, InternalAuthUser>();
  public readonly sessions = new Map<string, AuthSessionRecord>();
  private driverRepo?: MemoryDriverRepo;

  public bindDriverRepo(driverRepo: MemoryDriverRepo) {
    this.driverRepo = driverRepo;
  }

  public generateSessionId() {
    return new Array(24).fill('0').join('').replace(/0/g, () => Math.floor(Math.random() * 16).toString(16));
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
    if (params.name !== undefined && u.role === 'driver' && this.driverRepo) {
      const drv = await this.driverRepo.findDriverByUserId(u.id);
      if (drv) drv.name = params.name.trim();
    }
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
  public async updateDriverAverageRating(driverId: string, averageRating: number) {
    const drv = this.driverRepo.drivers.get(driverId);
    if (drv) {
      drv.rating = Math.min(5, Math.max(1, Math.round(averageRating * 100) / 100));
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
    if (r.status !== 'searching') {
      throw new AppError('Ride already assigned', 409, 'RIDE_ALREADY_ASSIGNED');
    }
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
  public async submitRideRatingAtomically(params: {
    rideId: string;
    customerUserId: string;
    ratingId: string;
    ratingValue: number;
    reviewText?: string;
    ratedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (
      !r ||
      r.customerUserId !== params.customerUserId ||
      r.status !== 'completed' ||
      r.ratingGiven !== undefined
    ) {
      return null;
    }
    r.ratingId = params.ratingId;
    r.ratingGiven = params.ratingValue;
    r.ratingComment = params.reviewText;
    r.ratingCreatedAt = params.ratedAt.toISOString();
    r.reviewModerationStatus = 'visible';

    const rated = Array.from(this.rides.values()).filter(
      (item) =>
        item.driverId === r.driverId &&
        item.status === 'completed' &&
        typeof item.ratingGiven === 'number',
    );
    const avg =
      rated.reduce((sum, item) => sum + (item.ratingGiven ?? 0), 0) /
      Math.max(1, rated.length);

    return {
      ride: { ...r },
      averageRating: Math.round(avg * 100) / 100,
    };
  }
}

class MemoryMobileAppRepo implements MobileAppRepository {
  public readonly complaints: AdminComplaintDto[] = [];
  public readonly notifications: AppNotificationDto[] = [];
  public readonly settings = new Map<string, AppNotificationSettingsDto>();
  public appUpdateConfig: AdminAppUpdateConfigDto | null = null;
  private readonly rideRepo: MemoryRideRepo;

  constructor(rideRepo: MemoryRideRepo) {
    this.rideRepo = rideRepo;
  }

  public async verifyUserOwnsRide(rideRef: string, userId: string): Promise<string | null> {
    for (const r of this.rideRepo.rides.values()) {
      if (r.id === rideRef || r.rideCode === rideRef) {
        if (r.customerUserId !== userId && r.driverUserId !== userId) {
          throw new AppError(
            'You can only attach complaints to your own rides.',
            403,
            'FORBIDDEN',
          );
        }
        return r.id;
      }
    }
    return null;
  }

  public async createComplaint(params: {
    userId: string;
    userName: string;
    userRole: 'customer' | 'driver' | 'admin';
    rideId?: string;
    category: string;
    description: string;
    idempotencyKey?: string;
  }): Promise<{ complaint: AppComplaintDto; idempotentReplay: boolean }> {
    if (params.idempotencyKey) {
      const existing = this.complaints.find(
        (c) =>
          c.userId === params.userId &&
          (c as AdminComplaintDto & { idempotencyKey?: string }).idempotencyKey ===
            params.idempotencyKey,
      );
      if (existing) {
        return { complaint: existing, idempotentReplay: true };
      }
    }
    const now = new Date().toISOString();
    const record: AdminComplaintDto & { idempotencyKey?: string } = {
      id: `cmp_${crypto.randomUUID()}`,
      userId: params.userId,
      userName: params.userName,
      userRole: params.userRole,
      ...(params.rideId ? { rideId: params.rideId } : {}),
      category: params.category.trim(),
      description: params.description.trim(),
      status: 'open',
      createdAt: now,
      updatedAt: now,
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    };
    this.complaints.unshift(record);
    return {
      complaint: {
        id: record.id,
        userId: record.userId,
        userName: record.userName,
        userRole: record.userRole,
        ...(record.rideId ? { rideId: record.rideId } : {}),
        category: record.category,
        description: record.description,
        status: record.status,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
      idempotentReplay: false,
    };
  }

  public async listComplaintsForUser(params: {
    userId: string;
    page: number;
    limit: number;
  }): Promise<AppComplaintDto[]> {
    const start = (params.page - 1) * params.limit;
    return this.complaints
      .filter((c) => c.userId === params.userId)
      .slice(start, start + params.limit);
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
    const unreadCount = owned.filter((n) => !n.isRead).length;
    const filtered = owned.filter((n) => {
      if (params.category !== 'all' && n.category !== params.category) return false;
      if (params.unreadOnly && n.isRead) return false;
      return true;
    });
    const start = (params.page - 1) * params.limit;
    return {
      notifications: filtered.slice(start, start + params.limit),
      unreadCount,
    };
  }

  public async getUnreadNotificationCount(userId: string) {
    return this.notifications.filter((n) => n.targetUserId === userId && !n.isRead).length;
  }

  public async markNotificationRead(params: { notificationId: string; userId: string }) {
    const target = this.notifications.find((n) => n.id === params.notificationId);
    if (!target) return { notification: null, forbidden: false };
    if (target.targetUserId !== params.userId) return { notification: null, forbidden: true };
    target.isRead = true;
    return { notification: target, forbidden: false };
  }

  public async markAllNotificationsRead(userId: string) {
    let updated = 0;
    for (const n of this.notifications) {
      if (n.targetUserId === userId && !n.isRead) {
        n.isRead = true;
        updated++;
      }
    }
    return updated;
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
  ): Promise<AppNotificationSettingsDto> {
    const current = await this.getNotificationSettings(userId);
    const next: AppNotificationSettingsDto = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.settings.set(userId, next);
    return next;
  }

  public async getPublicAppUpdateConfig(): Promise<PublicAppUpdateConfigDto | null> {
    return this.appUpdateConfig;
  }
}

class MemoryAdminRepoBridge implements AdminRepository {
  private readonly appRepo: MemoryMobileAppRepo;
  constructor(appRepo: MemoryMobileAppRepo) {
    this.appRepo = appRepo;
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
      openComplaints: this.appRepo.complaints.filter((c) => c.status === 'open').length,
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
  public async toggleCustomerSuspension() {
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
    return this.appRepo.complaints;
  }
  public async findComplaintById(id: string) {
    return this.appRepo.complaints.find((c) => c.id === id) ?? null;
  }
  public async updateComplaint(params: {
    complaintId: string;
    status: ComplaintStatus;
    adminNotes?: string;
    adminUserId: string;
  }) {
    const c = this.appRepo.complaints.find((item) => item.id === params.complaintId);
    if (!c) throw new AppError('Not found', 404, 'COMPLAINT_NOT_FOUND');
    c.status = params.status;
    c.adminNotes = params.adminNotes;
    return c;
  }
  public async listNotifications(): Promise<AdminNotificationDto[]> {
    return this.appRepo.complaints
      .filter((c) => c.status === 'open')
      .map((c) => ({
        id: `complaint-${c.id}`,
        title: `New Complaint (${c.category})`,
        message: `${c.userName} reported an issue.`,
        category: 'complaint' as const,
        targetPage: 'support',
        createdAt: c.createdAt,
        isRead: false,
      }));
  }
  public async markNotificationRead() {
    return;
  }
  public async markAllNotificationsRead() {
    return;
  }
  public async getAppUpdateConfig() {
    return this.appRepo.appUpdateConfig;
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
    adminUserId: string;
  }) {
    this.appRepo.appUpdateConfig = {
      id: 'cfg_1',
      ...params,
      updatedBy: params.adminUserId,
      updatedAt: new Date().toISOString(),
    };
    return this.appRepo.appUpdateConfig;
  }
  public async listPushNotifications(): Promise<AdminPushNotificationDto[]> {
    return [];
  }
  public async savePushNotification(): Promise<AdminPushNotificationDto> {
    throw new AppError('Not used', 500, 'NOT_IMPLEMENTED');
  }
  public async deletePushNotification() {
    return false;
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
    apiPrefix: '/api/v1',
    apiBasePath: '/api',
    apiVersion: '1.0.0',
    trustProxyHops: 0,
    profileMongoUri: 'mongodb://unused-profile',
    rideMongoUri: 'mongodb://unused-ride',
    upstashRedisRestUrl: 'https://unused.upstash.io',
    upstashRedisRestToken: 'unused-token',
    corsAllowedOrigins: ['http://localhost:5173'],
    logLevel: 'error',
    requestLoggingEnabled: false,
    jwtAccessSecret: 'test-access-secret-minimum-32-characters-1234',
    jwtRefreshSecret: 'test-refresh-secret-minimum-32-characters-5678',
    jwtIssuer: 'dharride-api-test',
    jwtAudience: 'dharride-clients-test',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604800,
    otpHashSecret: 'test-otp-secret-minimum-32-characters-9012',
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    adminStepUpWindowSeconds: 900,
    r2AccountId: 'unused',
    r2AccessKeyId: 'unused',
    r2SecretAccessKey: 'unused',
    r2KycBucketName: 'dharride-kyc-private',
    r2SignedUrlTtlSeconds: 300,
    maxKycFileSizeBytes: 5 * 1024 * 1024,
    socketAdapterMode: 'memory',
    locationBroadcastIntervalMs: 30000,
  };
}

async function createPhase7Harness() {
  const env = createTestEnv();
  const logger = createLogger('error');
  const redis = new InMemoryRedis();
  const sms = new TestSmsGateway();
  const authRepo = new MemoryAuthRepo();
  const driverRepo = new MemoryDriverRepo(authRepo);
  authRepo.bindDriverRepo(driverRepo);
  const rideRepo = new MemoryRideRepo();
  const appRepo = new MemoryMobileAppRepo(rideRepo);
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

  const authModule = createAuthModule({ env, logger, authRepo, otpStore, smsGateway: sms });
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
  });
  const mobileAppModule = createMobileAppModule({
    repo: appRepo,
    rideRedisStore,
    authMiddleware: authModule.authMiddleware,
    logger,
  });
  const adminModule = createAdminPanelModule({
    adminRepo: new MemoryAdminRepoBridge(appRepo),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    logger,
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
    rideModule,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

async function loginCustomer(
  h: Awaited<ReturnType<typeof createPhase7Harness>>,
  phone: string,
  name: string,
) {
  const sendRes = await fetch(`${h.baseUrl}/api/v1/app/auth/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  assert.equal(sendRes.status, 200, `otp/send failed: ${await sendRes.clone().text()}`);
  const vRes = await fetch(`${h.baseUrl}/api/v1/app/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp: h.sms.lastOtp }),
  });
  assert.equal(vRes.status, 200, `otp/verify failed: ${await vRes.clone().text()}`);
  const vJson = (await vRes.json()) as { verifiedPhoneToken: string };
  const regRes = await fetch(`${h.baseUrl}/api/v1/app/auth/customer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      verifiedPhoneToken: vJson.verifiedPhoneToken,
      name,
      language: 'en',
    }),
  });
  assert.equal(regRes.status, 201, `customer/register failed: ${await regRes.clone().text()}`);
  return (await regRes.json()) as { user: PublicUserDto; accessToken: string };
}

test('PATCH /api/v1/app/auth/me updates only display name & language and syncs DriverProfile', async () => {
  const h = await createPhase7Harness();
  try {
    const cust = await loginCustomer(h, '9822011111', 'Amit Joshi');

    // Attempt to mutate phone/role is strictly blocked
    const forbiddenFieldRes = await fetch(`${h.baseUrl}/api/v1/app/auth/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Hacker', role: 'admin' }),
    });
    assert.equal(forbiddenFieldRes.status, 400);

    // Valid name + language update
    const okRes = await fetch(`${h.baseUrl}/api/v1/app/auth/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${cust.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Amit V. Joshi', language: 'mr' }),
    });
    assert.equal(okRes.status, 200);
    const updated = (await okRes.json()) as PublicUserDto;
    assert.equal(updated.name, 'Amit V. Joshi');
    assert.equal(updated.language, 'mr');
    assert.equal(updated.phone, '9822011111');
    assert.equal(updated.role, 'customer');

    // Register a driver and confirm PATCH /auth/me syncs DriverProfile.name
    const drvUser = await loginCustomer(h, '9822022222', 'Ramesh Shinde');
    const regDrvRes = await fetch(`${h.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${drvUser.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Ramesh Shinde',
        autoNumber: 'MH-25-AZ-4589',
        upiId: 'ramesh@ybl',
      }),
    });
    assert.equal(regDrvRes.status, 201);
    const regDrvJson = (await regDrvRes.json()) as { accessToken: string };
    const drvUpdateRes = await fetch(`${h.baseUrl}/api/v1/app/auth/me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${regDrvJson.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Ramesh S. Shinde' }),
    });
    assert.equal(drvUpdateRes.status, 200);
    const drv = await h.driverRepo.findDriverByUserId(drvUser.user.id);
    assert.equal(drv?.name, 'Ramesh S. Shinde');
  } finally {
    await h.close();
  }
});

test('Active ride sync, format=array history, server-authoritative rating + Driver average update, and persistent notifications', async () => {
  const h = await createPhase7Harness();
  try {
    const cust1 = await loginCustomer(h, '9822033331', 'Customer One');
    const cust2 = await loginCustomer(h, '9822033332', 'Customer Two');
    const drvAuth = await loginCustomer(h, '9422054321', 'Ramesh Shinde');

    // No active ride initially
    const emptyActive = await fetch(`${h.baseUrl}/api/v1/app/rides/active`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(emptyActive.status, 200);
    const emptyActiveJson = (await emptyActive.json()) as { ride: unknown };
    assert.equal(emptyActiveJson.ride, null);

    // Register, approve, go online & push driver location
    const drvRegRes = await fetch(`${h.baseUrl}/api/v1/app/drivers/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${drvAuth.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Ramesh Shinde',
        autoNumber: 'MH-25-AB-9988',
        upiId: 'ramesh@ybl',
      }),
    });
    const drvRegJson = (await drvRegRes.json()) as {
      driver: { id: string };
      accessToken: string;
    };
    const driverToken = drvRegJson.accessToken;
    await h.driverRepo.approveDriver({ driverId: drvRegJson.driver.id });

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

    // Customer creates ride
    const createRes = await fetch(`${h.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: {
          placeName: 'Dharashiv Bus Stand',
          address: 'Main Road, Dharashiv',
          latitude: 18.1861,
          longitude: 76.0419,
        },
        destination: {
          placeName: 'Civil Hospital',
          address: 'Hospital Chowk, Dharashiv',
          latitude: 18.1912,
          longitude: 76.0485,
        },
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as { ride: { id: string } };
    const rideId = createdJson.ride.id;

    // Rating before completion fails with 409 RIDE_NOT_COMPLETED
    const earlyRatingRes = await fetch(
      `${h.baseUrl}/api/v1/app/rides/${rideId}/rating`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cust1.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ratingValue: 5 }),
      },
    );
    assert.equal(earlyRatingRes.status, 409);

    // Driver accepts -> arrived -> verify code -> start -> complete
    const acceptRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/accept`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(acceptRes.status, 200);

    // Customer & Driver both see /rides/active
    const custActive1 = await fetch(`${h.baseUrl}/api/v1/app/rides/active`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(custActive1.status, 200);
    const custActive1Json = (await custActive1.json()) as {
      ride: { id: string; status: string };
    };
    assert.equal(custActive1Json.ride.id, rideId);
    assert.equal(custActive1Json.ride.status, 'driver_assigned');

    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/arrived`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });

    // Customer active ride exposes arrivalVerificationCode; Driver view does NOT
    const custArrivedRes = await fetch(`${h.baseUrl}/api/v1/app/rides/active`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    const custArrivedJson = (await custArrivedRes.json()) as {
      ride: { arrivalVerificationCode?: string };
    };
    assert.ok(/^\d{4}$/.test(custArrivedJson.ride.arrivalVerificationCode ?? ''));

    const drvArrivedRes = await fetch(`${h.baseUrl}/api/v1/app/rides/active`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    const drvArrivedJson = (await drvArrivedRes.json()) as {
      ride: { arrivalVerificationCode?: string };
    };
    assert.equal(drvArrivedJson.ride.arrivalVerificationCode, undefined);

    // Verify arrival code -> start -> complete
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/verify-arrival-code`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driverToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: custArrivedJson.ride.arrivalVerificationCode }),
    });
    await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    const completeRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    assert.equal(completeRes.status, 200);

    // Non-owner Customer cannot rate another Customer's ride (403)
    const idorRateRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/rating`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust2.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ratingValue: 1, reviewText: 'Fake' }),
    });
    assert.equal(idorRateRes.status, 403);

    // Invalid out-of-range score rejected
    const badScoreRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/rating`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ratingValue: 6 }),
    });
    assert.equal(badScoreRes.status, 400);

    // Valid rating submission succeeds (201) and updates Driver rating average
    const rateRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/rating`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ratingValue: 4, reviewText: 'Clean auto and polite driver.' }),
    });
    assert.equal(rateRes.status, 201);
    const rateJson = (await rateRes.json()) as {
      ratingId: string;
      ratingValue: number;
      reviewText: string;
      ride: { ratingGiven: number; ratingComment: string };
    };
    assert.equal(rateJson.ratingValue, 4);
    assert.equal(rateJson.reviewText, 'Clean auto and polite driver.');
    assert.equal(rateJson.ride.ratingGiven, 4);

    // Duplicate rating rejected (409)
    const dupRateRes = await fetch(`${h.baseUrl}/api/v1/app/rides/${rideId}/rating`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ratingValue: 5 }),
    });
    assert.equal(dupRateRes.status, 409);

    // Driver profile rating synced to 4.0 and visible on Driver ride view
    const drvMeRes = await fetch(`${h.baseUrl}/api/v1/app/drivers/me`, {
      headers: { Authorization: `Bearer ${driverToken}` },
    });
    const drvMeJson = (await drvMeRes.json()) as { rating: number };
    assert.equal(drvMeJson.rating, 4);

    // Array format support on GET /rides?format=array
    const arrRes = await fetch(`${h.baseUrl}/api/v1/app/rides?scope=active&format=array`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(arrRes.status, 200);
    const arrJson = (await arrRes.json()) as Array<{ id: string; ratingGiven?: number }>;
    assert.equal(Array.isArray(arrJson), true);
    assert.equal(arrJson[0]?.id, rideId);
    assert.equal(arrJson[0]?.ratingGiven, 4);

    // Persistent notifications recorded for Customer across ride lifecycle + read controls
    const notifRes = await fetch(`${h.baseUrl}/api/v1/app/notifications`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(notifRes.status, 200);
    const notifJson = (await notifRes.json()) as {
      notifications: AppNotificationDto[];
      unreadCount: number;
    };
    assert.ok(notifJson.notifications.length >= 4);
    assert.equal(notifJson.unreadCount, notifJson.notifications.length);
    const types = notifJson.notifications.map((n) => n.type);
    assert.ok(types.includes('driverAccepted'));
    assert.ok(types.includes('driverArrived'));
    assert.ok(types.includes('rideStarted'));
    assert.ok(types.includes('rideCompleted'));

    // Another user cannot mark Cust1 notification read (403)
    const firstNotifId = notifJson.notifications[0]!.id;
    const idorNotifRes = await fetch(
      `${h.baseUrl}/api/v1/app/notifications/${firstNotifId}/read`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${cust2.accessToken}` },
      },
    );
    assert.equal(idorNotifRes.status, 403);

    // Cust1 marks one read, checks unread-count, then marks all read
    const readOneRes = await fetch(
      `${h.baseUrl}/api/v1/app/notifications/${firstNotifId}/read`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${cust1.accessToken}` },
      },
    );
    assert.equal(readOneRes.status, 200);

    const unreadRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/unread-count`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    const unreadJson = (await unreadRes.json()) as { unreadCount: number };
    assert.equal(unreadJson.unreadCount, notifJson.notifications.length - 1);

    const readAllRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/read-all`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(readAllRes.status, 200);
    const unreadAfterAll = await fetch(
      `${h.baseUrl}/api/v1/app/notifications/unread-count`,
      { headers: { Authorization: `Bearer ${cust1.accessToken}` } },
    );
    const unreadAfterJson = (await unreadAfterAll.json()) as { unreadCount: number };
    assert.equal(unreadAfterJson.unreadCount, 0);

    // Array format on GET /notifications?format=array
    const notifArrRes = await fetch(`${h.baseUrl}/api/v1/app/notifications?format=array`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(Array.isArray(await notifArrRes.json()), true);
  } finally {
    await h.close();
  }
});

test('Complaints endpoints enforce ownership/idempotency, surface in Admin Panel, Notification Settings & App Update config work', async () => {
  const h = await createPhase7Harness();
  try {
    const cust1 = await loginCustomer(h, '9822044441', 'Sunita Pawar');
    const cust2 = await loginCustomer(h, '9822044442', 'Other User');

    // Create a ride for cust1 to reference
    const ride = await h.rideRepo.createRide({
      customerUserId: cust1.user.id,
      customerName: cust1.user.name,
      customerPhone: cust1.user.phone,
      pickup: { placeName: 'A', address: 'A Rd', latitude: 18.18, longitude: 76.04 },
      destination: { placeName: 'B', address: 'B Rd', latitude: 18.19, longitude: 76.05 },
      distanceKm: 1.5,
      passengerCount: 1,
      suggestedFare: 25,
      paymentMethod: 'cash',
    });

    // Other user cannot attach complaint to cust1's ride (403)
    const idorCmpRes = await fetch(`${h.baseUrl}/api/v1/app/complaints`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust2.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        rideId: ride.id,
        category: 'Fare Dispute',
        description: 'Driver asked for more than agreed.',
      }),
    });
    assert.equal(idorCmpRes.status, 403);

    // Client spoofing userRole/status/userId is ignored; server derives identity & forces status=open
    const submitRes = await fetch(`${h.baseUrl}/api/v1/app/complaints`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'cmp-idem-key-1234',
      },
      body: JSON.stringify({
        userId: 'spoofed-user',
        userRole: 'admin',
        status: 'resolved',
        rideId: ride.id,
        category: 'Behaviour Issue',
        description: 'Driver took a longer route without consent.',
      }),
    });
    assert.equal(submitRes.status, 201);
    const submitJson = (await submitRes.json()) as AppComplaintDto;
    assert.equal(submitJson.userId, cust1.user.id);
    assert.equal(submitJson.userRole, 'customer');
    assert.equal(submitJson.status, 'open');

    // Duplicate submission with same Idempotency-Key returns 200 without creating a 2nd record
    const dupRes = await fetch(`${h.baseUrl}/api/v1/app/complaints`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'cmp-idem-key-1234',
      },
      body: JSON.stringify({
        rideId: ride.id,
        category: 'Behaviour Issue',
        description: 'Driver took a longer route without consent.',
      }),
    });
    assert.equal(dupRes.status, 200);
    assert.equal(h.appRepo.complaints.length, 1);

    // GET /complaints returns only caller's complaints + format=array
    const myCmpArrRes = await fetch(`${h.baseUrl}/api/v1/app/complaints?format=array`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    assert.equal(myCmpArrRes.status, 200);
    const myCmpArr = (await myCmpArrRes.json()) as AppComplaintDto[];
    assert.equal(myCmpArr.length, 1);

    const cust2CmpRes = await fetch(`${h.baseUrl}/api/v1/app/complaints`, {
      headers: { Authorization: `Bearer ${cust2.accessToken}` },
    });
    const cust2CmpJson = (await cust2CmpRes.json()) as { complaints: AppComplaintDto[] };
    assert.equal(cust2CmpJson.complaints.length, 0);

    // Notification settings round-trip
    const putSettingsRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/settings`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ notificationSounds: false, promotionalAlerts: false }),
    });
    assert.equal(putSettingsRes.status, 200);
    const getSettingsRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/settings`, {
      headers: { Authorization: `Bearer ${cust1.accessToken}` },
    });
    const settingsJson = (await getSettingsRes.json()) as AppNotificationSettingsDto;
    assert.equal(settingsJson.notificationSounds, false);
    assert.equal(settingsJson.promotionalAlerts, false);
    assert.equal(settingsJson.rideUpdates, true);

    // FCM endpoints remain fail-closed 503 until Firebase gateway phase
    const fcmRes = await fetch(`${h.baseUrl}/api/v1/app/notifications/fcm/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cust1.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token: 'fcm_device_token_123456', platform: 'android' }),
    });
    assert.equal(fcmRes.status, 503);

    // Public app-update config returns safe disabled default before configuration
    const cfgRes = await fetch(`${h.baseUrl}/api/v1/app/config/app-update`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = (await cfgRes.json()) as PublicAppUpdateConfigDto;
    assert.equal(cfgJson.enabled, false);
  } finally {
    await h.close();
  }
});
