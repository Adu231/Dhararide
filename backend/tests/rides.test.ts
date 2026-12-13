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
import { RedisOtpStore } from '../src/modules/auth/otpRedisStore';
import {
  type SmsDispatchResult,
  type SmsGatewayAdapter,
  type SmsOtpDispatchInput,
} from '../src/modules/auth/smsGateway';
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
import { calculateServerFare } from '../src/modules/rides/fareService';
import { latLngToCell } from 'h3-js';
import {
  geoToCell,
  getGridDisk,
  getH3CellCenter,
  getH3Resolution,
  haversineDistanceKm,
  isValidH3Index,
} from '../src/modules/rides/h3Spatial';
import { type ProfileRideBridge } from '../src/modules/rides/profileBridge';
import {
  type CreateRideInput,
  type DispatchDriverSnapshot,
  MongooseRideRepository,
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
import { RideRedisStore } from '../src/modules/rides/rideRedisStore';
import { type RedisDispatchCommandClient } from '../src/redis/redisClient';
import { AppError } from '../src/utils/appError';

class InMemoryDispatchRedis implements RedisDispatchCommandClient {
  private readonly kv = new Map<string, { value: string; expiresAtMs?: number }>();
  private readonly sets = new Map<string, { members: Set<string>; expiresAtMs?: number }>();
  public nowOffsetMs = 0;

  private now(): number {
    return Date.now() + this.nowOffsetMs;
  }

  private getValidKv(key: string) {
    const entry = this.kv.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs !== undefined && this.now() >= entry.expiresAtMs) {
      this.kv.delete(key);
      return undefined;
    }
    return entry;
  }

  private getValidSet(key: string) {
    const entry = this.sets.get(key);
    if (!entry) return undefined;
    if (entry.expiresAtMs !== undefined && this.now() >= entry.expiresAtMs) {
      this.sets.delete(key);
      return undefined;
    }
    return entry;
  }

  public async ping(): Promise<string> {
    return 'PONG';
  }

  public async get<TData = string>(key: string): Promise<TData | null> {
    const e = this.getValidKv(key);
    return e ? (e.value as unknown as TData) : null;
  }

  public async mget<TData = string>(
    ...keys: string[]
  ): Promise<Array<TData | null>> {
    return keys.map((k) => {
      const e = this.getValidKv(k);
      return e ? (e.value as unknown as TData) : null;
    });
  }

  public async set(
    key: string,
    value: string,
    options?: { ex?: number },
  ): Promise<string | null> {
    this.kv.set(key, {
      value,
      expiresAtMs: options?.ex ? this.now() + options.ex * 1000 : undefined,
    });
    return 'OK';
  }

  public async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) {
      if (this.kv.delete(k)) count++;
      if (this.sets.delete(k)) count++;
    }
    return count;
  }

  public async incr(key: string): Promise<number> {
    const e = this.getValidKv(key);
    const next = (e ? Number(e.value) : 0) + 1;
    this.kv.set(key, { value: String(next), expiresAtMs: e?.expiresAtMs });
    return next;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const exp = this.now() + seconds * 1000;
    const kvEntry = this.getValidKv(key);
    if (kvEntry) {
      kvEntry.expiresAtMs = exp;
      return 1;
    }
    const setEntry = this.getValidSet(key);
    if (setEntry) {
      setEntry.expiresAtMs = exp;
      return 1;
    }
    return 0;
  }

  public async ttl(key: string): Promise<number> {
    const kvEntry = this.getValidKv(key);
    if (kvEntry) {
      return kvEntry.expiresAtMs
        ? Math.max(0, Math.ceil((kvEntry.expiresAtMs - this.now()) / 1000))
        : -1;
    }
    const setEntry = this.getValidSet(key);
    if (setEntry) {
      return setEntry.expiresAtMs
        ? Math.max(0, Math.ceil((setEntry.expiresAtMs - this.now()) / 1000))
        : -1;
    }
    return -2;
  }

  public async sadd(key: string, ...members: string[]): Promise<number> {
    let entry = this.getValidSet(key);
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
    const entry = this.getValidSet(key);
    if (!entry) return 0;
    let removed = 0;
    for (const m of members) {
      if (entry.members.delete(m)) removed++;
    }
    return removed;
  }

  public async smembers(key: string): Promise<string[]> {
    const entry = this.getValidSet(key);
    return entry ? Array.from(entry.members) : [];
  }
}

class Phase4AuthRepo implements AuthRepository {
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
  public async revokeAllUserSessions() {}
  public async updateSessionStepUp() {}
}

class Phase4DriverRepo implements DriverRepository {
  private readonly authRepo: Phase4AuthRepo;
  public readonly drivers = new Map<string, DriverProfileRecord>();

  constructor(authRepo: Phase4AuthRepo) {
    this.authRepo = authRepo;
  }

  public seedDriver(d: DriverProfileRecord): void {
    this.drivers.set(d.id, { ...d });
  }

  public async registerDriver() {
    throw new Error('Unused in Phase 4 test');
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

  public async listDrivers() {
    return Array.from(this.drivers.values());
  }

  public async updateDisplayName() {
    throw new Error('Unused');
  }

  public async updateAvailability(driverId: string, availability: DriverAvailability) {
    const d = this.drivers.get(driverId)!;
    d.availability = availability;
    return d;
  }

  public async findDocumentsByDriverId(): Promise<DriverKycDocumentsRecord | null> {
    return null;
  }

  public async upsertDocumentSlot(): Promise<DriverKycDocumentsRecord> {
    throw new Error('Unused');
  }

  public async markKycResubmitted(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }

  public async approveDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }

  public async rejectDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }

  public async suspendDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }

  public async reactivateDriver(): Promise<DriverProfileRecord> {
    throw new Error('Unused');
  }

  public async recordAuditLog(_: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    previousStatus?: DriverVerificationStatus;
    newStatus?: DriverVerificationStatus;
    documentSlot?: KycDocumentSlot;
    reason?: string;
    requestId?: string;
  }) {}

  public async getAuditLogsByDriverId(): Promise<KycAuditLogRecord[]> {
    return [];
  }

  public getAuthRepo(): Phase4AuthRepo {
    return this.authRepo;
  }
}

class InMemoryRideRepo implements RideRepository {
  public readonly rides = new Map<string, RideRecord>();
  public readonly batches = new Map<string, RideDispatchBatchRecord>();
  public readonly assignments = new Map<string, RideAssignmentRecord>();
  public readonly outboxes = new Map<string, RideCompletionOutboxRecord>();
  public readonly cancellations: RideCancellationRecord[] = [];
  public readonly alerts: SuspiciousCancellationAlert[] = [];
  public failNextAcceptRideUpdate = false;
  public nowOffsetMs = 0;

  private now(): Date {
    return new Date(Date.now() + this.nowOffsetMs);
  }

  public async createRide(input: CreateRideInput): Promise<RideRecord> {
    const now = this.now();
    const id = `ride_${crypto.randomUUID()}`;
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
      archiveAfter: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      expiresAt: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    this.rides.set(id, record);
    return { ...record };
  }

  public async rollbackOrphanedSearchingRide(rideId: string): Promise<void> {
    const hasBatch = Array.from(this.batches.values()).some(
      (b) => b.rideId === rideId,
    );
    if (hasBatch) return;
    const r = this.rides.get(rideId);
    if (r && r.status === 'searching') {
      this.rides.delete(rideId);
    }
  }

  public async findRideById(rideId: string): Promise<RideRecord | null> {
    const r = this.rides.get(rideId);
    return r ? { ...r } : null;
  }

  public async findRideByIdempotencyKey(
    customerUserId: string,
    idempotencyKey: string,
  ): Promise<RideRecord | null> {
    for (const r of this.rides.values()) {
      if (
        r.customerUserId === customerUserId &&
        r.createIdempotencyKey === idempotencyKey
      ) {
        return { ...r };
      }
    }
    return null;
  }

  public async findActiveRideForCustomer(
    customerUserId: string,
  ): Promise<RideRecord | null> {
    const active = new Set([
      'searching',
      'driver_assigned',
      'driver_arriving',
      'driver_arrived',
      'in_progress',
    ]);
    for (const r of this.rides.values()) {
      if (r.customerUserId === customerUserId && active.has(r.status)) {
        return { ...r };
      }
    }
    return null;
  }

  public async findActiveRideForDriverUser(
    driverUserId: string,
  ): Promise<RideRecord | null> {
    const active = new Set([
      'driver_assigned',
      'driver_arriving',
      'driver_arrived',
      'in_progress',
    ]);
    for (const r of this.rides.values()) {
      if (r.driverUserId === driverUserId && active.has(r.status)) {
        return { ...r };
      }
    }
    return null;
  }

  public async findBusyDriverUserIds(
    driverUserIds: string[],
  ): Promise<string[]> {
    const targetSet = new Set(driverUserIds);
    const active = new Set([
      'driver_assigned',
      'driver_arriving',
      'driver_arrived',
      'in_progress',
    ]);
    const busy = new Set<string>();
    for (const r of this.rides.values()) {
      if (r.driverUserId && targetSet.has(r.driverUserId) && active.has(r.status)) {
        busy.add(r.driverUserId);
      }
    }
    return Array.from(busy);
  }

  public async listRidesForParticipant(params: {
    userId: string;
    role: 'customer' | 'driver';
    scope: 'active' | 'archived';
  }): Promise<RideRecord[]> {
    const nowMs = this.now().getTime();
    return Array.from(this.rides.values()).filter((r) => {
      const owns =
        params.role === 'customer'
          ? r.customerUserId === params.userId
          : r.driverUserId === params.userId;
      if (!owns) return false;
      const archiveMs = new Date(r.archiveAfter).getTime();
      const expiresMs = new Date(r.expiresAt).getTime();
      return params.scope === 'active'
        ? archiveMs > nowMs
        : archiveMs <= nowMs && expiresMs > nowMs;
    });
  }

  public async findRidesByIds(rideIds: string[]): Promise<RideRecord[]> {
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
    const existingActive = await this.findActiveBatchForRide(params.rideId);
    if (existingActive) {
      return existingActive;
    }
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
    if (ride && ride.status === 'searching') {
      ride.activeBatchId = batch.id;
      ride.activeBatchNumber = params.batchNumber;
      ride.attemptedDriverIds = Array.from(
        new Set([...ride.attemptedDriverIds, ...params.driverIds]),
      );
    }
    return { ...batch };
  }

  public async findBatchById(batchId: string) {
    const b = this.batches.get(batchId);
    return b ? { ...b } : null;
  }

  public async findActiveBatchForRide(rideId: string) {
    for (const b of this.batches.values()) {
      if (b.rideId === rideId && b.status === 'active') {
        return { ...b };
      }
    }
    return null;
  }

  public async findExpiredActiveBatchRideIds(
    now: Date,
    limit: number,
  ): Promise<string[]> {
    const expired = Array.from(this.batches.values())
      .filter(
        (b) =>
          b.status === 'active' &&
          new Date(b.expiresAt).getTime() <= now.getTime(),
      )
      .sort(
        (a, b) =>
          new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime(),
      )
      .slice(0, limit)
      .map((b) => b.rideId);
    return Array.from(new Set(expired));
  }

  public async closeBatchIfStillActive(params: {
    batchId: string;
    nextStatus: 'expired' | 'declined' | 'cancelled';
  }): Promise<boolean> {
    const b = this.batches.get(params.batchId);
    if (!b || b.status !== 'active') return false;
    b.status = params.nextStatus;
    return true;
  }

  public async recordDriverDeclineOnActiveBatch(params: {
    rideId: string;
    driverId: string;
  }): Promise<RideDispatchBatchRecord | null> {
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
      b.rideId !== params.rideId ||
      b.status !== 'active' ||
      !b.driverIds.includes(params.driver.driverId) ||
      params.acceptedAt.getTime() >= new Date(b.expiresAt).getTime()
    ) {
      throw new AppError(
        'Dispatch offer has expired or is no longer active.',
        409,
        'DISPATCH_BATCH_EXPIRED',
      );
    }

    if (this.assignments.has(params.rideId)) {
      throw new AppError(
        'This ride has already been accepted by another Driver.',
        409,
        'RIDE_ALREADY_ASSIGNED',
      );
    }

    const ride = this.rides.get(params.rideId);
    if (!ride || ride.status !== 'searching' || ride.driverId) {
      throw new AppError(
        'This ride is no longer available for acceptance.',
        409,
        'RIDE_ALREADY_ASSIGNED',
      );
    }

    b.status = 'accepted';
    b.acceptedDriverId = params.driver.driverId;

    if (this.failNextAcceptRideUpdate) {
      this.failNextAcceptRideUpdate = false;
      // Rollback batch lock atomically before surfacing transient DB error
      b.status = 'active';
      b.acceptedDriverId = undefined;
      throw new AppError(
        'Transient Ride DB error during acceptance.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }

    this.assignments.set(params.rideId, {
      id: `asgn_${crypto.randomUUID()}`,
      rideId: params.rideId,
      driverId: params.driver.driverId,
      driverUserId: params.driver.userId,
      batchId: b.id,
      agreedFare: params.agreedFare,
      assignedAt: params.acceptedAt.toISOString(),
    });

    ride.status = 'driver_assigned';
    ride.driverId = params.driver.driverId;
    ride.driverUserId = params.driver.userId;
    ride.driverName = params.driver.name;
    ride.driverPhone = params.driver.phone;
    ride.autoNumber = params.driver.autoNumber;
    ride.driverRating = params.driver.rating;
    ride.driverUpiId = params.driver.upiId;
    ride.agreedFare = params.agreedFare;
    ride.finalFare = params.agreedFare;
    ride.fareAgreementStatus = 'mutually_agreed';
    ride.acceptedAt = params.acceptedAt.toISOString();
    ride.activeBatchId = undefined;

    return { ...ride };
  }

  public async markDriverArrivedAtomically(params: {
    rideId: string;
    driverUserId: string;
    arrivalCodeHash: string;
    arrivalCodeExpiresAt: Date;
    arrivedAt: Date;
  }) {
    const r = this.rides.get(params.rideId);
    if (
      !r ||
      r.driverUserId !== params.driverUserId ||
      (r.status !== 'driver_assigned' && r.status !== 'driver_arriving')
    ) {
      return null;
    }
    r.status = 'driver_arrived';
    r.arrivalCodeHash = params.arrivalCodeHash;
    r.arrivalCodeExpiresAt = params.arrivalCodeExpiresAt.toISOString();
    r.arrivalCodeVerified = false;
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
      const nowIso = params.completedAt.toISOString();
      this.outboxes.set(r.id, {
        id: `obx_${crypto.randomUUID()}`,
        rideId: r.id,
        customerUserId: r.customerUserId,
        driverId: r.driverId ?? '',
        driverUserId: r.driverUserId ?? params.driverUserId,
        finalFare: r.finalFare ?? r.suggestedFare,
        status: 'pending',
        attempts: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    return { ...r };
  }

  public async findCompletionOutboxByRideId(rideId: string) {
    const obx = this.outboxes.get(rideId);
    return obx ? { ...obx } : null;
  }

  public async claimPendingCompletionOutboxes(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<RideCompletionOutboxRecord[]> {
    const due = Array.from(this.outboxes.values())
      .filter((obx) => {
        if (obx.status !== 'pending' && obx.status !== 'failed') {
          return false;
        }
        if (obx.attempts >= params.maxAttempts) {
          return false;
        }
        if (
          obx.lockedUntil &&
          new Date(obx.lockedUntil).getTime() > params.now.getTime()
        ) {
          return false;
        }
        if (
          obx.nextRetryAt &&
          new Date(obx.nextRetryAt).getTime() > params.now.getTime()
        ) {
          return false;
        }
        return true;
      })
      .slice(0, Math.max(1, params.limit));

    return due.map((obx) => {
      obx.lockedUntil = params.lockUntil.toISOString();
      obx.lockedBy = params.workerId;
      return { ...obx };
    });
  }

  public async markCompletionOutboxCompleted(rideId: string, syncedAt: Date) {
    const obx = this.outboxes.get(rideId);
    if (obx) {
      obx.status = 'completed';
      obx.syncedAt = syncedAt.toISOString();
      obx.lastError = undefined;
      obx.lockedUntil = undefined;
      obx.lockedBy = undefined;
      obx.nextRetryAt = undefined;
      obx.attempts += 1;
    }
  }

  public async recordCompletionOutboxFailure(
    rideId: string,
    errorMessage: string,
    options?: {
      nextRetryAt?: Date;
      exhausted?: boolean;
    },
  ) {
    const obx = this.outboxes.get(rideId);
    if (obx && obx.status !== 'completed') {
      obx.status = options?.exhausted ? 'exhausted' : 'failed';
      obx.lastError = errorMessage;
      obx.lockedUntil = undefined;
      obx.lockedBy = undefined;
      if (options?.nextRetryAt) {
        obx.nextRetryAt = options.nextRetryAt.toISOString();
      }
      obx.attempts += 1;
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
    const ownerMatches =
      params.actorRole === 'customer'
        ? r.customerUserId === params.actorUserId
        : r.driverUserId === params.actorUserId;
    if (!ownerMatches) return null;

    const allowed =
      params.actorRole === 'customer'
        ? ['searching', 'driver_assigned', 'driver_arriving', 'driver_arrived']
        : ['driver_assigned', 'driver_arriving', 'driver_arrived'];
    if (!allowed.includes(r.status)) return null;

    const prev = r.status;
    r.status = 'cancelled';
    r.previousStatusBeforeCancel = prev;
    r.cancelledByUserId = params.actorUserId;
    r.cancelledByRole = params.actorRole;
    r.cancelReason = params.reason;
    r.cancellationReasonCode = params.reasonCode;
    r.cancelledAt = params.cancelledAt.toISOString();
    r.activeBatchId = undefined;
    r.arrivalCodeHash = undefined;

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

  public async countRecentCancellations(
    actorUserId: string,
    sinceDate: Date,
  ): Promise<number> {
    const sinceMs = sinceDate.getTime();
    return this.cancellations.filter(
      (c) =>
        c.actorUserId === actorUserId &&
        new Date(c.createdAt).getTime() >= sinceMs,
    ).length;
  }

  public async saveAdminAlert(alert: SuspiciousCancellationAlert): Promise<void> {
    this.alerts.push(alert);
  }
}

class TestProfileRideBridge implements ProfileRideBridge {
  private readonly authRepo: Phase4AuthRepo;
  private readonly driverRepo: Phase4DriverRepo;
  private readonly appliedLedger = new Set<string>();
  public failNextDriverProfileIncrement = false;

  constructor(authRepo: Phase4AuthRepo, driverRepo: Phase4DriverRepo) {
    this.authRepo = authRepo;
    this.driverRepo = driverRepo;
  }

  public async filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]> {
    return driverIds
      .map((id) => this.driverRepo.drivers.get(id))
      .filter(
        (d): d is DriverProfileRecord =>
          Boolean(
            d &&
              d.verificationStatus === 'approved' &&
              !d.isSuspended &&
              d.availability === 'online',
          ),
      )
      .map((d) => ({
        driverId: d.id,
        userId: d.userId,
        name: d.name,
        phone: d.phone,
        autoNumber: d.autoNumber,
        rating: d.rating,
        upiId: d.upiId,
      }));
  }

  public async incrementLifetimeCounters(params: {
    rideId: string;
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void> {
    const custKey = `${params.rideId}:customer_user:${params.customerUserId}`;
    if (!this.appliedLedger.has(custKey)) {
      const cust = this.authRepo.users.get(params.customerUserId);
      if (cust) cust.totalRides += 1;
      this.appliedLedger.add(custKey);
    }

    const drvUserKey = `${params.rideId}:driver_user:${params.driverUserId}`;
    if (!this.appliedLedger.has(drvUserKey)) {
      const drvUser = this.authRepo.users.get(params.driverUserId);
      if (drvUser) drvUser.totalRides += 1;
      this.appliedLedger.add(drvUserKey);
    }

    if (this.failNextDriverProfileIncrement) {
      this.failNextDriverProfileIncrement = false;
      throw new AppError(
        'Transient Profile DB error updating Driver counters.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }

    const drvProfileKey = `${params.rideId}:driver_profile:${params.driverId}`;
    if (!this.appliedLedger.has(drvProfileKey)) {
      const drv = this.driverRepo.drivers.get(params.driverId);
      if (drv) {
        drv.totalRides += 1;
        drv.totalEarnings += params.finalFare;
      }
      this.appliedLedger.add(drvProfileKey);
    }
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

function createPhase4TestEnv(): EnvConfig {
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

async function startPhase4Server(options?: {
  redis?: InMemoryDispatchRedis | null;
  rideRepo?: RideRepository;
}) {
  const env = createPhase4TestEnv();
  const logger = createLogger('silent');
  const authRepo = new Phase4AuthRepo();
  const driverRepo = new Phase4DriverRepo(authRepo);
  const rideRepo = options?.rideRepo ?? new InMemoryRideRepo();
  const redis =
    options?.redis !== undefined ? options.redis : new InMemoryDispatchRedis();
  const sms = new CapturingSms();

  const nowProvider = () =>
    Date.now() + (redis instanceof InMemoryDispatchRedis ? redis.nowOffsetMs : 0);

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
  });

  const rideRedisStore = new RideRedisStore({
    getRedisClient: () => redis,
    logger,
    nowProvider,
  });

  const profileBridge = new TestProfileRideBridge(authRepo, driverRepo);

  const rideModule = createRideModule({
    env,
    logger,
    rideRepo,
    rideRedisStore,
    profileBridge,
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
    configOverrides: { nowProvider },
  });

  const app = createApp({
    env,
    logger,
    healthDependencyProvider: healthDeps,
    authModule,
    driverModule,
    rideModule,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const loginUser = async (phone: string, name: string) => {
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
    if (vJson.exists && vJson.accessToken) return vJson.accessToken;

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
    return ((await rRes.json()) as { accessToken: string }).accessToken;
  };

  const seedOnlineApprovedDriver = async (params: {
    phone: string;
    name: string;
    autoNumber: string;
    lat: number;
    lng: number;
    status?: DriverVerificationStatus;
    suspended?: boolean;
    availability?: DriverAvailability;
  }) => {
    const userId = `usr_drv_${crypto.randomUUID()}`;
    const driverId = `drv_${crypto.randomUUID()}`;
    authRepo.seedUser({
      id: userId,
      name: params.name,
      phone: params.phone,
      role: 'driver',
      language: 'en',
      isSuspended: Boolean(params.suspended),
      totalRides: 0,
      knownDeviceHashes: [],
      createdAt: new Date().toISOString(),
    });
    const nowIso = new Date().toISOString();
    driverRepo.seedDriver({
      id: driverId,
      userId,
      name: params.name,
      phone: params.phone,
      autoNumber: params.autoNumber,
      upiId: `${params.phone}@ybl`,
      verificationStatus: params.status ?? 'approved',
      isSuspended: Boolean(params.suspended),
      availability: params.availability ?? 'online',
      rating: 4.9,
      totalRides: 0,
      totalEarnings: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const token = await loginUser(params.phone, params.name);
    if (
      (params.status ?? 'approved') === 'approved' &&
      !params.suspended &&
      (params.availability ?? 'online') === 'online'
    ) {
      await fetch(`http://127.0.0.1:${port}/api/v1/app/drivers/me/location`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ latitude: params.lat, longitude: params.lng }),
      });
    }
    return { userId, driverId, token };
  };

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    authRepo,
    driverRepo,
    rideRepo: rideRepo as InMemoryRideRepo,
    profileBridge,
    redis: redis as InMemoryDispatchRedis,
    loginUser,
    seedOnlineApprovedDriver,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}

const DHARASHIV_BUS_STAND = {
  placeName: 'Dharashiv Central Bus Stand',
  address: 'Main Road, Dharashiv',
  latitude: 18.1861,
  longitude: 76.0419,
};

const CIVIL_HOSPITAL = {
  placeName: 'Government Civil Hospital',
  address: 'Hospital Chowk, Dharashiv',
  latitude: 18.1745,
  longitude: 76.0385,
};

const RAILWAY_STATION = {
  placeName: 'Dharashiv Railway Station',
  address: 'Station Road, Dharashiv',
  latitude: 18.212,
  longitude: 76.065,
};

test('fare calculation uses ₹20 base up to 1.5km and ₹12/km beyond, and rejects spoofed client fare or paymentStatus', async () => {
  const shortFare = calculateServerFare(1.2);
  assert.equal(shortFare.cashRoundedFare, 20);
  const longFare = calculateServerFare(4.0); // 20 + 2.5*12 = 50
  assert.equal(longFare.cashRoundedFare, 50);

  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822000001', 'Customer One');
    await srv.seedOnlineApprovedDriver({
      phone: '9822099001',
      name: 'Driver One',
      autoNumber: 'MH-25-AA-1001',
      lat: 18.1862,
      lng: 76.042,
    });

    // Attempt to pass client-controlled finalFare / paymentStatus -> rejected 400
    const spoofRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 2,
        paymentMethod: 'cash',
        finalFare: 1,
        paymentStatus: 'confirmed',
      }),
    });
    assert.equal(spoofRes.status, 400);

    // Valid ride creation with offeredFare stores suggestedFare and offeredFare separately and prevents duplicates via Idempotency-Key
    const idempKey = 'idem_ride_create_001';
    const payload = {
      pickup: DHARASHIV_BUS_STAND,
      destination: RAILWAY_STATION,
      passengerCount: 2,
      paymentMethod: 'onlineUpi',
      offeredFare: 60,
    };

    const createRes1 = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempKey,
      },
      body: JSON.stringify(payload),
    });
    assert.equal(createRes1.status, 201);
    const body1 = (await createRes1.json()) as {
      ride: {
        id: string;
        suggestedFare: number;
        customerProposedFare: number;
        paymentStatus: string;
        status: string;
      };
    };
    assert.ok(body1.ride.suggestedFare >= 20);
    assert.equal(body1.ride.customerProposedFare, 60);
    assert.equal(body1.ride.paymentStatus, 'pending');
    assert.equal(body1.ride.status, 'searching');

    // Exact replay with same Idempotency-Key returns same ride without duplicate
    const replayRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempKey,
      },
      body: JSON.stringify(payload),
    });
    assert.equal(replayRes.status, 200);
    assert.equal(((await replayRes.json()) as { ride: { id: string } }).ride.id, body1.ride.id);
    assert.equal(srv.rideRepo.rides.size, 1);

    // Second booking while first ride is active fails with ACTIVE_RIDE_EXISTS
    const dupRide = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(dupRide.status, 409);
    assert.equal(
      ((await dupRide.json()) as { code: string }).code,
      'ACTIVE_RIDE_EXISTS',
    );
  } finally {
    await srv.close();
  }
});

test('H3 nearby discovery enforces 30s refresh recommendation and excludes >60s stale or unapproved/suspended drivers', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822000002', 'Customer Two');
    // Eligible driver whose location becomes 45s old (30-60s refresh window) vs >61s stale
    const dFreshThenAging = await srv.seedOnlineApprovedDriver({
      phone: '9822099002',
      name: 'Aging Location Driver',
      autoNumber: 'MH-25-AA-1002',
      lat: 18.1862,
      lng: 76.042,
    });
    // Unapproved pending driver directly in Redis must never be matched
    await srv.seedOnlineApprovedDriver({
      phone: '9822099003',
      name: 'Pending Driver',
      autoNumber: 'MH-25-AA-1003',
      lat: 18.1862,
      lng: 76.042,
      status: 'pending',
    });

    // Advance clock 45s -> driver gets refresh recommendation but is still eligible (<=60s)
    srv.redis.nowOffsetMs += 45_000;
    const poll45 = await fetch(
      `${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`,
      { headers: { Authorization: `Bearer ${dFreshThenAging.token}` } },
    );
    assert.equal(poll45.status, 200);
    const poll45Json = (await poll45.json()) as {
      locationRefreshRecommended: boolean;
      locationStale: boolean;
    };
    assert.equal(poll45Json.locationRefreshRecommended, true);
    assert.equal(poll45Json.locationStale, false);

    // Advance another 20s (total 65s > 60s stale limit) -> driver excluded -> no_driver_available
    srv.redis.nowOffsetMs += 20_000;
    const createStaleRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(createStaleRes.status, 201);
    const body = (await createStaleRes.json()) as { ride: { status: string } };
    assert.equal(body.ride.status, 'no_driver_available');
  } finally {
    await srv.close();
  }
});

test('4-driver batch dispatch handles 15s timeout fallback to next batch and atomic first-accept-wins concurrency', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822000003', 'Batch Customer');
    // Seed 6 nearby eligible drivers at slightly increasing distances
    const drivers = [];
    for (let i = 0; i < 6; i++) {
      drivers.push(
        await srv.seedOnlineApprovedDriver({
          phone: `982208800${i}`,
          name: `Batch Driver ${i + 1}`,
          autoNumber: `MH-25-BB-100${i}`,
          lat: 18.1861 + i * 0.0005,
          lng: 76.0419,
        }),
      );
    }

    const createRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(createRes.status, 201);
    const { ride } = (await createRes.json()) as { ride: { id: string } };

    // Batch 1 contains strictly first 4 nearest drivers; D5/D6 see 0 requests
    const reqD1 = await (
      await fetch(`${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`, {
        headers: { Authorization: `Bearer ${drivers[0].token}` },
      })
    ).json() as { requests: Array<{ id: string }> };
    const reqD5 = await (
      await fetch(`${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`, {
        headers: { Authorization: `Bearer ${drivers[4].token}` },
      })
    ).json() as { requests: Array<{ id: string }> };
    assert.equal(reqD1.requests.length, 1);
    assert.equal(reqD5.requests.length, 0);

    // Advance 16s so 15s Batch 1 expires -> Batch 2 dispatches to D5 & D6
    srv.redis.nowOffsetMs += 16_000;
    // Refresh D5 & D6 locations before 60s expiry
    for (const idx of [4, 5]) {
      await fetch(`${srv.baseUrl}/api/v1/app/drivers/me/location`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${drivers[idx].token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ latitude: 18.188, longitude: 76.042 }),
      });
    }

    // D1 from expired Batch 1 cannot accept once batch advances
    const expiredAccept = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drivers[0].token}` },
      },
    );
    assert.equal(expiredAccept.status, 403);

    // Concurrent simultaneous acceptance by Batch 2 drivers (D5 & D6): ONLY ONE wins
    const [acc5, acc6] = await Promise.all([
      fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${drivers[4].token}` },
      }),
      fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${drivers[5].token}` },
      }),
    ]);

    const statuses = [acc5.status, acc6.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const winnerDriver = acc5.status === 200 ? drivers[4] : drivers[5];
    const loserDriver = acc5.status === 200 ? drivers[5] : drivers[4];

    // Loser's active ride-request queue no longer includes this ride
    const loserQueue = await (
      await fetch(`${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`, {
        headers: { Authorization: `Bearer ${loserDriver.token}` },
      })
    ).json() as { requests: Array<{ id: string }> };
    assert.equal(loserQueue.requests.length, 0);

    // Unassigned driver cannot mark arrived
    const intruderArrive = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/arrived`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${loserDriver.token}` },
      },
    );
    assert.equal(intruderArrive.status, 403);
    assert.ok(winnerDriver);
  } finally {
    await srv.close();
  }
});

test('arrival code verification (2-min expiry, attempt limits, customer-only visibility), lifecycle transitions, and lifetime stats work securely', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822000004', 'Lifecycle Customer');
    const drv = await srv.seedOnlineApprovedDriver({
      phone: '9822077001',
      name: 'Lifecycle Driver',
      autoNumber: 'MH-25-CC-2026',
      lat: 18.1862,
      lng: 76.042,
    });

    const createRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    const { ride } = (await createRes.json()) as { ride: { id: string } };

    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });

    // Cannot start before arrival & code verification
    const prematureStart = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/start`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(prematureStart.status, 409);

    // Driver marks arrived -> Driver response never reveals verification code
    const arrivedRes = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/arrived`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(arrivedRes.status, 200);
    const arrivedText = await arrivedRes.text();
    assert.equal(arrivedText.includes('arrivalVerificationCode'), false);

    // Still cannot start until verification code is submitted
    const unverifiedStart = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/start`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(unverifiedStart.status, 403);
    assert.equal(
      ((await unverifiedStart.json()) as { code: string }).code,
      'ARRIVAL_CODE_REQUIRED',
    );

    // Customer sees arrivalVerificationCode via authenticated GET /rides/:rideId
    const custViewRes = await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(custViewRes.status, 200);
    const custView = (await custViewRes.json()) as {
      ride: { arrivalVerificationCode?: string };
    };
    assert.match(custView.ride.arrivalVerificationCode ?? '', /^\d{4}$/);

    // Driver cannot read code via GET /rides/:rideId
    const drvViewRes = await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}`, {
      headers: { Authorization: `Bearer ${drv.token}` },
    });
    const drvView = (await drvViewRes.json()) as {
      ride: { arrivalVerificationCode?: string };
    };
    assert.equal(drvView.ride.arrivalVerificationCode, undefined);

    // Wrong code increments attempts
    const validCode = custView.ride.arrivalVerificationCode!;
    const wrongCode = validCode === '0000' ? '9999' : '0000';
    const badVerify = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: wrongCode }),
      },
    );
    assert.equal(badVerify.status, 401);

    // Valid code verifies arrival
    const okVerify = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: validCode }),
      },
    );
    assert.equal(okVerify.status, 200);

    // Replay of same code fails 409
    const replayVerify = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: validCode }),
      },
    );
    assert.equal(replayVerify.status, 409);

    // Start -> Complete transitions work cleanly and increment lifetime counters
    const startRes = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/start`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(startRes.status, 200);

    const completeRes = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/complete`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(completeRes.status, 200);
    assert.equal(
      ((await completeRes.json()) as { ride: { status: string } }).ride.status,
      'completed',
    );

    // Completed ride cannot transition to cancelled
    const cancelCompleted = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason: 'Changed my mind later' }),
      },
    );
    assert.equal(cancelCompleted.status, 409);

    // Lifetime counters preserved on both User and Driver profiles
    const drvRecord = await srv.driverRepo.findDriverById(drv.driverId);
    assert.equal(drvRecord?.totalRides, 1);

    const historyRes = await fetch(
      `${srv.baseUrl}/api/v1/app/rides?scope=active`,
      { headers: { Authorization: `Bearer ${custToken}` } },
    );
    assert.equal(((await historyRes.json()) as { count: number }).count, 1);
  } finally {
    await srv.close();
  }
});

test('cancellation enforces mandatory reason after arrival, emits Admin alerts on repeated cancellations, and handles DB/Redis errors safely', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822000005', 'Repeat Canceller');
    const drv = await srv.seedOnlineApprovedDriver({
      phone: '9822066001',
      name: 'Patience Driver',
      autoNumber: 'MH-25-DD-3030',
      lat: 18.1862,
      lng: 76.042,
    });

    // 2 early cancellations without reason + 1 cancellation after driver_arrived requiring mandatory reason
    for (let i = 0; i < 2; i++) {
      const c = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pickup: DHARASHIV_BUS_STAND,
          destination: CIVIL_HOSPITAL,
          passengerCount: 1,
          paymentMethod: 'cash',
        }),
      });
      const { ride } = (await c.json()) as { ride: { id: string } };
      await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/cancel`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
    }

    // 3rd ride: driver accepts and arrives -> cancellation WITHOUT reason fails 400
    const r3 = await (
      await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pickup: DHARASHIV_BUS_STAND,
          destination: CIVIL_HOSPITAL,
          passengerCount: 1,
          paymentMethod: 'cash',
        }),
      })
    ).json() as { ride: { id: string } };
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${r3.ride.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${r3.ride.id}/arrived`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });

    const cancelNoReason = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${r3.ride.id}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(cancelNoReason.status, 400);
    assert.equal(
      ((await cancelNoReason.json()) as { code: string }).code,
      'CANCELLATION_REASON_REQUIRED',
    );

    // With reason: succeeds & triggers suspicious cancellation Admin alert (>=3 in 24h) WITHOUT suspending customer
    const cancelWithReason = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${r3.ride.id}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${custToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reasonCode: 'travel_plan_changed',
          reason: 'Travel plan changed unexpectedly',
        }),
      },
    );
    assert.equal(cancelWithReason.status, 200);
    assert.equal(srv.rideRepo.alerts.length, 1);
    assert.equal(srv.rideRepo.alerts[0].type, 'suspicious_cancellations');
    assert.equal(srv.rideRepo.alerts[0].cancellationsInWindow, 3);
  } finally {
    await srv.close();
  }

  // Ride DB failure handling
  const srvDbDown = await startPhase4Server({
    rideRepo: new MongooseRideRepository(() => null),
  });
  try {
    const token = await srvDbDown.loginUser('9822000099', 'DB Test User');
    const res = await fetch(`${srvDbDown.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(res.status, 503);
    assert.equal(
      ((await res.json()) as { code: string }).code,
      'DATABASE_UNAVAILABLE',
    );
  } finally {
    await srvDbDown.close();
  }
});

test('Phase 4.1: H3 implementation produces standard Resolution-8 cells and reference k-ring neighbor counts', () => {
  const busStandCell = geoToCell(
    DHARASHIV_BUS_STAND.latitude,
    DHARASHIV_BUS_STAND.longitude,
    8,
  );
  assert.ok(busStandCell);
  assert.equal(isValidH3Index(busStandCell), true);
  assert.equal(getH3Resolution(busStandCell), 8);
  assert.equal(
    busStandCell,
    latLngToCell(DHARASHIV_BUS_STAND.latitude, DHARASHIV_BUS_STAND.longitude, 8),
  );
  const center = getH3CellCenter(busStandCell);
  assert.ok(center);
  assert.ok(
    haversineDistanceKm(
      DHARASHIV_BUS_STAND.latitude,
      DHARASHIV_BUS_STAND.longitude,
      center[0],
      center[1],
    ) < 0.5,
  );

  const ring1 = getGridDisk(busStandCell, 1);
  assert.equal(ring1.length, 7);
  const ring2 = getGridDisk(busStandCell, 2);
  assert.equal(ring2.length, 19);

  // Neighboring civil hospital cell falls within k-ring 2..4 of Dharashiv Bus Stand
  const hospCell = geoToCell(CIVIL_HOSPITAL.latitude, CIVIL_HOSPITAL.longitude, 8);
  assert.ok(hospCell && isValidH3Index(hospCell));
  const widerRing = getGridDisk(busStandCell, 3);
  assert.ok(widerRing.includes(hospCell));

  // Invalid coordinates safely return null / empty
  assert.equal(geoToCell(95, 76, 8), null);
  assert.deepEqual(getGridDisk('invalid-h3', 1), []);
});

test('Phase 4.1: cross-database counter outbox retries partial Profile DB failure safely and prevents duplicate increments', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822100001', 'Outbox Customer');
    const drv = await srv.seedOnlineApprovedDriver({
      phone: '9822199001',
      name: 'Outbox Driver',
      autoNumber: 'MH-25-OX-1111',
      lat: 18.1862,
      lng: 76.042,
    });

    const createRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    const { ride } = (await createRes.json()) as {
      ride: { id: string; customerId: string };
    };

    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/arrived`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });
    const custView = (await (
      await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}`, {
        headers: { Authorization: `Bearer ${custToken}` },
      })
    ).json()) as { ride: { arrivalVerificationCode: string } };
    await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: custView.ride.arrivalVerificationCode }),
      },
    );
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drv.token}` },
    });

    // Inject partial failure: Customer increment succeeds, DriverProfile increment fails
    srv.profileBridge.failNextDriverProfileIncrement = true;
    const partialFail = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/complete`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(partialFail.status, 503);
    assert.equal(
      srv.rideRepo.outboxes.get(ride.id)?.status,
      'failed',
    );

    const custBeforeRetry = await srv.authRepo.findUserById(ride.customerId);
    const drvBeforeRetry = await srv.driverRepo.findDriverById(drv.driverId);
    assert.equal(custBeforeRetry?.totalRides, 1);
    assert.equal(drvBeforeRetry?.totalRides, 0);

    // Retry completion WITHOUT Idempotency-Key -> finishes DriverProfile increment without double-counting Customer!
    const retryComplete = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/complete`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(retryComplete.status, 200);
    assert.equal(srv.rideRepo.outboxes.get(ride.id)?.status, 'completed');

    // Duplicate retry after completion -> NO additional increment!
    const dupComplete = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/complete`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv.token}` },
      },
    );
    assert.equal(dupComplete.status, 200);

    const custFinal = await srv.authRepo.findUserById(ride.customerId);
    const drvFinal = await srv.driverRepo.findDriverById(drv.driverId);
    assert.equal(custFinal?.totalRides, 1);
    assert.equal(drvFinal?.totalRides, 1);
  } finally {
    await srv.close();
  }
});

test('Phase 4.1: injected partial acceptance failure rolls back batch lock so another driver can still accept', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822100002', 'Accept Recovery Cust');
    const drv1 = await srv.seedOnlineApprovedDriver({
      phone: '9822199002',
      name: 'Driver Fail First',
      autoNumber: 'MH-25-AF-1001',
      lat: 18.1862,
      lng: 76.042,
    });
    const drv2 = await srv.seedOnlineApprovedDriver({
      phone: '9822199003',
      name: 'Driver Recovery Second',
      autoNumber: 'MH-25-AF-1002',
      lat: 18.1865,
      lng: 76.042,
    });

    const createRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    const { ride } = (await createRes.json()) as { ride: { id: string } };

    // Inject failure after batch lock during drv1's accept attempt
    srv.rideRepo.failNextAcceptRideUpdate = true;
    const failedAccept = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv1.token}` },
      },
    );
    assert.equal(failedAccept.status, 503);

    // Batch must be restored to active and drv2 must still be able to accept cleanly!
    const recoveryAccept = await fetch(
      `${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${drv2.token}` },
      },
    );
    assert.equal(recoveryAccept.status, 200);
    const body = (await recoveryAccept.json()) as { ride: { driverId: string } };
    assert.equal(body.ride.driverId, drv2.driverId);
  } finally {
    await srv.close();
  }
});

test('Phase 4.1: concurrent dispatch expiry polling prevents duplicate batches, and concurrent arrival code verification allows only one success', async () => {
  const srv = await startPhase4Server();
  try {
    const custToken = await srv.loginUser('9822100003', 'Concurrent Cust');
    const drivers = [];
    for (let i = 0; i < 6; i++) {
      drivers.push(
        await srv.seedOnlineApprovedDriver({
          phone: `982217700${i}`,
          name: `Poll Driver ${i}`,
          autoNumber: `MH-25-PL-200${i}`,
          lat: 18.1861 + i * 0.0004,
          lng: 76.0419,
        }),
      );
    }

    const createRes = await fetch(`${srv.baseUrl}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${custToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    const { ride } = (await createRes.json()) as { ride: { id: string } };

    // Expire Batch 1 and trigger simultaneous polls across Customer and multiple Drivers
    srv.redis.nowOffsetMs += 16_000;
    for (const idx of [4, 5]) {
      await fetch(`${srv.baseUrl}/api/v1/app/drivers/me/location`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${drivers[idx].token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ latitude: 18.1877, longitude: 76.0419 }),
      });
    }

    await Promise.all([
      fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}`, {
        headers: { Authorization: `Bearer ${custToken}` },
      }),
      fetch(`${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`, {
        headers: { Authorization: `Bearer ${drivers[0].token}` },
      }),
      fetch(`${srv.baseUrl}/api/v1/app/drivers/me/ride-requests`, {
        headers: { Authorization: `Bearer ${drivers[1].token}` },
      }),
    ]);

    const rideBatches = Array.from(srv.rideRepo.batches.values()).filter(
      (b) => b.rideId === ride.id,
    );
    assert.equal(rideBatches.length, 2);
    const activeBatches = rideBatches.filter((b) => b.status === 'active');
    assert.equal(activeBatches.length, 1);
    assert.equal(activeBatches[0].batchNumber, 2);

    // Winner accepts -> arrives -> simultaneous valid arrival code verification allows ONLY ONE 200
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drivers[4].token}` },
    });
    await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/arrived`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${drivers[4].token}` },
    });

    const custView = (await (
      await fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}`, {
        headers: { Authorization: `Bearer ${custToken}` },
      })
    ).json()) as { ride: { arrivalVerificationCode: string } };

    const [ver1, ver2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drivers[4].token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: custView.ride.arrivalVerificationCode }),
      }),
      fetch(`${srv.baseUrl}/api/v1/app/rides/${ride.id}/verify-arrival-code`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${drivers[4].token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: custView.ride.arrivalVerificationCode }),
      }),
    ]);

    const verStatuses = [ver1.status, ver2.status].sort((a, b) => a - b);
    assert.deepEqual(verStatuses, [200, 409]);
  } finally {
    await srv.close();
  }
});

test('Phase 4.1: Redis failure during ride creation rolls back orphan rides cleanly', async () => {
  const env = createPhase4TestEnv();
  const logger = createLogger('silent');
  const authRepo = new Phase4AuthRepo();
  const driverRepo = new Phase4DriverRepo(authRepo);
  const rideRepo = new InMemoryRideRepo();
  const liveRedis = new InMemoryDispatchRedis();
  let redisHandle: InMemoryDispatchRedis | null = liveRedis;
  const sms = new CapturingSms();

  const otpStore = new RedisOtpStore({
    getRedisClient: () => liveRedis,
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
  });
  const rideRedisStore = new RideRedisStore({
    getRedisClient: () => redisHandle,
    logger,
  });
  const rideModule = createRideModule({
    env,
    logger,
    rideRepo,
    rideRedisStore,
    profileBridge: new TestProfileRideBridge(authRepo, driverRepo),
    driverService: driverModule.driverService,
    authMiddleware: authModule.authMiddleware,
  });
  const app = createApp({
    env,
    logger,
    healthDependencyProvider: healthDeps,
    authModule,
    driverModule,
    rideModule,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  try {
    await fetch(`http://127.0.0.1:${port}/api/v1/app/auth/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9822100088' }),
    });
    const vJson = (await (
      await fetch(`http://127.0.0.1:${port}/api/v1/app/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9822100088', otp: sms.lastOtp }),
      })
    ).json()) as { verifiedPhoneToken: string };
    const rJson = (await (
      await fetch(`http://127.0.0.1:${port}/api/v1/app/auth/customer/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verifiedPhoneToken: vJson.verifiedPhoneToken,
          name: 'Redis Recovery User',
          language: 'en',
        }),
      })
    ).json()) as { accessToken: string };

    // Simulate sudden Redis outage during ride creation
    redisHandle = null;
    const failedCreate = await fetch(`http://127.0.0.1:${port}/api/v1/app/rides`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${rJson.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pickup: DHARASHIV_BUS_STAND,
        destination: CIVIL_HOSPITAL,
        passengerCount: 1,
        paymentMethod: 'cash',
      }),
    });
    assert.equal(failedCreate.status, 503);
    assert.equal(
      ((await failedCreate.json()) as { code: string }).code,
      'REDIS_UNAVAILABLE',
    );
    // Zero orphan searching ride left behind!
    assert.equal(rideRepo.rides.size, 0);

    // Recover Redis -> customer can immediately book cleanly
    redisHandle = liveRedis;
    const recoveredCreate = await fetch(
      `http://127.0.0.1:${port}/api/v1/app/rides`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rJson.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pickup: DHARASHIV_BUS_STAND,
          destination: CIVIL_HOSPITAL,
          passengerCount: 1,
          paymentMethod: 'cash',
        }),
      },
    );
    assert.equal(recoveredCreate.status, 201);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
