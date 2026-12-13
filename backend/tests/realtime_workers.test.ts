import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import test from 'node:test';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import { type EnvConfig, parseEnvConfig } from '../src/config/env';
import { createLogger } from '../src/logs/logger';
import { createAuthMiddleware } from '../src/middleware/authMiddleware';
import { AuthService } from '../src/modules/auth/auth.service';
import { hashPassword } from '../src/modules/auth/cryptoService';
import {
  type AuthRepository,
  type CreateSessionInput,
} from '../src/modules/auth/auth.repository';
import {
  type AppLanguage,
  type AuthSessionRecord,
  type InternalAuthUser,
} from '../src/modules/auth/auth.types';
import { JwtService } from '../src/modules/auth/jwtService';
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
import { DriverService } from '../src/modules/drivers/driver.service';
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import { type PrivateStorageProvider } from '../src/storage/privateStorage';
import {
  type AdminAlertNotifier,
  type ProfileRideBridge,
} from '../src/modules/rides/profileBridge';
import {
  type CreateRideInput,
  type DispatchDriverSnapshot,
  type RideRepository,
} from '../src/modules/rides/ride.repository';
import {
  type RideAssignmentRecord,
  type RideCancellationRecord,
  type RideCompletionOutboxRecord,
  type RideDispatchBatchRecord,
  type RideRecord,
  type SuspiciousCancellationAlert,
} from '../src/modules/rides/ride.types';
import { RideService } from '../src/modules/rides/ride.service';
import { RideRedisStore } from '../src/modules/rides/rideRedisStore';
import {
  createRealtimeAdapterProvider,
  inspectRealtimeAdapterCapability,
  UPSTASH_REST_PUBSUB_LIMITATION,
} from '../src/realtime/redisAdapter';
import { SocketEventNames } from '../src/realtime/socketEvents';
import {
  DharRideSocketServer,
  SocketRealtimeRideNotifier,
} from '../src/realtime/socketServer';
import { type RedisDispatchCommandClient } from '../src/redis/redisClient';
import { AppError } from '../src/utils/appError';
import { RideBackgroundWorkers } from '../src/workers/rideWorkers';

class InMemoryRedis implements RedisDispatchCommandClient {
  private readonly kv = new Map<string, { value: string; expiresAtMs?: number }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAtMs?: number }>();
  public nowOffsetMs = 0;

  private now(): number {
    return Date.now() + this.nowOffsetMs;
  }

  private getKv(key: string) {
    const e = this.kv.get(key);
    if (!e) return undefined;
    if (e.expiresAtMs !== undefined && this.now() >= e.expiresAtMs) {
      this.kv.delete(key);
      return undefined;
    }
    return e;
  }

  private getSet(key: string) {
    const e = this.sets.get(key);
    if (!e) return undefined;
    if (e.expiresAtMs !== undefined && this.now() >= e.expiresAtMs) {
      this.sets.delete(key);
      return undefined;
    }
    return e;
  }

  public async ping(): Promise<string> {
    return 'PONG';
  }

  public async get<TData = string>(key: string): Promise<TData | null> {
    const e = this.getKv(key);
    return e ? (e.value as unknown as TData) : null;
  }

  public async mget<TData = string>(...keys: string[]): Promise<Array<TData | null>> {
    return keys.map((k) => {
      const e = this.getKv(k);
      return e ? (e.value as unknown as TData) : null;
    });
  }

  public async set(key: string, value: string, options?: { ex?: number }) {
    this.kv.set(key, {
      value,
      expiresAtMs: options?.ex ? this.now() + options.ex * 1000 : undefined,
    });
    return 'OK';
  }

  public async del(...keys: string[]): Promise<number> {
    let n = 0;
    for (const k of keys) {
      if (this.kv.delete(k)) n++;
      if (this.sets.delete(k)) n++;
    }
    return n;
  }

  public async incr(key: string): Promise<number> {
    const e = this.getKv(key);
    const next = (e ? Number(e.value) : 0) + 1;
    this.kv.set(key, { value: String(next), expiresAtMs: e?.expiresAtMs });
    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const e = this.getKv(key);
    if (e) {
      e.expiresAtMs = this.now() + seconds * 1000;
      return 1;
    }
    return 0;
  }

  public async ttl(key: string): Promise<number> {
    const e = this.getKv(key);
    if (!e || e.expiresAtMs === undefined) return -1;
    return Math.max(0, Math.ceil((e.expiresAtMs - this.now()) / 1000));
  }

  public async sadd(key: string, ...members: string[]): Promise<number> {
    let entry = this.getSet(key);
    if (!entry) {
      entry = { members: new Set<string>() };
      this.sets.set(key, entry);
    }
    let added = 0;
    for (const m of members) {
      if (!entry.members.has(m)) {
        entry.members.add(m);
        added++;
      }
    }
    return added;
  }

  public async srem(key: string, ...members: string[]): Promise<number> {
    const entry = this.getSet(key);
    if (!entry) return 0;
    let removed = 0;
    for (const m of members) {
      if (entry.members.delete(m)) removed++;
    }
    return removed;
  }

  public async smembers(key: string): Promise<string[]> {
    const entry = this.getSet(key);
    return entry ? Array.from(entry.members) : [];
  }
}

class MemoryAuthRepo implements AuthRepository {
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

  public async findAdminByIdentifier() {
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

  public async registerKnownDevice() {}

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

  public async rotateSessionTokenIfMatch() {
    return false;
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

  public async updateSessionAdminTwoFactor(sessionId: string, stepUpAt: Date) {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.amr = ['pwd', 'otp'];
      s.stepUpAt = stepUpAt;
    }
  }

  public async upgradeUserRoleToDriver(userId: string) {
    const u = this.users.get(userId);
    if (u) u.role = 'driver';
  }
}

class MemoryDriverRepo implements DriverRepository {
  public readonly drivers = new Map<string, DriverProfileRecord>();

  public seedDriver(driver: DriverProfileRecord): void {
    this.drivers.set(driver.id, { ...driver });
  }

  public async registerDriver() {
    throw new Error('Unused in test');
  }

  public async findDriverByUserId(userId: string) {
    for (const d of this.drivers.values()) {
      if (d.userId === userId) return { ...d };
    }
    return null;
  }

  public async findDriverById(driverId: string) {
    const d = this.drivers.get(driverId);
    return d ? { ...d } : null;
  }

  public async listDrivers() {
    return Array.from(this.drivers.values());
  }

  public async updateDisplayName() {
    throw new Error('Unused in test');
  }

  public async updateAvailability(driverId: string, availability: DriverAvailability) {
    const d = this.drivers.get(driverId);
    if (!d) throw new AppError('Driver not found', 404, 'DRIVER_NOT_FOUND');
    d.availability = availability;
    return { ...d };
  }

  public async findDocumentsByDriverId(): Promise<DriverKycDocumentsRecord | null> {
    return null;
  }

  public async upsertDocumentSlot(params: {
    driverId: string;
    userId: string;
    meta: StoredKycDocumentMeta;
  }): Promise<DriverKycDocumentsRecord> {
    throw new Error(`Unused: ${params.driverId}`);
  }

  public async markKycResubmitted(): Promise<DriverProfileRecord> {
    throw new Error('Unused in test');
  }

  public async approveDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused in test');
  }

  public async rejectDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused in test');
  }

  public async suspendDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused in test');
  }

  public async reactivateDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused in test');
  }

  public async recordAuditLog(_params: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    documentSlot?: KycDocumentSlot;
    reason?: string;
    requestId?: string;
  }) {}

  public async getAuditLogsByDriverId(): Promise<KycAuditLogRecord[]> {
    return [];
  }
}

class MemoryProfileBridge implements ProfileRideBridge {
  private readonly authRepo: MemoryAuthRepo;
  private readonly driverRepo: MemoryDriverRepo;
  private readonly appliedLedger = new Set<string>();
  public failNextCounterSync = false;

  constructor(authRepo: MemoryAuthRepo, driverRepo: MemoryDriverRepo) {
    this.authRepo = authRepo;
    this.driverRepo = driverRepo;
  }

  public async filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]> {
    const result: DispatchDriverSnapshot[] = [];
    for (const id of driverIds) {
      const d = this.driverRepo.drivers.get(id);
      const u = d ? this.authRepo.users.get(d.userId) : undefined;
      if (
        d &&
        u &&
        !u.isSuspended &&
        !d.isSuspended &&
        d.verificationStatus === 'approved' &&
        d.availability === 'online'
      ) {
        result.push({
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
    return result;
  }

  public async incrementLifetimeCounters(params: {
    rideId: string;
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void> {
    if (this.failNextCounterSync) {
      this.failNextCounterSync = false;
      throw new AppError('Profile DB transient timeout', 503, 'DATABASE_UNAVAILABLE');
    }

    const customerKey = `${params.rideId}:customer:${params.customerUserId}`;
    if (!this.appliedLedger.has(customerKey)) {
      this.appliedLedger.add(customerKey);
      const u = this.authRepo.users.get(params.customerUserId);
      if (u) u.totalRides += 1;
    }

    const driverUserKey = `${params.rideId}:driver_user:${params.driverUserId}`;
    if (!this.appliedLedger.has(driverUserKey)) {
      this.appliedLedger.add(driverUserKey);
      const u = this.authRepo.users.get(params.driverUserId);
      if (u) u.totalRides += 1;
    }

    const driverProfileKey = `${params.rideId}:driver_profile:${params.driverId}`;
    if (!this.appliedLedger.has(driverProfileKey)) {
      this.appliedLedger.add(driverProfileKey);
      const d = this.driverRepo.drivers.get(params.driverId);
      if (d) {
        d.totalRides += 1;
        d.totalEarnings += Math.max(0, params.finalFare);
      }
    }
  }
}

class MemoryRideRepo implements RideRepository {
  public readonly rides = new Map<string, RideRecord>();
  public readonly batches = new Map<string, RideDispatchBatchRecord>();
  public readonly assignments = new Map<string, RideAssignmentRecord>();
  public readonly cancellations: RideCancellationRecord[] = [];
  public readonly outboxes = new Map<string, RideCompletionOutboxRecord>();
  public readonly alerts: SuspiciousCancellationAlert[] = [];
  public nowOffsetMs = 0;

  private now(): Date {
    return new Date(Date.now() + this.nowOffsetMs);
  }

  public async createRide(input: CreateRideInput): Promise<RideRecord> {
    const id = `ride_${crypto.randomUUID()}`;
    const nowIso = this.now().toISOString();
    const record: RideRecord = {
      id,
      rideCode: `RIDE-${crypto.randomInt(1000, 9999)}`,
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
      archiveAfter: new Date(this.now().getTime() + 86_400_000).toISOString(),
      expiresAt: new Date(this.now().getTime() + 172_800_000).toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.rides.set(id, record);
    return { ...record };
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
      if (r.customerUserId === customerUserId && r.createIdempotencyKey === key) {
        return { ...r };
      }
    }
    return null;
  }

  public async findActiveRideForCustomer(customerUserId: string) {
    for (const r of this.rides.values()) {
      if (
        r.customerUserId === customerUserId &&
        [
          'searching',
          'driver_assigned',
          'driver_arriving',
          'driver_arrived',
          'in_progress',
        ].includes(r.status)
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
        [
          'driver_assigned',
          'driver_arriving',
          'driver_arrived',
          'in_progress',
        ].includes(r.status)
      ) {
        return { ...r };
      }
    }
    return null;
  }

  public async findBusyDriverUserIds(driverUserIds: string[]) {
    const targets = new Set(driverUserIds);
    const busy = new Set<string>();
    for (const r of this.rides.values()) {
      if (
        r.driverUserId &&
        targets.has(r.driverUserId) &&
        [
          'driver_assigned',
          'driver_arriving',
          'driver_arrived',
          'in_progress',
        ].includes(r.status)
      ) {
        busy.add(r.driverUserId);
      }
    }
    return Array.from(busy);
  }

  public async listRidesForParticipant() {
    return [];
  }

  public async findRidesByIds(rideIds: string[]) {
    return rideIds
      .map((id) => this.rides.get(id))
      .filter((r): r is RideRecord => Boolean(r))
      .map((r) => ({ ...r }));
  }

  public async createDispatchBatch(params: {
    rideId: string;
    batchNumber: number;
    driverIds: string[];
    driverUserIds: string[];
    dispatchedAt: Date;
    expiresAt: Date;
  }): Promise<RideDispatchBatchRecord> {
    const existing = await this.findActiveBatchForRide(params.rideId);
    if (existing) return existing;
    const b: RideDispatchBatchRecord = {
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
    this.batches.set(b.id, b);
    const ride = this.rides.get(params.rideId);
    if (ride && ride.status === 'searching') {
      ride.activeBatchId = b.id;
      ride.activeBatchNumber = params.batchNumber;
      ride.attemptedDriverIds = Array.from(
        new Set([...ride.attemptedDriverIds, ...params.driverIds]),
      );
    }
    return { ...b };
  }

  public async findBatchById(batchId: string) {
    const b = this.batches.get(batchId);
    return b ? { ...b } : null;
  }

  public async findActiveBatchForRide(rideId: string) {
    for (const b of this.batches.values()) {
      if (b.rideId === rideId && b.status === 'active') return { ...b };
    }
    return null;
  }

  public async findExpiredActiveBatchRideIds(now: Date, limit: number) {
    return Array.from(
      new Set(
        Array.from(this.batches.values())
          .filter(
            (b) =>
              b.status === 'active' &&
              new Date(b.expiresAt).getTime() <= now.getTime(),
          )
          .slice(0, limit)
          .map((b) => b.rideId),
      ),
    );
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

  public async recordDriverDeclineOnActiveBatch(params: {
    rideId: string;
    driverId: string;
  }) {
    for (const b of this.batches.values()) {
      if (
        b.rideId === params.rideId &&
        b.status === 'active' &&
        b.driverIds.includes(params.driverId)
      ) {
        if (!b.declinedDriverIds.includes(params.driverId)) {
          b.declinedDriverIds.push(params.driverId);
        }
        return { ...b };
      }
    }
    return null;
  }

  public async markRideNoDriverAvailable(params: { rideId: string }) {
    const r = this.rides.get(params.rideId);
    if (!r || r.status !== 'searching') return null;
    r.status = 'no_driver_available';
    r.activeBatchId = undefined;
    return { ...r };
  }

  public async acceptRideAtomically(params: {
    rideId: string;
    batchId: string;
    driver: DispatchDriverSnapshot;
    agreedFare: number;
    acceptedAt: Date;
  }): Promise<RideRecord> {
    const b = this.batches.get(params.batchId);
    if (
      !b ||
      b.status !== 'active' ||
      !b.driverIds.includes(params.driver.driverId) ||
      params.acceptedAt.getTime() >= new Date(b.expiresAt).getTime()
    ) {
      throw new AppError('Dispatch expired', 409, 'DISPATCH_BATCH_EXPIRED');
    }
    if (this.assignments.has(params.rideId)) {
      throw new AppError('Already assigned', 409, 'RIDE_ALREADY_ASSIGNED');
    }
    const r = this.rides.get(params.rideId);
    if (!r || r.status !== 'searching') {
      throw new AppError('Unavailable', 409, 'RIDE_ALREADY_ASSIGNED');
    }
    b.status = 'accepted';
    b.acceptedDriverId = params.driver.driverId;
    this.assignments.set(r.id, {
      id: `asg_${crypto.randomUUID()}`,
      rideId: r.id,
      driverId: params.driver.driverId,
      driverUserId: params.driver.userId,
      batchId: b.id,
      agreedFare: params.agreedFare,
      assignedAt: params.acceptedAt.toISOString(),
    });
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
    r.activeBatchId = undefined;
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
    if (r.status !== 'driver_assigned' && r.status !== 'driver_arriving') return null;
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
    if (
      !r ||
      r.driverUserId !== params.driverUserId ||
      r.status !== 'driver_arrived' ||
      r.arrivalCodeVerified
    ) {
      return null;
    }
    r.arrivalCodeVerified = true;
    r.arrivalCodeVerifiedAt = params.verifiedAt.toISOString();
    r.arrivalCodeHash = undefined;
    return { ...r };
  }

  public async startRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    startedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (
      !r ||
      r.driverUserId !== params.driverUserId ||
      r.status !== 'driver_arrived' ||
      !r.arrivalCodeVerified
    ) {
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
    if (!r || r.driverUserId !== params.driverUserId || r.status !== 'in_progress') {
      return null;
    }
    r.status = 'completed';
    r.completedAt = params.completedAt.toISOString();
    if (!this.outboxes.has(r.id)) {
      const iso = params.completedAt.toISOString();
      this.outboxes.set(r.id, {
        id: `obx_${crypto.randomUUID()}`,
        rideId: r.id,
        customerUserId: r.customerUserId,
        driverId: r.driverId ?? '',
        driverUserId: r.driverUserId ?? params.driverUserId,
        finalFare: r.finalFare ?? r.suggestedFare,
        status: 'pending',
        attempts: 0,
        createdAt: iso,
        updatedAt: iso,
      });
    }
    return { ...r };
  }

  public async findCompletionOutboxByRideId(rideId: string) {
    const o = this.outboxes.get(rideId);
    return o ? { ...o } : null;
  }

  public async claimPendingCompletionOutboxes(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<RideCompletionOutboxRecord[]> {
    const claimed: RideCompletionOutboxRecord[] = [];
    for (const o of this.outboxes.values()) {
      if (claimed.length >= params.limit) break;
      if (o.status !== 'pending' && o.status !== 'failed') continue;
      if (o.attempts >= params.maxAttempts) continue;
      if (o.lockedUntil && new Date(o.lockedUntil).getTime() > params.now.getTime()) {
        continue;
      }
      if (o.nextRetryAt && new Date(o.nextRetryAt).getTime() > params.now.getTime()) {
        continue;
      }
      o.lockedUntil = params.lockUntil.toISOString();
      o.lockedBy = params.workerId;
      claimed.push({ ...o });
    }
    return claimed;
  }

  public async markCompletionOutboxCompleted(rideId: string, syncedAt: Date) {
    const o = this.outboxes.get(rideId);
    if (o) {
      o.status = 'completed';
      o.syncedAt = syncedAt.toISOString();
      o.lastError = undefined;
      o.lockedUntil = undefined;
      o.lockedBy = undefined;
      o.nextRetryAt = undefined;
      o.attempts += 1;
    }
  }

  public async recordCompletionOutboxFailure(
    rideId: string,
    errorMessage: string,
    options?: { nextRetryAt?: Date; exhausted?: boolean },
  ) {
    const o = this.outboxes.get(rideId);
    if (o && o.status !== 'completed') {
      o.status = options?.exhausted ? 'exhausted' : 'failed';
      o.lastError = errorMessage;
      o.lockedUntil = undefined;
      o.lockedBy = undefined;
      if (options?.nextRetryAt) {
        o.nextRetryAt = options.nextRetryAt.toISOString();
      }
      o.attempts += 1;
    }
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
    const owns =
      params.actorRole === 'customer'
        ? r.customerUserId === params.actorUserId
        : r.driverUserId === params.actorUserId;
    if (!owns) return null;
    const prev = r.status;
    r.status = 'cancelled';
    r.previousStatusBeforeCancel = prev;
    r.cancelledByUserId = params.actorUserId;
    r.cancelledByRole = params.actorRole;
    r.cancelReason = params.reason;
    r.cancellationReasonCode = params.reasonCode;
    r.cancelledAt = params.cancelledAt.toISOString();
    r.activeBatchId = undefined;
    for (const b of this.batches.values()) {
      if (b.rideId === r.id && b.status === 'active') b.status = 'cancelled';
    }
    this.cancellations.push({
      id: `can_${this.cancellations.length + 1}`,
      rideId: r.id,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      previousStatus: prev,
      reasonCode: params.reasonCode,
      reason: params.reason,
      createdAt: params.cancelledAt.toISOString(),
    });
    return { ...r };
  }

  public async countRecentCancellations(actorUserId: string, sinceDate: Date) {
    return this.cancellations.filter(
      (c) =>
        c.actorUserId === actorUserId &&
        new Date(c.createdAt).getTime() >= sinceDate.getTime(),
    ).length;
  }

  public async saveAdminAlert(alert: SuspiciousCancellationAlert) {
    this.alerts.push(alert);
  }
}

class MemoryStorageProvider implements PrivateStorageProvider {
  public isConfigured() {
    return false;
  }
  public async putPrivateObject() {}
  public async deletePrivateObject() {}
  public async createSignedReadUrl() {
    throw new AppError('Unconfigured', 503, 'KYC_STORAGE_NOT_CONFIGURED');
  }
}

function makeEnv(): EnvConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    timezone: 'Asia/Kolkata',
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    corsAllowedOrigins: ['http://localhost:5173'],
    logLevel: 'silent',
    requestLoggingEnabled: false,
    jwtAccessSecret: 'phase5_access_secret_minimum_32_characters_len',
    jwtRefreshSecret: 'phase5_refresh_secret_minimum_32_characters_len',
    otpHashSecret: 'phase5_otp_hmac_secret_minimum_32_characters_len',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 2592000,
    otpTtlSeconds: 120,
    otpResendCooldownSeconds: 30,
    otpMaxAttempts: 5,
    adminStepUpTtlSeconds: 900,
    smsGatewayEnabled: false,
    cookieSecure: false,
    socketAdapterMode: 'single-instance',
    dispatchSweepIntervalMs: 2000,
    outboxSweepIntervalMs: 5000,
    outboxMaxAttempts: 4,
    outboxRetryBaseDelayMs: 5000,
    outboxLockTtlMs: 30000,
    locationBroadcastIntervalMs: 30000,
  };
}

async function createPhase5Harness() {
  const env = makeEnv();
  const logger = createLogger('silent');
  const redis = new InMemoryRedis();
  const authRepo = new MemoryAuthRepo();
  const driverRepo = new MemoryDriverRepo();
  const rideRepo = new MemoryRideRepo();
  const profileBridge = new MemoryProfileBridge(authRepo, driverRepo);

  let clockOffsetMs = 0;
  const nowProvider = () => {
    const v = Date.now() + clockOffsetMs;
    redis.nowOffsetMs = clockOffsetMs;
    rideRepo.nowOffsetMs = clockOffsetMs;
    return v;
  };
  const advanceTime = (ms: number) => {
    clockOffsetMs += ms;
    redis.nowOffsetMs = clockOffsetMs;
    rideRepo.nowOffsetMs = clockOffsetMs;
  };

  const jwtService = new JwtService({
    jwtAccessSecret: env.jwtAccessSecret,
    jwtRefreshSecret: env.jwtRefreshSecret,
    accessTokenTtlSeconds: env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
  });

  const authMiddleware = createAuthMiddleware({
    jwtService,
    authRepo,
    adminStepUpTtlSeconds: env.adminStepUpTtlSeconds,
  });

  const driverService = new DriverService({
    driverRepo,
    authRepo,
    otpStore: new RedisOtpStore({
      getRedisClient: () => redis,
      logger,
      nowProvider,
    }),
    storageProvider: new MemoryStorageProvider(),
    jwtService,
    logger,
    config: {
      maxFileSizeBytes: 5 * 1024 * 1024,
      signedUrlTtlSeconds: 120,
    },
  });

  const rideRedisStore = new RideRedisStore({
    getRedisClient: () => redis,
    logger,
    nowProvider,
  });
  const notifier = new SocketRealtimeRideNotifier(logger);
  const adminAlertNotifier: AdminAlertNotifier = {
    notifySuspiciousCancellations: async (alert) => {
      await rideRepo.saveAdminAlert(alert);
    },
  };

  const rideService = new RideService({
    rideRepo,
    rideRedisStore,
    profileBridge,
    driverService,
    adminAlertNotifier,
    realtimeNotifier: notifier,
    logger,
    config: {
      otpHashSecret: env.otpHashSecret,
      locationBroadcastIntervalMs: 30_000,
      nowProvider,
    },
  });

  const httpServer = http.createServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });

  const socketServer = new DharRideSocketServer({
    httpServer,
    corsAllowedOrigins: env.corsAllowedOrigins,
    authMiddleware,
    rideRepo,
    rideRedisStore,
    rideService,
    notifier,
    findDriverByUserId: (uid) => driverRepo.findDriverByUserId(uid),
    adapterProvider: createRealtimeAdapterProvider({
      mode: 'single-instance',
      upstashRestUrl: 'https://dharride.upstash.io',
      logger,
    }),
    logger,
    secretForArrivalCodeDecryption: env.otpHashSecret,
  });
  await socketServer.initialize();

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (httpServer.address() as AddressInfo).port;
  const socketUrl = `http://127.0.0.1:${port}`;

  const issueUserSocketToken = async (params: {
    userId: string;
    role: 'customer' | 'driver' | 'admin';
    name: string;
    phone: string;
    amr?: Array<'pwd' | 'otp'>;
    isSuspended?: boolean;
  }) => {
    authRepo.seedUser({
      id: params.userId,
      name: params.name,
      phone: params.phone,
      role: params.role,
      language: 'en',
      isSuspended: params.isSuspended ?? false,
      totalRides: 0,
      knownDeviceHashes: [],
      createdAt: new Date().toISOString(),
    });
    const sessionId = authRepo.generateSessionId();
    const familyId = crypto.randomUUID();
    const tokens = jwtService.issueSessionTokens({
      userId: params.userId,
      role: params.role,
      sessionId,
      familyId,
      amr: params.amr ?? ['otp'],
      stepUpAt: params.role === 'admin' ? new Date() : undefined,
    });
    await authRepo.createSession({
      sessionId,
      userId: params.userId,
      role: params.role,
      familyId,
      currentTokenIdHash: tokens.refreshJti,
      amr: params.amr ?? ['otp'],
      stepUpAt: params.role === 'admin' ? new Date() : undefined,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, sessionId };
  };

  const connectClient = async (token?: string): Promise<ClientSocket> => {
    return new Promise((resolve, reject) => {
      const client = createSocketClient(socketUrl, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
        timeout: 3000,
        auth: token ? { token } : undefined,
      });
      const timer = setTimeout(() => {
        client.close();
        reject(new Error(`Socket connect timed out to ${socketUrl}`));
      }, 3000);
      client.once('connect', () => {
        clearTimeout(timer);
        resolve(client);
      });
      client.once('connect_error', (err) => {
        clearTimeout(timer);
        client.close();
        reject(err);
      });
    });
  };

  const closeAll = async (clients: ClientSocket[]) => {
    for (const c of clients) {
      c.removeAllListeners();
      c.close();
    }
    httpServer.closeAllConnections?.();
    await socketServer.close();
    if (httpServer.listening) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  };

  return {
    env,
    logger,
    authRepo,
    driverRepo,
    rideRepo,
    profileBridge,
    rideRedisStore,
    rideService,
    socketServer,
    socketUrl,
    advanceTime,
    issueUserSocketToken,
    connectClient,
    closeAll,
  };
}

function waitForEvent<T = Record<string, unknown>>(
  socket: ClientSocket,
  eventName: string,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, listener);
      reject(new Error(`Timed out waiting for socket event ${eventName}`));
    }, timeoutMs);
    const listener = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(eventName, listener);
  });
}

function emitWithAck<T = Record<string, unknown>>(
  socket: ClientSocket,
  eventName: string,
  payload: unknown,
  timeoutMs = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ack on ${eventName}`));
    }, timeoutMs);
    socket.emit(eventName, payload, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

test('Redis Pub/Sub compatibility layer detects Upstash REST limitation and blocks unsafe multi-instance config', async () => {
  const report = inspectRealtimeAdapterCapability({
    mode: 'single-instance',
    upstashRestUrl: 'https://dhar-redis.upstash.io',
  });
  assert.equal(report.upstashRestConfigured, true);
  assert.equal(report.multiInstanceSupported, false);
  assert.ok(report.limitation.includes('HTTPS REST'));

  assert.throws(
    () =>
      parseEnvConfig(
        {
          NODE_ENV: 'development',
          SOCKET_ADAPTER_MODE: 'redis-pubsub',
        },
        { requireInfrastructure: false },
      ),
    /SOCKET_ADAPTER_MODE=redis-pubsub requires REDIS_PUBSUB_URL/,
  );

  assert.throws(
    () =>
      parseEnvConfig(
        {
          NODE_ENV: 'production',
          PROFILE_MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/p',
          RIDE_MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/r',
          UPSTASH_REDIS_REST_URL: 'https://dhar.upstash.io',
          UPSTASH_REDIS_REST_TOKEN: 'tok_123456',
          CORS_ALLOWED_ORIGINS: 'https://admin.dharride.in',
          JWT_ACCESS_SECRET: 'a_secret_key_that_is_over_32_characters_long_1',
          JWT_REFRESH_SECRET: 'b_secret_key_that_is_over_32_characters_long_2',
          OTP_HASH_SECRET: 'c_secret_key_that_is_over_32_characters_long_3',
          REDIS_PUBSUB_URL: 'redis://unencrypted.internal:6379',
        },
        { requireInfrastructure: true },
      ),
    /must use rediss:\/\//,
  );

  const logger = createLogger('silent');
  const unconfiguredMulti = createRealtimeAdapterProvider({
    mode: 'redis-pubsub',
    upstashRestUrl: 'https://dhar.upstash.io',
    logger,
  });
  await assert.rejects(
    async () => {
      await unconfiguredMulti.attachToServer(null as never);
    },
    (err: unknown) =>
      err instanceof AppError &&
      err.code === 'REALTIME_PUBSUB_NOT_CONFIGURED' &&
      err.message.includes(UPSTASH_REST_PUBSUB_LIMITATION),
  );
});

test('Socket.IO enforces JWT auth, Admin 2FA, suspension, session revocation, and strict room IDOR guards', async () => {
  const h = await createPhase5Harness();
  const clients: ClientSocket[] = [];

  try {
    // 1. Missing token rejected
    await assert.rejects(() => h.connectClient(), /Authentication required/);

    // 2. Refresh token cannot be used on Socket handshake
    const custTokens = await h.issueUserSocketToken({
      userId: 'usr_cust_auth_1',
      role: 'customer',
      name: 'Customer One',
      phone: '9800000001',
    });
    await assert.rejects(() => h.connectClient(custTokens.refreshToken));

    // 3. Admin without completed 2FA rejected
    const partialAdmin = await h.issueUserSocketToken({
      userId: 'usr_admin_no2fa',
      role: 'admin',
      name: 'Partial Admin',
      phone: '9999900001',
      amr: ['pwd'],
    });
    await assert.rejects(
      () => h.connectClient(partialAdmin.accessToken),
      /Mandatory Admin two-factor/,
    );

    // 4. Suspended account rejected
    const suspendedCust = await h.issueUserSocketToken({
      userId: 'usr_cust_susp',
      role: 'customer',
      name: 'Suspended',
      phone: '9800000002',
      isSuspended: true,
    });
    await assert.rejects(
      () => h.connectClient(suspendedCust.accessToken),
      /suspended/i,
    );

    // 5. Connect Customer 1, Customer 2, Driver 1, and 2FA Admin
    const cust2Tokens = await h.issueUserSocketToken({
      userId: 'usr_cust_auth_2',
      role: 'customer',
      name: 'Customer Two',
      phone: '9800000003',
    });
    const drvTokens = await h.issueUserSocketToken({
      userId: 'usr_drv_auth_1',
      role: 'driver',
      name: 'Driver One',
      phone: '9800000004',
    });
    h.driverRepo.seedDriver({
      id: 'drv_auth_1',
      userId: 'usr_drv_auth_1',
      name: 'Driver One',
      phone: '9800000004',
      autoNumber: 'MH25AB1111',
      verificationStatus: 'approved',
      availability: 'online',
      isSuspended: false,
      rating: 4.8,
      totalRides: 10,
      totalEarnings: 500,
      createdAt: new Date().toISOString(),
    });
    const adminTokens = await h.issueUserSocketToken({
      userId: 'usr_admin_full',
      role: 'admin',
      name: 'Full Admin',
      phone: '9999900002',
      amr: ['pwd', 'otp'],
    });

    const cust1Socket = await h.connectClient(custTokens.accessToken);
    const cust2Socket = await h.connectClient(cust2Tokens.accessToken);
    const drvSocket = await h.connectClient(drvTokens.accessToken);
    const adminSocket = await h.connectClient(adminTokens.accessToken);
    clients.push(cust1Socket, cust2Socket, drvSocket, adminSocket);

    const createdRide = await h.rideRepo.createRide({
      customerUserId: 'usr_cust_auth_1',
      customerName: 'Customer One',
      customerPhone: '9800000001',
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
      distanceKm: 1.5,
      passengerCount: 1,
      suggestedFare: 20,
      paymentMethod: 'cash',
    });

    // Customer 1 allowed to join own ride room; Customer 2 and unassigned Driver blocked
    const joinCust1 = await emitWithAck(cust1Socket, SocketEventNames.RIDE_JOIN, {
      rideId: createdRide.id,
    });
    assert.equal(joinCust1.ok, true);

    const joinCust2 = await emitWithAck(cust2Socket, SocketEventNames.RIDE_JOIN, {
      rideId: createdRide.id,
    });
    assert.equal(joinCust2.ok, false);
    assert.equal(joinCust2.code, 'FORBIDDEN');

    const joinUnassignedDriver = await emitWithAck(
      drvSocket,
      SocketEventNames.RIDE_JOIN,
      { rideId: createdRide.id },
    );
    assert.equal(joinUnassignedDriver.ok, false);
    assert.equal(joinUnassignedDriver.code, 'FORBIDDEN');

    // Non-driver cannot push driver:location
    const custPushLoc = await emitWithAck(
      cust1Socket,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.185, longitude: 76.041 },
    );
    assert.equal(custPushLoc.ok, false);
    assert.equal(custPushLoc.code, 'FORBIDDEN');

    // Verified 2FA Admin can join ride monitoring room
    const joinAdmin = await emitWithAck(adminSocket, SocketEventNames.RIDE_JOIN, {
      rideId: createdRide.id,
    });
    assert.equal(joinAdmin.ok, true);

    // Revoking Customer 2's session drops subsequent room/sync commands cleanly
    await h.authRepo.revokeSessionById(cust2Tokens.sessionId, 'logout');
    const syncAfterRevoke = await emitWithAck(
      cust2Socket,
      SocketEventNames.RIDE_SYNC,
      {},
    );
    assert.equal(syncAfterRevoke.ok, false);
    assert.equal(syncAfterRevoke.code, 'UNAUTHORIZED');
  } finally {
    await h.closeAll(clients);
  }
});

test('Real-time ride lifecycle emits authenticated events post-DB, isolates location broadcasts (30s/60s), and hides arrival code from Drivers', async () => {
  const h = await createPhase5Harness();
  const clients: ClientSocket[] = [];

  try {
    const custTokens = await h.issueUserSocketToken({
      userId: 'usr_cust_flow',
      role: 'customer',
      name: 'Aditya Customer',
      phone: '9800011111',
    });
    const otherCustTokens = await h.issueUserSocketToken({
      userId: 'usr_other_cust',
      role: 'customer',
      name: 'Other Customer',
      phone: '9800011112',
    });
    const adminTokens = await h.issueUserSocketToken({
      userId: 'usr_admin_flow',
      role: 'admin',
      name: 'Admin Ops',
      phone: '9999900010',
      amr: ['pwd', 'otp'],
    });

    // Seed 5 drivers in Batch 1 (4) + Batch 2 (1)
    const driverTokensMap = new Map<string, string>();
    const driverSockets = new Map<string, ClientSocket>();
    for (let i = 1; i <= 5; i++) {
      const uid = `usr_drv_${i}`;
      const did = `drv_${i}`;
      const phone = `980002220${i}`;
      const tok = await h.issueUserSocketToken({
        userId: uid,
        role: 'driver',
        name: `Driver ${i}`,
        phone,
      });
      driverTokensMap.set(uid, tok.accessToken);
      h.driverRepo.seedDriver({
        id: did,
        userId: uid,
        name: `Driver ${i}`,
        phone,
        autoNumber: `MH25AZ100${i}`,
        verificationStatus: 'approved',
        availability: 'online',
        isSuspended: false,
        rating: 4.9,
        totalRides: 5,
        totalEarnings: 150,
        upiId: `drv${i}@ybl`,
        createdAt: new Date().toISOString(),
      });
      // Place 4 closer and 1 slightly farther so Batch 1 takes drv_1..drv_4
      await h.rideRedisStore.updateDriverLocation({
        driverId: did,
        userId: uid,
        latitude: 18.185 + i * 0.0005,
        longitude: 76.041,
      });
      const ds = await h.connectClient(tok.accessToken);
      driverSockets.set(uid, ds);
      clients.push(ds);
    }

    const custSocket = await h.connectClient(custTokens.accessToken);
    const otherCustSocket = await h.connectClient(otherCustTokens.accessToken);
    const adminSocket = await h.connectClient(adminTokens.accessToken);
    clients.push(custSocket, otherCustSocket, adminSocket);

    let otherCustomerReceivedAnything = false;
    otherCustSocket.onAny(() => {
      otherCustomerReceivedAnything = true;
    });

    // Wait for Batch 1 requests on drv_1 & drv_2 and NOT on drv_5
    const drv1ReqPromise = waitForEvent<{ ride: { id: string }; batchNumber: number }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.RIDE_REQUEST,
    );
    const drv2ReqPromise = waitForEvent<{ ride: { id: string }; batchNumber: number }>(
      driverSockets.get('usr_drv_2')!,
      SocketEventNames.RIDE_REQUEST,
    );
    const custStatusPromise = waitForEvent<{ rideId: string; status: string; batchNumber: number }>(
      custSocket,
      SocketEventNames.RIDE_STATUS,
    );
    let drv5GotBatch1 = false;
    driverSockets.get('usr_drv_5')!.once(SocketEventNames.RIDE_REQUEST, () => {
      drv5GotBatch1 = true;
    });

    const created = await h.rideService.createRide({
      auth: {
        userId: 'usr_cust_flow',
        role: 'customer',
        sessionId: custTokens.sessionId,
        familyId: 'fam1',
        amr: ['otp'],
        user: {
          id: 'usr_cust_flow',
          name: 'Aditya Customer',
          phone: '9800011111',
          role: 'customer',
          language: 'en',
          isSuspended: false,
          totalRides: 0,
          createdAt: new Date().toISOString(),
        },
      },
      pickup: {
        placeName: 'Bus Stand',
        address: 'Dharashiv',
        latitude: 18.185,
        longitude: 76.041,
      },
      destination: {
        placeName: 'Railway Station',
        address: 'Dharashiv',
        latitude: 18.205,
        longitude: 76.061,
      },
      passengerCount: 1,
      paymentMethod: 'cash',
      ipAddress: '127.0.0.1',
    });

    const [drv1Req, drv2Req, custStatus] = await Promise.all([
      drv1ReqPromise,
      drv2ReqPromise,
      custStatusPromise,
    ]);
    assert.equal(drv1Req.ride.id, created.ride.id);
    assert.equal(drv1Req.batchNumber, 1);
    assert.equal(drv2Req.batchNumber, 1);
    assert.equal(custStatus.status, 'searching');
    assert.equal(custStatus.batchNumber, 1);
    assert.equal(drv5GotBatch1, false);

    // Join Customer to explicit ride room as well (Socket.IO deduplicates per socket cleanly)
    const custJoinRes = await emitWithAck(custSocket, SocketEventNames.RIDE_JOIN, {
      rideId: created.ride.id,
    });
    assert.equal(custJoinRes.ok, true);

    // Idle Driver 5 updating location does NOT broadcast to Customer
    const idleLocAck = await emitWithAck<{ ok: boolean; data: { broadcasted: boolean; broadcastReason: string } }>(
      driverSockets.get('usr_drv_5')!,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.187, longitude: 76.042 },
    );
    assert.equal(idleLocAck.ok, true);
    assert.equal(idleLocAck.data.broadcasted, false);
    assert.equal(idleLocAck.data.broadcastReason, 'no_active_ride');

    // Driver 1 accepts -> Customer receives ride:accepted, Driver 2 receives ride:request_expired
    const acceptedPromise = waitForEvent<{ rideId: string; driverId: string }>(
      custSocket,
      SocketEventNames.RIDE_ACCEPTED,
    );
    const expiredForDrv2Promise = waitForEvent<{ rideId: string; reason: string }>(
      driverSockets.get('usr_drv_2')!,
      SocketEventNames.RIDE_REQUEST_EXPIRED,
    );

    const drv1Auth = {
      userId: 'usr_drv_1',
      role: 'driver' as const,
      sessionId: 'sess_d1',
      familyId: 'fam_d1',
      amr: ['otp' as const],
      user: {
        id: 'usr_drv_1',
        name: 'Driver 1',
        phone: '9800022201',
        role: 'driver' as const,
        language: 'en' as const,
        isSuspended: false,
        totalRides: 5,
        createdAt: new Date().toISOString(),
      },
    };

    await h.rideService.acceptRide({
      auth: drv1Auth,
      rideId: created.ride.id,
    });

    const [acceptedEvt, drv2ExpiredEvt] = await Promise.all([
      acceptedPromise,
      expiredForDrv2Promise,
    ]);
    assert.equal(acceptedEvt.rideId, created.ride.id);
    assert.equal(acceptedEvt.driverId, 'drv_1');
    assert.equal(drv2ExpiredEvt.reason, 'accepted_by_other');

    // Stale >60s timestamp location rejected cleanly
    const staleAck = await emitWithAck<{ ok: boolean; code: string }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.DRIVER_LOCATION,
      {
        latitude: 18.186,
        longitude: 76.042,
        timestamp: new Date(Date.now() - 65_000).toISOString(),
      },
    );
    assert.equal(staleAck.ok, false);
    assert.equal(staleAck.code, 'STALE_LOCATION_REJECTED');

    // First active-ride location broadcast delivers ONLY to authorized Customer
    const loc1Promise = waitForEvent<{ rideId: string; driverId: string; latitude: number }>(
      custSocket,
      SocketEventNames.RIDE_DRIVER_LOCATION,
    );
    const loc1Ack = await emitWithAck<{ ok: boolean; data: { broadcasted: boolean } }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.1861, longitude: 76.0421 },
    );
    assert.equal(loc1Ack.ok, true);
    assert.equal(loc1Ack.data.broadcasted, true);
    const loc1Evt = await loc1Promise;
    assert.equal(loc1Evt.rideId, created.ride.id);
    assert.equal(loc1Evt.latitude, 18.1861);

    // Duplicate coordinate immediately skipped
    const dupAck = await emitWithAck<{ ok: boolean; data: { broadcasted: boolean; broadcastReason: string } }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.1861, longitude: 76.0421 },
    );
    assert.equal(dupAck.data.broadcasted, false);
    assert.equal(dupAck.data.broadcastReason, 'duplicate_coordinates');

    // Changed coordinate at +10s throttled under 30s policy
    h.advanceTime(10_000);
    const throttleAck = await emitWithAck<{ ok: boolean; data: { broadcasted: boolean; broadcastReason: string } }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.1881, longitude: 76.0431 },
    );
    assert.equal(throttleAck.data.broadcasted, false);
    assert.equal(throttleAck.data.broadcastReason, 'throttled_interval');

    // Moved coordinate at >=30s broadcasts cleanly
    h.advanceTime(25_000);
    const loc2Promise = waitForEvent<{ latitude: number }>(
      custSocket,
      SocketEventNames.RIDE_DRIVER_LOCATION,
    );
    const loc2Ack = await emitWithAck<{ ok: boolean; data: { broadcasted: boolean } }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.DRIVER_LOCATION,
      { latitude: 18.1895, longitude: 76.0445 },
    );
    assert.equal(loc2Ack.data.broadcasted, true);
    assert.equal((await loc2Promise).latitude, 18.1895);

    // Driver arrives -> Socket event contains status 'driverArrived' WITHOUT plaintext arrival code
    const arrivedEvtPromise = waitForEvent<Record<string, unknown>>(
      custSocket,
      SocketEventNames.RIDE_DRIVER_ARRIVED,
    );
    let drv1ReceivedArrivalBroadcast = false;
    driverSockets.get('usr_drv_1')!.once(SocketEventNames.RIDE_DRIVER_ARRIVED, () => {
      drv1ReceivedArrivalBroadcast = true;
    });

    await h.rideService.markDriverArrived({
      auth: drv1Auth,
      rideId: created.ride.id,
    });
    const arrivedEvt = await arrivedEvtPromise;
    assert.equal(arrivedEvt.status, 'driverArrived');
    assert.equal('arrivalVerificationCode' in arrivedEvt, false);
    assert.equal(drv1ReceivedArrivalBroadcast, false);

    // ride:sync returns decrypted code to Customer ONLY, never to Driver
    const custSync = await emitWithAck<{
      ok: boolean;
      data: { ride: { arrivalVerificationCode?: string }; driverLocation?: { latitude: number } };
    }>(custSocket, SocketEventNames.RIDE_SYNC, { rideId: created.ride.id });
    assert.equal(custSync.ok, true);
    const arrivalCode = custSync.data.ride.arrivalVerificationCode;
    assert.ok(arrivalCode && /^\d{4}$/.test(arrivalCode));
    assert.equal(custSync.data.driverLocation?.latitude, 18.1895);

    const drvSync = await emitWithAck<{
      ok: boolean;
      data: { ride: Record<string, unknown> };
    }>(driverSockets.get('usr_drv_1')!, SocketEventNames.RIDE_SYNC, {
      rideId: created.ride.id,
    });
    assert.equal(drvSync.ok, true);
    assert.equal('arrivalVerificationCode' in drvSync.data.ride, false);

    // Verify arrival -> Start -> Complete events emitted post-DB
    const verifiedPromise = waitForEvent<{ arrivalCodeVerified: boolean }>(
      custSocket,
      SocketEventNames.RIDE_ARRIVAL_VERIFIED,
    );
    await h.rideService.verifyArrivalCode({
      auth: drv1Auth,
      rideId: created.ride.id,
      code: arrivalCode,
    });
    assert.equal((await verifiedPromise).arrivalCodeVerified, true);

    const startedPromise = waitForEvent<{ rideId: string }>(
      custSocket,
      SocketEventNames.RIDE_STARTED,
    );
    await h.rideService.startRide({
      auth: drv1Auth,
      rideId: created.ride.id,
    });
    assert.equal((await startedPromise).rideId, created.ride.id);

    const completedCustPromise = waitForEvent<{ rideId: string; finalFare: number }>(
      custSocket,
      SocketEventNames.RIDE_COMPLETED,
    );
    const completedDrvPromise = waitForEvent<{ rideId: string }>(
      driverSockets.get('usr_drv_1')!,
      SocketEventNames.RIDE_COMPLETED,
    );
    await h.rideService.completeRide({
      auth: drv1Auth,
      rideId: created.ride.id,
    });
    assert.equal((await completedCustPromise).finalFare, created.ride.suggestedFare);
    assert.equal((await completedDrvPromise).rideId, created.ride.id);

    // Verify unrelated customer stayed completely isolated
    assert.equal(otherCustomerReceivedAnything, false);

    // Suspicious cancellation (>=3 cancellations) emits admin:alert ONLY to Admin room
    for (let c = 1; c <= 3; c++) {
      const r = await h.rideService.createRide({
        auth: {
          userId: 'usr_cust_flow',
          role: 'customer',
          sessionId: custTokens.sessionId,
          familyId: 'fam1',
          amr: ['otp'],
          user: {
            id: 'usr_cust_flow',
            name: 'Aditya Customer',
            phone: '9800011111',
            role: 'customer',
            language: 'en',
            isSuspended: false,
            totalRides: 0,
            createdAt: new Date().toISOString(),
          },
        },
        pickup: {
          placeName: 'Bus Stand',
          address: 'Dharashiv',
          latitude: 18.185,
          longitude: 76.041,
        },
        destination: {
          placeName: 'Market',
          address: 'Dharashiv',
          latitude: 18.19,
          longitude: 76.045,
        },
        passengerCount: 1,
        paymentMethod: 'cash',
        ipAddress: '127.0.0.1',
      });

      const alertPromise =
        c === 3
          ? waitForEvent<SuspiciousCancellationAlert>(
              adminSocket,
              SocketEventNames.ADMIN_ALERT,
            )
          : null;
      const cancelPromise = waitForEvent<{ cancelledByRole: string }>(
        custSocket,
        SocketEventNames.RIDE_CANCELLED,
      );

      await h.rideService.cancelRide({
        auth: {
          userId: 'usr_cust_flow',
          role: 'customer',
          sessionId: custTokens.sessionId,
          familyId: 'fam1',
          amr: ['otp'],
          user: {
            id: 'usr_cust_flow',
            name: 'Aditya Customer',
            phone: '9800011111',
            role: 'customer',
            language: 'en',
            isSuspended: false,
            totalRides: 0,
            createdAt: new Date().toISOString(),
          },
        },
        rideId: r.ride.id,
        reason: 'Plans changed',
      });
      await cancelPromise;
      if (alertPromise) {
        const adminAlert = await alertPromise;
        assert.equal(adminAlert.type, 'suspicious_cancellations');
        assert.equal(adminAlert.cancellationsInWindow, 3);
      }
    }
  } finally {
    await h.closeAll(clients);
  }
});

test('Background workers advance expired 15s batches automatically, retry completion outbox with backoff/restart recovery, and shut down cleanly', async () => {
  const h = await createPhase5Harness();
  const clients: ClientSocket[] = [];

  try {
    const custTokens = await h.issueUserSocketToken({
      userId: 'usr_cust_wrk',
      role: 'customer',
      name: 'Worker Customer',
      phone: '9800033301',
    });

    // Seed 5 nearby drivers (Batch 1 = 4 drivers, Batch 2 = 1 driver)
    const drvSockets: ClientSocket[] = [];
    for (let i = 1; i <= 5; i++) {
      const uid = `usr_drv_w_${i}`;
      const did = `drv_w_${i}`;
      const tok = await h.issueUserSocketToken({
        userId: uid,
        role: 'driver',
        name: `Worker Driver ${i}`,
        phone: `980003340${i}`,
      });
      h.driverRepo.seedDriver({
        id: did,
        userId: uid,
        name: `Worker Driver ${i}`,
        phone: `980003340${i}`,
        autoNumber: `MH25WK000${i}`,
        verificationStatus: 'approved',
        availability: 'online',
        isSuspended: false,
        rating: 4.8,
        totalRides: 0,
        totalEarnings: 0,
        createdAt: new Date().toISOString(),
      });
      await h.rideRedisStore.updateDriverLocation({
        driverId: did,
        userId: uid,
        latitude: 18.185 + i * 0.0005,
        longitude: 76.041,
      });
      const ds = await h.connectClient(tok.accessToken);
      drvSockets.push(ds);
      clients.push(ds);
    }

    const custSocket = await h.connectClient(custTokens.accessToken);
    clients.push(custSocket);

    const workersA = new RideBackgroundWorkers({
      rideService: h.rideService,
      logger: h.logger,
      dispatchSweepIntervalMs: 500,
      outboxSweepIntervalMs: 500,
      outboxMaxAttempts: 3,
      outboxRetryBaseDelayMs: 1000,
      outboxLockTtlMs: 10_000,
      workerId: 'worker-A',
    });
    const workersB = new RideBackgroundWorkers({
      rideService: h.rideService,
      logger: h.logger,
      dispatchSweepIntervalMs: 500,
      outboxSweepIntervalMs: 500,
      outboxMaxAttempts: 3,
      outboxRetryBaseDelayMs: 1000,
      outboxLockTtlMs: 10_000,
      workerId: 'worker-B',
    });

    const batch1StatusPromise = waitForEvent<{ batchNumber: number }>(
      custSocket,
      SocketEventNames.RIDE_STATUS,
    );
    await h.rideService.createRide({
      auth: {
        userId: 'usr_cust_wrk',
        role: 'customer',
        sessionId: custTokens.sessionId,
        familyId: 'fam_w',
        amr: ['otp'],
        user: {
          id: 'usr_cust_wrk',
          name: 'Worker Customer',
          phone: '9800033301',
          role: 'customer',
          language: 'en',
          isSuspended: false,
          totalRides: 0,
          createdAt: new Date().toISOString(),
        },
      },
      pickup: {
        placeName: 'Bus Stand',
        address: 'Dharashiv',
        latitude: 18.185,
        longitude: 76.041,
      },
      destination: {
        placeName: 'Hospital',
        address: 'Dharashiv',
        latitude: 18.195,
        longitude: 76.051,
      },
      passengerCount: 1,
      paymentMethod: 'cash',
      ipAddress: '127.0.0.1',
    });
    assert.equal((await batch1StatusPromise).batchNumber, 1);

    // Advance clock 16s past Batch 1 expiry; worker advances to Batch 2 automatically
    h.advanceTime(16_000);
    const batch2StatusPromise = waitForEvent<{ batchNumber: number; nextBatchDispatched: boolean }>(
      custSocket,
      SocketEventNames.RIDE_STATUS,
    );
    const [sweep1A, sweep1B] = await Promise.all([
      workersA.runDispatchSweepOnce(),
      workersB.runDispatchSweepOnce(),
    ]);
    assert.equal(sweep1A.advanced + sweep1B.advanced, 1);
    const batch2Status = await batch2StatusPromise;
    assert.equal(batch2Status.batchNumber, 2);
    assert.equal(batch2Status.nextBatchDispatched, true);

    // Advance clock 16s again past Batch 2 expiry; no drivers left -> no_driver_available
    h.advanceTime(16_000);
    const noDrvPromise = waitForEvent<{ status: string }>(
      custSocket,
      SocketEventNames.RIDE_STATUS,
    );
    const sweep2 = await workersA.runDispatchSweepOnce();
    assert.equal(sweep2.advanced, 1);
    assert.equal((await noDrvPromise).status, 'noDriverAvailable');

    // Outbox retry worker: defer outbox failure, test backoff, lock recovery on worker restart, and terminal exhaustion
    const rideSuccess = await h.rideRepo.createRide({
      customerUserId: 'usr_cust_wrk',
      customerName: 'Worker Customer',
      customerPhone: '9800033301',
      pickup: {
        placeName: 'A',
        address: 'Dharashiv',
        latitude: 18.185,
        longitude: 76.041,
      },
      destination: {
        placeName: 'B',
        address: 'Dharashiv',
        latitude: 18.195,
        longitude: 76.051,
      },
      distanceKm: 1.2,
      passengerCount: 1,
      suggestedFare: 45,
      paymentMethod: 'cash',
    });
    const batch = await h.rideRepo.createDispatchBatch({
      rideId: rideSuccess.id,
      batchNumber: 1,
      driverIds: ['drv_w_1'],
      driverUserIds: ['usr_drv_w_1'],
      dispatchedAt: new Date(Date.now()),
      expiresAt: new Date(Date.now() + 15_000),
    });
    await h.rideRepo.acceptRideAtomically({
      rideId: rideSuccess.id,
      batchId: batch.id,
      driver: {
        driverId: 'drv_w_1',
        userId: 'usr_drv_w_1',
        name: 'Worker Driver 1',
        phone: '9800033401',
        autoNumber: 'MH25WK0001',
        rating: 4.8,
      },
      agreedFare: 45,
      acceptedAt: new Date(),
    });
    await h.rideRepo.markDriverArrivedAtomically({
      rideId: rideSuccess.id,
      driverUserId: 'usr_drv_w_1',
      arrivalCodeHash: 'hash',
      arrivalCodeExpiresAt: new Date(Date.now() + 120_000),
      arrivedAt: new Date(),
    });
    await h.rideRepo.markArrivalCodeVerifiedAtomically({
      rideId: rideSuccess.id,
      driverUserId: 'usr_drv_w_1',
      verifiedAt: new Date(),
    });
    await h.rideRepo.startRideAtomically({
      rideId: rideSuccess.id,
      driverUserId: 'usr_drv_w_1',
      startedAt: new Date(),
    });
    await h.rideRepo.completeRideAtomically({
      rideId: rideSuccess.id,
      driverUserId: 'usr_drv_w_1',
      completedAt: new Date(),
    });

    // Inject transient Profile DB failure on attempt 1 -> worker sets failed + nextRetryAt (+1000ms)
    h.profileBridge.failNextCounterSync = true;
    const outboxRun1 = await workersA.runOutboxSweepOnce();
    assert.equal(outboxRun1.claimed, 1);
    assert.equal(outboxRun1.failed, 1);

    // Before backoff window elapses, workersB must NOT claim prematurely
    const tooEarlyRun = await workersB.runOutboxSweepOnce();
    assert.equal(tooEarlyRun.claimed, 0);

    // Simulate stale lock left by a crashed worker; advance past backoff + lock TTL
    const rawOutbox = h.rideRepo.outboxes.get(rideSuccess.id)!;
    rawOutbox.lockedUntil = new Date(Date.now() + 2000).toISOString();
    rawOutbox.lockedBy = 'crashed-worker';
    h.advanceTime(5000);

    // Restarted worker B reclaims expired lock and syncs Profile DB counters cleanly once
    const outboxRun2 = await workersB.runOutboxSweepOnce();
    assert.equal(outboxRun2.claimed, 1);
    assert.equal(outboxRun2.completed, 1);

    assert.equal(h.authRepo.users.get('usr_cust_wrk')?.totalRides, 1);
    assert.equal(h.driverRepo.drivers.get('drv_w_1')?.totalRides, 1);
    assert.equal(h.driverRepo.drivers.get('drv_w_1')?.totalEarnings, 45);

    // Re-running outbox sweep never double-increments completed row
    const outboxRun3 = await workersA.runOutboxSweepOnce();
    assert.equal(outboxRun3.claimed, 0);
    assert.equal(h.driverRepo.drivers.get('drv_w_1')?.totalRides, 1);

    // Exhausted outbox row stops after outboxMaxAttempts (3)
    const poisonRideId = `ride_poison_${crypto.randomUUID()}`;
    h.rideRepo.outboxes.set(poisonRideId, {
      id: `obx_poison`,
      rideId: poisonRideId,
      customerUserId: 'usr_cust_wrk',
      driverId: 'drv_w_1',
      driverUserId: 'usr_drv_w_1',
      finalFare: 20,
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    for (let attempt = 1; attempt <= 3; attempt++) {
      h.profileBridge.failNextCounterSync = true;
      h.advanceTime(20_000);
      await workersA.runOutboxSweepOnce();
    }
    const poisoned = h.rideRepo.outboxes.get(poisonRideId)!;
    assert.equal(poisoned.status, 'exhausted');
    assert.equal(poisoned.attempts, 3);
    h.advanceTime(60_000);
    assert.equal((await workersA.runOutboxSweepOnce()).claimed, 0);

    // Background interval start/stop shuts down cleanly
    workersA.start();
    workersB.start();
    await workersA.stop();
    await workersB.stop();
  } finally {
    await h.closeAll(clients);
  }
});

test('Phase 5.1 Audit: single active ride per Driver, Redis offline cleanup, immediate socket revocation, and resendAdminLoginOtp safety', async () => {
  const h = await createPhase5Harness();
  const clients: ClientSocket[] = [];

  try {
    // 1. Trust proxy defaults
    const prodEnv = parseEnvConfig(
      {
        NODE_ENV: 'production',
        PROFILE_MONGODB_URI: 'mongodb+srv://u:p@cluster.mongodb.net/p',
        RIDE_MONGODB_URI: 'mongodb+srv://u:p@cluster.mongodb.net/r',
        UPSTASH_REDIS_REST_URL: 'https://dhar.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'tok_123456',
        CORS_ALLOWED_ORIGINS: 'https://admin.dharride.in',
        JWT_ACCESS_SECRET: 'a_secret_key_that_is_over_32_characters_long_1',
        JWT_REFRESH_SECRET: 'b_secret_key_that_is_over_32_characters_long_2',
        OTP_HASH_SECRET: 'c_secret_key_that_is_over_32_characters_long_3',
      },
      { requireInfrastructure: true },
    );
    assert.equal(prodEnv.trustProxyHops, 1);

    // 2. Two customers + two drivers: Driver 1 accepts Ride 1 and must NOT receive or accept Ride 2
    const c1 = await h.issueUserSocketToken({
      userId: 'usr_c_audit_1',
      role: 'customer',
      name: 'Audit Cust 1',
      phone: '9800090001',
    });
    const c2 = await h.issueUserSocketToken({
      userId: 'usr_c_audit_2',
      role: 'customer',
      name: 'Audit Cust 2',
      phone: '9800090002',
    });
    const d1Tok = await h.issueUserSocketToken({
      userId: 'usr_d_audit_1',
      role: 'driver',
      name: 'Audit Driver 1',
      phone: '9800090011',
    });
    const d2Tok = await h.issueUserSocketToken({
      userId: 'usr_d_audit_2',
      role: 'driver',
      name: 'Audit Driver 2',
      phone: '9800090012',
    });

    h.driverRepo.seedDriver({
      id: 'drv_audit_1',
      userId: 'usr_d_audit_1',
      name: 'Audit Driver 1',
      phone: '9800090011',
      autoNumber: 'MH-25-AU-0001',
      verificationStatus: 'approved',
      availability: 'online',
      isSuspended: false,
      rating: 4.9,
      totalRides: 0,
      totalEarnings: 0,
      createdAt: new Date().toISOString(),
    });
    h.driverRepo.seedDriver({
      id: 'drv_audit_2',
      userId: 'usr_d_audit_2',
      name: 'Audit Driver 2',
      phone: '9800090012',
      autoNumber: 'MH-25-AU-0002',
      verificationStatus: 'approved',
      availability: 'online',
      isSuspended: false,
      rating: 4.9,
      totalRides: 0,
      totalEarnings: 0,
      createdAt: new Date().toISOString(),
    });

    await h.rideRedisStore.updateDriverLocation({
      driverId: 'drv_audit_1',
      userId: 'usr_d_audit_1',
      latitude: 18.185,
      longitude: 76.041,
    });
    await h.rideRedisStore.updateDriverLocation({
      driverId: 'drv_audit_2',
      userId: 'usr_d_audit_2',
      latitude: 18.1855,
      longitude: 76.0415,
    });

    const d1Auth = {
      userId: 'usr_d_audit_1',
      role: 'driver' as const,
      sessionId: d1Tok.sessionId,
      familyId: 'f1',
      amr: ['otp' as const],
      user: {
        id: 'usr_d_audit_1',
        name: 'Audit Driver 1',
        phone: '9800090011',
        role: 'driver' as const,
        language: 'en' as const,
        isSuspended: false,
        totalRides: 0,
        createdAt: new Date().toISOString(),
      },
    };
    const d2Auth = {
      userId: 'usr_d_audit_2',
      role: 'driver' as const,
      sessionId: d2Tok.sessionId,
      familyId: 'f2',
      amr: ['otp' as const],
      user: {
        id: 'usr_d_audit_2',
        name: 'Audit Driver 2',
        phone: '9800090012',
        role: 'driver' as const,
        language: 'en' as const,
        isSuspended: false,
        totalRides: 0,
        createdAt: new Date().toISOString(),
      },
    };

    const ride1 = await h.rideService.createRide({
      auth: {
        userId: 'usr_c_audit_1',
        role: 'customer',
        sessionId: c1.sessionId,
        familyId: 'fc1',
        amr: ['otp'],
        user: {
          id: 'usr_c_audit_1',
          name: 'Audit Cust 1',
          phone: '9800090001',
          role: 'customer',
          language: 'en',
          isSuspended: false,
          totalRides: 0,
          createdAt: new Date().toISOString(),
        },
      },
      pickup: { placeName: 'Bus Stand', address: 'Dharashiv', latitude: 18.185, longitude: 76.041 },
      destination: { placeName: 'Station', address: 'Dharashiv', latitude: 18.2, longitude: 76.05 },
      passengerCount: 1,
      paymentMethod: 'cash',
      ipAddress: '127.0.0.1',
    });

    await h.rideService.acceptRide({
      auth: d1Auth,
      rideId: ride1.ride.id,
    });

    // Ride 2 created while Driver 1 is busy on Ride 1 -> batch excludes drv_audit_1
    const ride2 = await h.rideService.createRide({
      auth: {
        userId: 'usr_c_audit_2',
        role: 'customer',
        sessionId: c2.sessionId,
        familyId: 'fc2',
        amr: ['otp'],
        user: {
          id: 'usr_c_audit_2',
          name: 'Audit Cust 2',
          phone: '9800090002',
          role: 'customer',
          language: 'en',
          isSuspended: false,
          totalRides: 0,
          createdAt: new Date().toISOString(),
        },
      },
      pickup: { placeName: 'Market', address: 'Dharashiv', latitude: 18.185, longitude: 76.041 },
      destination: { placeName: 'Temple', address: 'Dharashiv', latitude: 18.195, longitude: 76.048 },
      passengerCount: 1,
      paymentMethod: 'cash',
      ipAddress: '127.0.0.1',
    });

    const ride2Batch = await h.rideRepo.findActiveBatchForRide(ride2.ride.id);
    assert.ok(ride2Batch);
    assert.deepEqual(ride2Batch.driverIds, ['drv_audit_2']);

    // Busy Driver 1 gets no pending offers and cannot accept Ride 2
    const pendingForBusy = await h.rideService.getDriverPendingRequests({
      auth: d1Auth,
    });
    assert.equal(pendingForBusy.requests.length, 0);

    await assert.rejects(
      () => h.rideService.acceptRide({ auth: d1Auth, rideId: ride2.ride.id }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === 'DRIVER_ACTIVE_RIDE_EXISTS',
    );

    // Accept Ride 2 cleanly with idle Driver 2, then test offline cleanup + immediate socket revocation
    await h.rideService.acceptRide({ auth: d2Auth, rideId: ride2.ride.id });

    // Simulate server hook clearing Redis presence on offline toggle
    await h.rideRedisStore.setDriverOffline('drv_audit_2');
    assert.equal(await h.rideRedisStore.getDriverLocation('drv_audit_2'), null);

    // 3. Session invalidation disconnects live socket immediately
    const c1Socket = await h.connectClient(c1.accessToken);
    clients.push(c1Socket);
    const revokedEvtPromise = waitForEvent<{ reason: string }>(
      c1Socket,
      'auth:session_revoked',
    );
    const disconnectPromise = new Promise<void>((resolve) => {
      c1Socket.once('disconnect', () => resolve());
    });
    await h.socketServer.disconnectUser('usr_c_audit_1', 'logout_all_devices');
    assert.equal((await revokedEvtPromise).reason, 'logout_all_devices');
    await disconnectPromise;

    // 4. resendAdminLoginOtp checks SMS gateway failure & preserves challenge state safely
    const adminPasswordHash = await hashPassword('AuditStrongPass@123');
    const adminId = '507f1f77bcf86cd799439011';
    const localAuthRepo = h.authRepo;
    localAuthRepo.seedUser({
      id: adminId,
      name: 'Audit Admin',
      phone: '9999900099',
      email: 'audit-admin@dharride.in',
      role: 'admin',
      language: 'en',
      isSuspended: false,
      totalRides: 0,
      passwordHash: adminPasswordHash,
      knownDeviceHashes: [],
      createdAt: new Date().toISOString(),
    });
    localAuthRepo.findAdminByIdentifier = async () =>
      localAuthRepo.users.get(adminId) ?? null;

    let failSmsNext = false;
    const smsOtpCodes: string[] = [];
    const auditRedis = new InMemoryRedis();
    const auditAuthService = new AuthService({
      authRepo: localAuthRepo,
      otpStore: new RedisOtpStore({
        getRedisClient: () => auditRedis,
        logger: h.logger,
      }),
      smsGateway: {
        isConfigured: true,
        providerName: 'mock-test',
        sendOtp: async (input) => {
          if (failSmsNext) {
            return { accepted: false };
          }
          smsOtpCodes.push(input.otp);
          return { accepted: true };
        },
      },
      jwtService: new (await import('../src/modules/auth/jwtService')).JwtService({
        jwtAccessSecret: h.env.jwtAccessSecret,
        jwtRefreshSecret: h.env.jwtRefreshSecret,
        accessTokenTtlSeconds: h.env.accessTokenTtlSeconds,
        refreshTokenTtlSeconds: h.env.refreshTokenTtlSeconds,
      }),
      logger: h.logger,
      policy: {
        otpHashSecret: h.env.otpHashSecret,
        otpTtlSeconds: 120,
        otpResendCooldownSeconds: 0,
        otpMaxAttempts: 5,
        refreshTokenTtlSeconds: 3600,
        adminStepUpTtlSeconds: 900,
      },
    });

    const step1 = await auditAuthService.requestAdminLoginChallenge({
      identifier: 'audit-admin@dharride.in',
      password: 'AuditStrongPass@123',
      ipAddress: '127.0.0.1',
    });
    failSmsNext = true;
    await assert.rejects(
      () =>
        auditAuthService.resendAdminLoginOtp({
          challengeToken: step1.challengeToken,
          ipAddress: '127.0.0.1',
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 503 &&
        err.code === 'SERVICE_UNAVAILABLE',
    );
    // Original OTP from step1 was preserved cleanly and still verifies!
    const verifyOk = await auditAuthService.verifyAdminLoginOtp({
      challengeToken: step1.challengeToken,
      otp: smsOtpCodes[0],
    });
    assert.equal(verifyOk.admin.id, adminId);
  } finally {
    await h.closeAll(clients);
  }
});
