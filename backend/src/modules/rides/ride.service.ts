import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import {
  generateNumericOtp,
  hashOtp,
  sha256Hex,
  verifyOtpDigest,
} from '../auth/cryptoService';
import { type DriverService } from '../drivers/driver.service';
import { type CreateAppNotificationInput } from '../app/mobileApp.types';
import { type PushPreferenceKey } from '../notifications/push.types';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import { calculateServerFare } from './fareService';
import { haversineDistanceKm } from './h3Spatial';
import {
  type AdminAlertNotifier,
  type ProfileRideBridge,
} from './profileBridge';
import {
  type DispatchDriverSnapshot,
  type RideRepository,
  toCustomerRideView,
  toDriverRideView,
} from './ride.repository';
import {
  type CustomerRideViewDto,
  type DriverRideViewDto,
  type PaymentMethod,
  type RideDispatchBatchRecord,
  type RideLocationPoint,
  type RideRatingDto,
  type RideRecord,
} from './ride.types';
import {
  type LiveDriverLocationRecord,
  LOCATION_HARD_STALE_MAX_AGE_MS,
  type RideRedisStore,
} from './rideRedisStore';
import {
  NoopRealtimeRideNotifier,
  type RealtimeRideNotifier,
} from '../../realtime/socketEvents';

export const DISPATCH_BATCH_SIZE = 4;
export const DISPATCH_BATCH_WINDOW_SECONDS = 15;
export const ARRIVAL_CODE_TTL_SECONDS = 120;
export const ARRIVAL_CODE_MAX_ATTEMPTS = 5;
export const SUSPICIOUS_CANCELLATION_THRESHOLD = 3;
export const SUSPICIOUS_CANCELLATION_WINDOW_HOURS = 24;
export const DEFAULT_LOCATION_BROADCAST_INTERVAL_MS = 30_000;

export interface LiveLocationUpdateResult extends LiveDriverLocationRecord {
  broadcasted: boolean;
  broadcastReason?:
    | 'no_active_ride'
    | 'duplicate_coordinates'
    | 'throttled_interval';
}

export interface RideServiceConfig {
  otpHashSecret?: string;
  batchSize?: number;
  batchWindowSeconds?: number;
  arrivalCodeTtlSeconds?: number;
  suspiciousCancelThreshold?: number;
  suspiciousCancelWindowHours?: number;
  locationBroadcastIntervalMs?: number;
  nowProvider?: () => number;
}

export type UserNotificationRecorder = (
  input: CreateAppNotificationInput,
) => Promise<unknown>;

export class RideService {
  private readonly rideRepo: RideRepository;
  private readonly rideRedisStore: RideRedisStore;
  private readonly profileBridge: ProfileRideBridge;
  private readonly driverService: DriverService;
  private readonly adminAlertNotifier: AdminAlertNotifier;
  private readonly realtimeNotifier: RealtimeRideNotifier;
  private readonly userNotificationRecorder?: UserNotificationRecorder;
  private readonly pushService?: PushNotificationService;
  private readonly logger: Logger;
  private readonly otpHashSecret?: string;
  private readonly batchSize: number;
  private readonly batchWindowSeconds: number;
  private readonly arrivalCodeTtlSeconds: number;
  private readonly suspiciousCancelThreshold: number;
  private readonly suspiciousCancelWindowHours: number;
  private readonly locationBroadcastIntervalMs: number;
  private readonly nowProvider: () => number;
  private readonly lastLocationBroadcasts = new Map<
    string,
    {
      rideId: string;
      latitude: number;
      longitude: number;
      broadcastAtMs: number;
    }
  >();

  constructor(options: {
    rideRepo: RideRepository;
    rideRedisStore: RideRedisStore;
    profileBridge: ProfileRideBridge;
    driverService: DriverService;
    adminAlertNotifier: AdminAlertNotifier;
    realtimeNotifier?: RealtimeRideNotifier;
    userNotificationRecorder?: UserNotificationRecorder;
    pushService?: PushNotificationService;
    logger: Logger;
    config: RideServiceConfig;
  }) {
    this.rideRepo = options.rideRepo;
    this.rideRedisStore = options.rideRedisStore;
    this.profileBridge = options.profileBridge;
    this.driverService = options.driverService;
    this.adminAlertNotifier = options.adminAlertNotifier;
    this.realtimeNotifier =
      options.realtimeNotifier ?? new NoopRealtimeRideNotifier();
    this.userNotificationRecorder = options.userNotificationRecorder;
    this.pushService = options.pushService;
    this.logger = options.logger;
    this.otpHashSecret = options.config.otpHashSecret;
    this.batchSize = options.config.batchSize ?? DISPATCH_BATCH_SIZE;
    this.batchWindowSeconds =
      options.config.batchWindowSeconds ?? DISPATCH_BATCH_WINDOW_SECONDS;
    this.arrivalCodeTtlSeconds =
      options.config.arrivalCodeTtlSeconds ?? ARRIVAL_CODE_TTL_SECONDS;
    this.suspiciousCancelThreshold =
      options.config.suspiciousCancelThreshold ?? SUSPICIOUS_CANCELLATION_THRESHOLD;
    this.suspiciousCancelWindowHours =
      options.config.suspiciousCancelWindowHours ?? SUSPICIOUS_CANCELLATION_WINDOW_HOURS;
    this.locationBroadcastIntervalMs =
      options.config.locationBroadcastIntervalMs ??
      DEFAULT_LOCATION_BROADCAST_INTERVAL_MS;
    this.nowProvider = options.config.nowProvider ?? (() => Date.now());
  }

  private async safeNotify(
    operation: string,
    emitFn: () => Promise<void>,
  ): Promise<void> {
    try {
      await emitFn();
    } catch (error) {
      const reason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Realtime emit error';
      this.logger.warn('Non-fatal realtime notification error', {
        operation,
        reason,
      });
    }
  }

  private async recordUserNotification(
    input: CreateAppNotificationInput,
    options?: {
      pushDedupKey?: string;
      preferenceKey?: PushPreferenceKey;
    },
  ): Promise<void> {
    let persistedId: string | undefined;
    if (this.userNotificationRecorder) {
      try {
        const res = await this.userNotificationRecorder(input);
        if (
          typeof res === 'object' &&
          res !== null &&
          'id' in res &&
          typeof (res as { id?: unknown }).id === 'string'
        ) {
          persistedId = (res as { id: string }).id;
        }
      } catch (error) {
        const reason =
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'User notification persist error';
        this.logger.warn('Non-fatal user notification persistence error', {
          type: input.type,
          userId: input.userId,
          reason,
        });
      }
    }

    if (
      this.pushService?.isFcmConfigured() &&
      (input.targetRole === 'customer' || input.targetRole === 'driver')
    ) {
      const dedupKey =
        options?.pushDedupKey ??
        `${input.type}:${input.userId}:${input.rideId ?? persistedId ?? 'none'}`;
      try {
        await this.pushService.enqueueAndDispatchPush({
          sourceType: 'ride_event',
          sourceId: persistedId ?? dedupKey,
          dedupKey,
          targetUserId: input.userId,
          targetRole: input.targetRole,
          notificationType: input.type,
          category: input.category,
          preferenceKey: options?.preferenceKey ?? 'rideUpdates',
          titleEn: input.titleEn,
          titleMr: input.titleMr,
          bodyEn: input.bodyEn,
          bodyMr: input.bodyMr,
          rideId: input.rideId,
          deepLink: input.deepLink,
        });
      } catch (error) {
        const reason =
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'FCM dispatch error';
        this.logger.warn('Non-fatal FCM push dispatch error', {
          type: input.type,
          userId: input.userId,
          reason,
        });
      }
    }
  }

  private requireOtpSecret(): string {
    if (!this.otpHashSecret) {
      throw new AppError(
        'Verification security secret is not configured.',
        503,
        'AUTH_SECRETS_NOT_CONFIGURED',
      );
    }
    return this.otpHashSecret;
  }

  private async enforceRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
    message: string,
  ): Promise<void> {
    const res = await this.rideRedisStore.consumeRateLimit(
      scope,
      identifier,
      limit,
      windowSeconds,
    );
    if (!res.allowed) {
      throw new AppError(message, 429, 'RATE_LIMIT_EXCEEDED');
    }
  }

  public async updateDriverLiveLocation(params: {
    auth: AuthenticatedRequestContext;
    latitude: number;
    longitude: number;
    recordedAtMs?: number;
  }): Promise<LiveLocationUpdateResult> {
    const nowMs = this.nowProvider();
    if (
      params.recordedAtMs !== undefined &&
      nowMs - params.recordedAtMs > LOCATION_HARD_STALE_MAX_AGE_MS
    ) {
      throw new AppError(
        'Location update is older than the 60-second staleness cutoff.',
        400,
        'STALE_LOCATION_REJECTED',
      );
    }

    const driver = await this.driverService.assertApprovedDriverForOnlineOperations(
      params.auth.userId,
    );
    if (driver.availability !== 'online') {
      throw new AppError(
        'Driver must be online before publishing live dispatch location.',
        403,
        'DRIVER_OFFLINE',
      );
    }

    const stored = await this.rideRedisStore.updateDriverLocation({
      driverId: driver.id,
      userId: driver.userId,
      latitude: params.latitude,
      longitude: params.longitude,
    });

    const activeRide = await this.rideRepo.findActiveRideForDriverUser(
      driver.userId,
    );
    if (!activeRide) {
      return {
        ...stored,
        broadcasted: false,
        broadcastReason: 'no_active_ride',
      };
    }

    const previous = this.lastLocationBroadcasts.get(driver.id);
    if (previous && previous.rideId === activeRide.id) {
      const sameCoordinates =
        Math.abs(stored.latitude - previous.latitude) < 1e-5 &&
        Math.abs(stored.longitude - previous.longitude) < 1e-5;
      if (sameCoordinates) {
        return {
          ...stored,
          broadcasted: false,
          broadcastReason: 'duplicate_coordinates',
        };
      }
      if (nowMs - previous.broadcastAtMs < this.locationBroadcastIntervalMs) {
        return {
          ...stored,
          broadcasted: false,
          broadcastReason: 'throttled_interval',
        };
      }
    }

    this.lastLocationBroadcasts.set(driver.id, {
      rideId: activeRide.id,
      latitude: stored.latitude,
      longitude: stored.longitude,
      broadcastAtMs: nowMs,
    });

    await this.safeNotify('driver_location', () =>
      this.realtimeNotifier.emitDriverLocationToCustomer({
        rideId: activeRide.id,
        customerId: activeRide.customerUserId,
        driverId: driver.id,
        latitude: stored.latitude,
        longitude: stored.longitude,
        h3Index: stored.h3Index,
        timestamp: new Date(stored.updatedAtMs).toISOString(),
      }),
    );

    return {
      ...stored,
      broadcasted: true,
    };
  }

  private async dispatchNextBatch(
    ride: RideRecord,
    excludedDriverIds: string[],
    requestId?: string,
  ): Promise<{ ride: RideRecord; batch: RideDispatchBatchRecord | null }> {
    const nearby = await this.rideRedisStore.findNearbyEligibleLocations({
      pickupLatitude: ride.pickup.latitude,
      pickupLongitude: ride.pickup.longitude,
    });

    const distanceByDriverId = new Map<string, number>();
    for (const candidate of nearby) {
      distanceByDriverId.set(candidate.driverId, candidate.distanceKm);
    }

    const excludedSet = new Set(excludedDriverIds);
    const filteredCandidateIds = nearby
      .filter((c) => c.userId !== ride.customerUserId && !excludedSet.has(c.driverId))
      .map((c) => c.driverId);

    const eligibleProfiles =
      await this.profileBridge.filterEligibleOnlineApprovedDrivers(
        filteredCandidateIds,
      );
    const busyDriverUserIds = new Set(
      await this.rideRepo.findBusyDriverUserIds(
        eligibleProfiles.map((p) => p.userId),
      ),
    );
    const eligibleMap = new Map(
      eligibleProfiles
        .filter((p) => !busyDriverUserIds.has(p.userId))
        .map((p) => [p.driverId, p] as const),
    );

    // Preserve H3 geodesic proximity ordering while guaranteeing strictly approved,
    // online, non-suspended Driver accounts from Profile DB.
    const rankedBatch: DispatchDriverSnapshot[] = [];
    for (const id of filteredCandidateIds) {
      const profile = eligibleMap.get(id);
      if (profile) {
        rankedBatch.push(profile);
        if (rankedBatch.length >= this.batchSize) {
          break;
        }
      }
    }

    if (rankedBatch.length === 0) {
      const updated =
        (await this.rideRepo.markRideNoDriverAvailable({
          rideId: ride.id,
          requestId,
        })) ?? (await this.rideRepo.findRideById(ride.id))!;
      this.logger.info('No eligible drivers remaining; marked ride unavailable', {
        rideId: ride.id,
      });
      await this.safeNotify('no_driver_available', () =>
        this.realtimeNotifier.emitCustomerRideStatus({
          rideId: updated.id,
          customerUserId: updated.customerUserId,
          status: updated.status,
          timestamp: new Date(this.nowProvider()).toISOString(),
        }),
      );
      await this.recordUserNotification(
        {
          userId: updated.customerUserId,
          targetRole: 'customer',
          type: 'systemAlert',
          category: 'rides',
          titleEn: 'No Drivers Available Nearby',
          titleMr: 'जवळपास कोणतेही चालक उपलब्ध नाहीत',
          bodyEn: `No drivers could accept ride ${updated.rideCode} right now. Please try booking again.`,
          bodyMr: `सध्या राइड ${updated.rideCode} साठी कोणताही चालक उपलब्ध नाही. कृपया पुन्हा प्रयत्न करा.`,
          rideId: updated.id,
        },
        {
          pushDedupKey: `ride_no_driver:${updated.id}`,
          preferenceKey: 'rideUpdates',
        },
      );
      return { ride: updated, batch: null };
    }

    const nowMs = this.nowProvider();
    const dispatchedAt = new Date(nowMs);
    const expiresAt = new Date(nowMs + this.batchWindowSeconds * 1000);
    const batch = await this.rideRepo.createDispatchBatch({
      rideId: ride.id,
      batchNumber: ride.activeBatchNumber + 1,
      driverIds: rankedBatch.map((d) => d.driverId),
      driverUserIds: rankedBatch.map((d) => d.userId),
      dispatchedAt,
      expiresAt,
    });

    await this.rideRedisStore.addRideOfferToDrivers(ride.id, batch.driverIds);
    const refreshedRide = (await this.rideRepo.findRideById(ride.id)) ?? ride;

    this.logger.info('Dispatched ride request batch', {
      rideId: ride.id,
      batchNumber: batch.batchNumber,
      driverCount: batch.driverIds.length,
    });

    const driverDistancesKm: Record<string, number> = {};
    for (const driverId of batch.driverIds) {
      const dKm = distanceByDriverId.get(driverId);
      if (dKm !== undefined) {
        driverDistancesKm[driverId] = dKm;
      }
    }

    await Promise.all([
      this.safeNotify('dispatch_batch', () =>
        this.realtimeNotifier.emitDispatchBatch({
          ride: refreshedRide,
          batch,
          driverView: toDriverRideView(refreshedRide),
          responseWindowSeconds: this.batchWindowSeconds,
          driverDistancesKm,
        }),
      ),
      this.safeNotify('dispatch_customer_status', () =>
        this.realtimeNotifier.emitCustomerRideStatus({
          rideId: refreshedRide.id,
          customerUserId: refreshedRide.customerUserId,
          status: refreshedRide.status,
          batchNumber: batch.batchNumber,
          nextBatchDispatched: batch.batchNumber > 1,
          timestamp: dispatchedAt.toISOString(),
        }),
      ),
      ...batch.driverUserIds.map((driverUid) =>
        this.recordUserNotification(
          {
            userId: driverUid,
            targetRole: 'driver',
            type: 'rideBooked',
            category: 'rides',
            titleEn: 'New Ride Request Nearby!',
            titleMr: 'जवळपास नवीन राइड विनंती!',
            bodyEn: `Pickup: ${refreshedRide.pickup.placeName} → Drop: ${refreshedRide.destination.placeName} (₹${refreshedRide.suggestedFare}).`,
            bodyMr: `पिकअप: ${refreshedRide.pickup.placeName} → ड्रॉप: ${refreshedRide.destination.placeName} (₹${refreshedRide.suggestedFare}).`,
            rideId: refreshedRide.id,
          },
          {
            pushDedupKey: `ride_req:${refreshedRide.id}:b${batch.batchNumber}:${driverUid}`,
            preferenceKey: 'bookingAlerts',
          },
        ),
      ),
    ]);

    return { ride: refreshedRide, batch };
  }

  public async advanceDispatchIfExpired(
    ride: RideRecord,
    requestId?: string,
  ): Promise<RideRecord> {
    if (ride.status !== 'searching') {
      return ride;
    }

    const activeBatch = await this.rideRepo.findActiveBatchForRide(ride.id);
    if (!activeBatch) {
      const { ride: updated } = await this.dispatchNextBatch(
        ride,
        ride.attemptedDriverIds,
        requestId,
      );
      return updated;
    }

    const nowMs = this.nowProvider();
    const batchExpiresMs = new Date(activeBatch.expiresAt).getTime();
    const allDeclined =
      activeBatch.driverIds.length > 0 &&
      activeBatch.driverIds.every((id) =>
        activeBatch.declinedDriverIds.includes(id),
      );

    if (nowMs < batchExpiresMs && !allDeclined) {
      return ride;
    }

    const closed = await this.rideRepo.closeBatchIfStillActive({
      batchId: activeBatch.id,
      nextStatus: allDeclined ? 'declined' : 'expired',
    });

    await this.rideRedisStore.removeRideOfferFromDrivers(
      ride.id,
      activeBatch.driverIds,
    );

    if (!closed) {
      return (await this.rideRepo.findRideById(ride.id)) ?? ride;
    }

    await this.safeNotify('dispatch_batch_expired', () =>
      this.realtimeNotifier.emitDispatchExpired({
        rideId: ride.id,
        batchNumber: activeBatch.batchNumber,
        driverUserIds: activeBatch.driverUserIds,
        reason: allDeclined ? 'declined' : 'expired',
        expiredAt: new Date(nowMs).toISOString(),
      }),
    );

    const latestRide = (await this.rideRepo.findRideById(ride.id)) ?? ride;
    if (latestRide.status !== 'searching') {
      return latestRide;
    }

    const excluded = Array.from(
      new Set([...latestRide.attemptedDriverIds, ...activeBatch.driverIds]),
    );
    const { ride: nextRide } = await this.dispatchNextBatch(
      latestRide,
      excluded,
      requestId,
    );
    return nextRide;
  }

  public async createRide(params: {
    auth: AuthenticatedRequestContext;
    pickup: RideLocationPoint;
    destination: RideLocationPoint;
    passengerCount: number;
    paymentMethod: PaymentMethod;
    offeredFare?: number;
    idempotencyKey?: string;
    ipAddress: string;
    requestId?: string;
  }): Promise<{ ride: CustomerRideViewDto; idempotentReplay: boolean }> {
    await this.enforceRateLimit(
      'ride_create_ip',
      params.ipAddress,
      20,
      900,
      'Too many ride booking requests. Please wait and try again.',
    );
    await this.enforceRateLimit(
      'ride_create_user',
      params.auth.userId,
      10,
      900,
      'Too many ride booking requests for this account.',
    );

    const payloadDigest = sha256Hex(
      JSON.stringify({
        pickup: params.pickup,
        destination: params.destination,
        passengerCount: params.passengerCount,
        paymentMethod: params.paymentMethod,
        offeredFare: params.offeredFare ?? null,
      }),
    );

    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'create_ride',
        params.auth.userId,
        params.idempotencyKey,
      );
      if (cached) {
        if (cached.payloadHash !== payloadDigest) {
          throw new AppError(
            'Idempotency key reused with a different ride request payload.',
            409,
            'IDEMPOTENCY_CONFLICT',
          );
        }
        return {
          ride: cached.responseBody as CustomerRideViewDto,
          idempotentReplay: true,
        };
      }

      const existingDbRide = await this.rideRepo.findRideByIdempotencyKey(
        params.auth.userId,
        params.idempotencyKey,
      );
      if (existingDbRide) {
        const dto = toCustomerRideView(existingDbRide);
        return { ride: dto, idempotentReplay: true };
      }
    }

    const existingActiveRide = await this.rideRepo.findActiveRideForCustomer(
      params.auth.userId,
    );
    if (existingActiveRide) {
      throw new AppError(
        'You already have an active ride. Complete or cancel it before booking another ride.',
        409,
        'ACTIVE_RIDE_EXISTS',
      );
    }

    const distanceKm = haversineDistanceKm(
      params.pickup.latitude,
      params.pickup.longitude,
      params.destination.latitude,
      params.destination.longitude,
    );
    const fareBreakdown = calculateServerFare(distanceKm);

    const created = await this.rideRepo.createRide({
      customerUserId: params.auth.userId,
      customerName: params.auth.user.name,
      customerPhone: params.auth.user.phone,
      pickup: params.pickup,
      destination: params.destination,
      distanceKm: fareBreakdown.distanceKm,
      passengerCount: params.passengerCount,
      suggestedFare: fareBreakdown.cashRoundedFare,
      customerProposedFare: params.offeredFare,
      paymentMethod: params.paymentMethod,
      createIdempotencyKey: params.idempotencyKey,
      requestId: params.requestId,
    });

    let dispatchedRide: RideRecord;
    try {
      const result = await this.dispatchNextBatch(
        created,
        [],
        params.requestId,
      );
      dispatchedRide = result.ride;
    } catch (error) {
      await this.rideRepo.rollbackOrphanedSearchingRide(created.id);
      throw error;
    }

    const view = toCustomerRideView(dispatchedRide);

    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'create_ride',
        params.auth.userId,
        params.idempotencyKey,
        {
          payloadHash: payloadDigest,
          statusCode: 201,
          responseBody: view,
        },
      );
    }

    return { ride: view, idempotentReplay: false };
  }

  public async getActiveRide(params: {
    auth: AuthenticatedRequestContext;
    requestId?: string;
  }): Promise<CustomerRideViewDto | DriverRideViewDto | null> {
    if (params.auth.role === 'driver') {
      const driverRide = await this.rideRepo.findActiveRideForDriverUser(
        params.auth.userId,
      );
      return driverRide ? toDriverRideView(driverRide) : null;
    }

    let ride = await this.rideRepo.findActiveRideForCustomer(
      params.auth.userId,
    );
    if (!ride) {
      return null;
    }

    if (ride.status === 'searching') {
      ride = await this.advanceDispatchIfExpired(ride, params.requestId);
      if (
        ride.status === 'no_driver_available' ||
        ride.status === 'cancelled' ||
        ride.status === 'completed'
      ) {
        return null;
      }
    }

    let plainCode: string | undefined;
    if (
      ride.status === 'driver_arrived' &&
      !ride.arrivalCodeVerified &&
      this.otpHashSecret
    ) {
      const arrivalRec = await this.rideRedisStore.getArrivalCode(ride.id);
      if (arrivalRec && this.nowProvider() <= arrivalRec.expiresAtMs) {
        plainCode =
          this.rideRedisStore.decryptArrivalCodeForCustomer(
            arrivalRec.encryptedCodeForCustomer,
            this.otpHashSecret,
          ) ?? undefined;
      }
    }
    return toCustomerRideView(ride, plainCode);
  }

  public async getRideById(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    requestId?: string;
  }): Promise<CustomerRideViewDto | DriverRideViewDto> {
    let ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }

    const isCustomerOwner = ride.customerUserId === params.auth.userId;
    const isAssignedDriver = ride.driverUserId === params.auth.userId;
    if (!isCustomerOwner && !isAssignedDriver) {
      throw new AppError(
        'You do not have access to this ride.',
        403,
        'FORBIDDEN',
      );
    }

    if (ride.status === 'searching') {
      ride = await this.advanceDispatchIfExpired(ride, params.requestId);
    }

    if (isCustomerOwner) {
      let plainCode: string | undefined;
      if (
        ride.status === 'driver_arrived' &&
        !ride.arrivalCodeVerified &&
        this.otpHashSecret
      ) {
        const arrivalRec = await this.rideRedisStore.getArrivalCode(ride.id);
        if (arrivalRec && this.nowProvider() <= arrivalRec.expiresAtMs) {
          plainCode =
            this.rideRedisStore.decryptArrivalCodeForCustomer(
              arrivalRec.encryptedCodeForCustomer,
              this.otpHashSecret,
            ) ?? undefined;
        }
      }
      return toCustomerRideView(ride, plainCode);
    }

    return toDriverRideView(ride);
  }

  public async listMyRides(params: {
    auth: AuthenticatedRequestContext;
    scope: 'active' | 'archived';
  }): Promise<Array<CustomerRideViewDto | DriverRideViewDto>> {
    const participantRole: 'customer' | 'driver' =
      params.auth.role === 'driver' ? 'driver' : 'customer';

    const rides = await this.rideRepo.listRidesForParticipant({
      userId: params.auth.userId,
      role: participantRole,
      scope: params.scope,
    });

    if (participantRole === 'driver') {
      return rides.map(toDriverRideView);
    }
    return rides.map((r) => toCustomerRideView(r));
  }

  public async getDriverPendingRequests(params: {
    auth: AuthenticatedRequestContext;
    requestId?: string;
  }): Promise<{
    locationRefreshRecommended: boolean;
    locationStale: boolean;
    requests: DriverRideViewDto[];
  }> {
    const driver = await this.driverService.assertApprovedDriverForOnlineOperations(
      params.auth.userId,
    );
    const freshness = await this.rideRedisStore.getDriverLocationFreshness(
      driver.id,
    );

    const existingActiveRide = await this.rideRepo.findActiveRideForDriverUser(
      driver.userId,
    );
    if (existingActiveRide) {
      return {
        locationRefreshRecommended: freshness.locationRefreshRecommended,
        locationStale: freshness.isStale,
        requests: [],
      };
    }

    const offeredIds = await this.rideRedisStore.getActiveOfferRideIds(driver.id);
    if (offeredIds.length === 0) {
      return {
        locationRefreshRecommended: freshness.locationRefreshRecommended,
        locationStale: freshness.isStale,
        requests: [],
      };
    }

    const rides = await this.rideRepo.findRidesByIds(offeredIds);
    const activeOffers: DriverRideViewDto[] = [];
    const staleOfferRideIds: string[] = [];

    for (const initialRide of rides) {
      if (initialRide.status !== 'searching') {
        staleOfferRideIds.push(initialRide.id);
        continue;
      }

      const ride = await this.advanceDispatchIfExpired(
        initialRide,
        params.requestId,
      );
      if (ride.status !== 'searching' || !ride.activeBatchId) {
        staleOfferRideIds.push(ride.id);
        continue;
      }

      const batch = await this.rideRepo.findBatchById(ride.activeBatchId);
      if (
        !batch ||
        batch.status !== 'active' ||
        this.nowProvider() >= new Date(batch.expiresAt).getTime() ||
        !batch.driverIds.includes(driver.id) ||
        batch.declinedDriverIds.includes(driver.id)
      ) {
        staleOfferRideIds.push(ride.id);
        continue;
      }

      activeOffers.push(toDriverRideView(ride));
    }

    if (staleOfferRideIds.length > 0) {
      await Promise.all(
        staleOfferRideIds.map((rid) =>
          this.rideRedisStore.removeRideOfferFromDrivers(rid, [driver.id]),
        ),
      );
    }

    return {
      locationRefreshRecommended: freshness.locationRefreshRecommended,
      locationStale: freshness.isStale,
      requests: activeOffers,
    };
  }

  public async acceptRide(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    agreedFare?: number;
    idempotencyKey?: string;
    requestId?: string;
  }): Promise<DriverRideViewDto> {
    const driver = await this.driverService.assertApprovedDriverForOnlineOperations(
      params.auth.userId,
    );
    if (driver.availability !== 'online') {
      throw new AppError(
        'Driver must be online to accept ride requests.',
        403,
        'DRIVER_OFFLINE',
      );
    }

    const existingActiveRide = await this.rideRepo.findActiveRideForDriverUser(
      driver.userId,
    );
    if (existingActiveRide && existingActiveRide.id !== params.rideId) {
      throw new AppError(
        'Complete or cancel your current active ride before accepting another ride.',
        409,
        'DRIVER_ACTIVE_RIDE_EXISTS',
      );
    }

    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'accept_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
      );
      if (cached) {
        return cached.responseBody as DriverRideViewDto;
      }
    }

    let ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }

    if (ride.status === 'searching') {
      ride = await this.advanceDispatchIfExpired(ride, params.requestId);
    }

    if (ride.status !== 'searching' || !ride.activeBatchId) {
      throw new AppError(
        'Ride is no longer available for acceptance.',
        409,
        'RIDE_ALREADY_ASSIGNED',
      );
    }

    const activeBatch = await this.rideRepo.findBatchById(ride.activeBatchId);
    if (
      !activeBatch ||
      activeBatch.status !== 'active' ||
      this.nowProvider() >= new Date(activeBatch.expiresAt).getTime()
    ) {
      throw new AppError(
        'Dispatch batch window has expired.',
        409,
        'DISPATCH_BATCH_EXPIRED',
      );
    }

    if (
      !activeBatch.driverIds.includes(driver.id) ||
      activeBatch.declinedDriverIds.includes(driver.id)
    ) {
      throw new AppError(
        'This ride request is not dispatched to your account.',
        403,
        'NOT_DISPATCHED_TO_DRIVER',
      );
    }

    const expectedTargetFare = ride.customerProposedFare ?? ride.suggestedFare;
    if (
      params.agreedFare !== undefined &&
      params.agreedFare !== expectedTargetFare
    ) {
      throw new AppError(
        'Agreed fare must match the customer-confirmed or calculated fare.',
        400,
        'FARE_AGREEMENT_MISMATCH',
      );
    }

    const assignedRide = await this.rideRepo.acceptRideAtomically({
      rideId: ride.id,
      batchId: activeBatch.id,
      driver: {
        driverId: driver.id,
        userId: driver.userId,
        name: driver.name,
        phone: driver.phone,
        autoNumber: driver.autoNumber,
        rating: driver.rating,
        upiId: driver.upiId,
      },
      agreedFare: expectedTargetFare,
      acceptedAt: new Date(this.nowProvider()),
      requestId: params.requestId,
    });

    // Clear this ride from all invited drivers' active request queues cleanly.
    const cleanupDrivers = Array.from(
      new Set([...assignedRide.attemptedDriverIds, ...activeBatch.driverIds]),
    );
    await this.rideRedisStore.removeRideOfferFromDrivers(ride.id, cleanupDrivers);

    const otherBatchDriverUserIds = activeBatch.driverUserIds.filter(
      (uid) => uid !== driver.userId,
    );
    await Promise.all([
      this.safeNotify('driver_accepted', () =>
        this.realtimeNotifier.emitDriverAccepted({ ride: assignedRide }),
      ),
      this.safeNotify('batch_superseded_on_accept', () =>
        this.realtimeNotifier.emitDispatchExpired({
          rideId: assignedRide.id,
          batchNumber: activeBatch.batchNumber,
          driverUserIds: otherBatchDriverUserIds,
          reason: 'accepted_by_other',
          expiredAt:
            assignedRide.acceptedAt ?? new Date(this.nowProvider()).toISOString(),
        }),
      ),
      this.recordUserNotification(
        {
          userId: assignedRide.customerUserId,
          targetRole: 'customer',
          type: 'driverAccepted',
          category: 'rides',
          titleEn: 'Driver Accepted Your Ride!',
          titleMr: 'चालकाने तुमची राइड स्वीकारली!',
          bodyEn: `${driver.name} (${driver.autoNumber}) is on the way to ${assignedRide.pickup.placeName}.`,
          bodyMr: `${driver.name} (${driver.autoNumber}) ${assignedRide.pickup.placeName} येथे येत आहेत.`,
          rideId: assignedRide.id,
        },
        {
          pushDedupKey: `ride_accepted:${assignedRide.id}`,
          preferenceKey: 'rideUpdates',
        },
      ),
    ]);

    const view = toDriverRideView(assignedRide);
    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'accept_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
        {
          payloadHash: sha256Hex(params.rideId),
          statusCode: 200,
          responseBody: view,
        },
      );
    }

    return view;
  }

  public async declineRide(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    requestId?: string;
  }): Promise<{ status: string }> {
    const driver = await this.driverService.assertApprovedDriverForOnlineOperations(
      params.auth.userId,
    );

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }

    const updatedBatch = await this.rideRepo.recordDriverDeclineOnActiveBatch({
      rideId: ride.id,
      driverId: driver.id,
    });
    if (!updatedBatch) {
      throw new AppError(
        'No active dispatch request found for this Driver.',
        409,
        'DISPATCH_BATCH_EXPIRED',
      );
    }

    await this.rideRedisStore.removeRideOfferFromDrivers(ride.id, [driver.id]);
    await this.advanceDispatchIfExpired(ride, params.requestId);

    return { status: 'declined' };
  }

  public async markDriverArrived(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    idempotencyKey?: string;
    requestId?: string;
  }): Promise<DriverRideViewDto> {
    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'arrived',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
      );
      if (cached) {
        return cached.responseBody as DriverRideViewDto;
      }
    }

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (ride.driverUserId !== params.auth.userId) {
      throw new AppError(
        'Only the assigned Driver can mark arrival for this ride.',
        403,
        'FORBIDDEN',
      );
    }
    if (ride.status !== 'driver_assigned' && ride.status !== 'driver_arriving') {
      throw new AppError(
        `Cannot mark driver arrived from ride status '${ride.status}'.`,
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    const secret = this.requireOtpSecret();
    const nowMs = this.nowProvider();
    const code = generateNumericOtp(4);
    const codeHash = hashOtp(
      secret,
      'ride_arrival',
      `${ride.id}:${ride.driverUserId}`,
      code,
    );
    const encryptedCodeForCustomer =
      this.rideRedisStore.encryptArrivalCodeForCustomer(code, secret);
    const expiresAtMs = nowMs + this.arrivalCodeTtlSeconds * 1000;

    await this.rideRedisStore.saveArrivalCode(
      ride.id,
      {
        codeHash,
        encryptedCodeForCustomer,
        attempts: 0,
        maxAttempts: ARRIVAL_CODE_MAX_ATTEMPTS,
        driverId: ride.driverId ?? '',
        driverUserId: params.auth.userId,
        expiresAtMs,
      },
      this.arrivalCodeTtlSeconds,
    );

    const updated = await this.rideRepo.markDriverArrivedAtomically({
      rideId: ride.id,
      driverUserId: params.auth.userId,
      arrivalCodeHash: codeHash,
      arrivalCodeExpiresAt: new Date(expiresAtMs),
      arrivedAt: new Date(nowMs),
      requestId: params.requestId,
    });

    if (!updated) {
      await this.rideRedisStore.deleteArrivalCode(ride.id);
      throw new AppError(
        'Unable to mark ride as arrived in its current state.',
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await this.safeNotify('driver_arrived', () =>
      this.realtimeNotifier.emitDriverArrived({
        ride: updated,
        timestamp: updated.arrivedAt ?? new Date(nowMs).toISOString(),
      }),
    );
    await this.recordUserNotification(
      {
        userId: updated.customerUserId,
        targetRole: 'customer',
        type: 'driverArrived',
        category: 'rides',
        titleEn: 'Driver Arrived at Pickup!',
        titleMr: 'चालक पिकअप स्थानावर पोहोचले!',
        bodyEn: `${updated.driverName ?? 'Your driver'} (${updated.autoNumber ?? ''}) has arrived. Share your arrival verification code to start the ride.`,
        bodyMr: `${updated.driverName ?? 'तुमचे चालक'} पिकअप स्थानावर पोहोचले आहेत. राइड सुरू करण्यासाठी कोड शेअर करा.`,
        rideId: updated.id,
      },
      {
        pushDedupKey: `ride_arrived:${updated.id}`,
        preferenceKey: 'rideUpdates',
      },
    );

    const view = toDriverRideView(updated);
    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'arrived',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
        {
          payloadHash: sha256Hex(params.rideId),
          statusCode: 200,
          responseBody: view,
        },
      );
    }

    return view;
  }

  public async verifyArrivalCode(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    code: string;
    requestId?: string;
  }): Promise<DriverRideViewDto> {
    await this.enforceRateLimit(
      'arrival_verify_user',
      `${params.auth.userId}:${params.rideId}`,
      15,
      300,
      'Too many arrival verification attempts.',
    );

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (ride.driverUserId !== params.auth.userId) {
      throw new AppError(
        'Only the assigned Driver can verify the arrival code.',
        403,
        'FORBIDDEN',
      );
    }
    if (ride.arrivalCodeVerified) {
      throw new AppError(
        'Arrival code has already been verified for this ride.',
        409,
        'ARRIVAL_CODE_ALREADY_VERIFIED',
      );
    }
    if (ride.status !== 'driver_arrived') {
      throw new AppError(
        `Arrival verification is not allowed when ride status is '${ride.status}'.`,
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    const arrivalRec = await this.rideRedisStore.getArrivalCode(ride.id);
    if (!arrivalRec || arrivalRec.driverUserId !== params.auth.userId) {
      const latest = await this.rideRepo.findRideById(ride.id);
      if (latest?.arrivalCodeVerified) {
        throw new AppError(
          'Arrival code has already been verified for this ride.',
          409,
          'ARRIVAL_CODE_ALREADY_VERIFIED',
        );
      }
      throw new AppError(
        'Arrival verification code has expired.',
        401,
        'ARRIVAL_CODE_EXPIRED',
      );
    }

    if (this.nowProvider() > arrivalRec.expiresAtMs) {
      await this.rideRedisStore.deleteArrivalCode(ride.id);
      throw new AppError(
        'Arrival verification code has expired.',
        401,
        'ARRIVAL_CODE_EXPIRED',
      );
    }

    if (arrivalRec.attempts >= arrivalRec.maxAttempts) {
      await this.rideRedisStore.deleteArrivalCode(ride.id);
      throw new AppError(
        'Maximum arrival code verification attempts exceeded.',
        429,
        'ARRIVAL_CODE_MAX_ATTEMPTS_EXCEEDED',
      );
    }

    const secret = this.requireOtpSecret();
    const isMatch = verifyOtpDigest(
      secret,
      'ride_arrival',
      `${ride.id}:${params.auth.userId}`,
      params.code.trim(),
      arrivalRec.codeHash,
    );

    if (!isMatch) {
      const remainingSec = Math.max(
        1,
        Math.ceil((arrivalRec.expiresAtMs - this.nowProvider()) / 1000),
      );
      const nextAttempts = await this.rideRedisStore.incrementArrivalAttempt(
        ride.id,
        remainingSec,
      );
      if (nextAttempts >= arrivalRec.maxAttempts) {
        await this.rideRedisStore.deleteArrivalCode(ride.id);
        throw new AppError(
          'Maximum arrival code verification attempts exceeded.',
          429,
          'ARRIVAL_CODE_MAX_ATTEMPTS_EXCEEDED',
        );
      }
      await this.rideRedisStore.saveArrivalCode(
        ride.id,
        { ...arrivalRec, attempts: nextAttempts },
        remainingSec,
      );
      throw new AppError(
        'Incorrect arrival verification code.',
        401,
        'INVALID_ARRIVAL_CODE',
      );
    }

    // Atomic DB gate executes BEFORE/WITH single-use Redis cleanup so concurrent
    // valid verification requests cannot both win.
    const updated = await this.rideRepo.markArrivalCodeVerifiedAtomically({
      rideId: ride.id,
      driverUserId: params.auth.userId,
      verifiedAt: new Date(this.nowProvider()),
      requestId: params.requestId,
    });
    if (!updated) {
      const latest = await this.rideRepo.findRideById(ride.id);
      if (latest?.arrivalCodeVerified) {
        throw new AppError(
          'Arrival code has already been verified for this ride.',
          409,
          'ARRIVAL_CODE_ALREADY_VERIFIED',
        );
      }
      throw new AppError(
        'Arrival verification could not be applied to current ride state.',
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await this.rideRedisStore.deleteArrivalCode(ride.id);
    await this.safeNotify('arrival_code_verified', () =>
      this.realtimeNotifier.emitArrivalCodeVerified({
        ride: updated,
        verifiedAt:
          updated.arrivalCodeVerifiedAt ??
          new Date(this.nowProvider()).toISOString(),
      }),
    );
    await this.recordUserNotification(
      {
        userId: updated.customerUserId,
        targetRole: 'customer',
        type: 'systemAlert',
        category: 'rides',
        titleEn: 'Arrival Code Verified',
        titleMr: 'आगमन कोड पडताळला गेला',
        bodyEn: `Your driver verified the arrival code for ride ${updated.rideCode}.`,
        bodyMr: `राइड ${updated.rideCode} साठी आगमन कोड पडताळला गेला आहे.`,
        rideId: updated.id,
      },
      {
        pushDedupKey: `ride_arrival_verified:${updated.id}`,
        preferenceKey: 'rideUpdates',
      },
    );
    return toDriverRideView(updated);
  }

  public async startRide(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    idempotencyKey?: string;
    requestId?: string;
  }): Promise<DriverRideViewDto> {
    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'start_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
      );
      if (cached) {
        return cached.responseBody as DriverRideViewDto;
      }
    }

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (ride.driverUserId !== params.auth.userId) {
      throw new AppError(
        'Only the assigned Driver can start this ride.',
        403,
        'FORBIDDEN',
      );
    }
    if (ride.status !== 'driver_arrived') {
      throw new AppError(
        `Cannot start ride from status '${ride.status}'.`,
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }
    if (!ride.arrivalCodeVerified) {
      throw new AppError(
        'Customer arrival verification code must be verified before starting the ride.',
        403,
        'ARRIVAL_CODE_REQUIRED',
      );
    }

    const updated = await this.rideRepo.startRideAtomically({
      rideId: ride.id,
      driverUserId: params.auth.userId,
      startedAt: new Date(this.nowProvider()),
      requestId: params.requestId,
    });
    if (!updated) {
      throw new AppError(
        'Ride could not be started in its current state.',
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await this.safeNotify('ride_started', () =>
      this.realtimeNotifier.emitRideStarted({ ride: updated }),
    );
    await this.recordUserNotification(
      {
        userId: updated.customerUserId,
        targetRole: 'customer',
        type: 'rideStarted',
        category: 'rides',
        titleEn: 'Your Ride Has Started',
        titleMr: 'तुमची राइड सुरू झाली आहे',
        bodyEn: `Heading to ${updated.destination.placeName}. Have a safe trip!`,
        bodyMr: `${updated.destination.placeName} कडे प्रवास सुरू झाला आहे. सुरक्षित प्रवास!`,
        rideId: updated.id,
      },
      {
        pushDedupKey: `ride_started:${updated.id}`,
        preferenceKey: 'rideUpdates',
      },
    );

    const view = toDriverRideView(updated);
    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'start_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
        {
          payloadHash: sha256Hex(params.rideId),
          statusCode: 200,
          responseBody: view,
        },
      );
    }

    return view;
  }

  private async syncCompletionOutbox(ride: RideRecord): Promise<void> {
    const existingOutbox = await this.rideRepo.findCompletionOutboxByRideId(
      ride.id,
    );
    if (existingOutbox?.status === 'completed') {
      return;
    }

    try {
      await this.profileBridge.incrementLifetimeCounters({
        rideId: ride.id,
        customerUserId: ride.customerUserId,
        driverId: ride.driverId ?? '',
        driverUserId: ride.driverUserId ?? '',
        finalFare: ride.finalFare ?? ride.suggestedFare,
      });
      await this.rideRepo.markCompletionOutboxCompleted(
        ride.id,
        new Date(this.nowProvider()),
      );
    } catch (error) {
      const safeMsg =
        error instanceof Error ? sanitizeLogString(error.message) : 'Counter sync failed';
      await this.rideRepo.recordCompletionOutboxFailure(ride.id, safeMsg);
      this.logger.warn('Lifetime counter outbox sync deferred for retry', {
        rideId: ride.id,
        reason: safeMsg,
      });
      throw error;
    }
  }

  public async completeRide(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    idempotencyKey?: string;
    requestId?: string;
  }): Promise<DriverRideViewDto> {
    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'complete_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
      );
      if (cached) {
        return cached.responseBody as DriverRideViewDto;
      }
    }

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (ride.driverUserId !== params.auth.userId) {
      throw new AppError(
        'Only the assigned Driver can complete this ride.',
        403,
        'FORBIDDEN',
      );
    }

    let completedRide: RideRecord;
    if (ride.status === 'completed') {
      completedRide = ride;
    } else if (ride.status === 'in_progress') {
      const transitioned = await this.rideRepo.completeRideAtomically({
        rideId: ride.id,
        driverUserId: params.auth.userId,
        completedAt: new Date(this.nowProvider()),
        requestId: params.requestId,
      });
      if (!transitioned) {
        const latest = await this.rideRepo.findRideById(ride.id);
        if (latest && latest.status === 'completed') {
          completedRide = latest;
        } else {
          throw new AppError(
            'Ride could not be completed in its current state.',
            409,
            'INVALID_STATUS_TRANSITION',
          );
        }
      } else {
        completedRide = transitioned;
        if (completedRide.driverId) {
          this.lastLocationBroadcasts.delete(completedRide.driverId);
        }
        await this.safeNotify('ride_completed', () =>
          this.realtimeNotifier.emitRideCompleted({ ride: completedRide }),
        );
        await Promise.all([
          this.recordUserNotification(
            {
              userId: completedRide.customerUserId,
              targetRole: 'customer',
              type: 'rideCompleted',
              category: 'rides',
              titleEn: 'Ride Completed',
              titleMr: 'राइड पूर्ण झाली',
              bodyEn: `Your ride ${completedRide.rideCode} is complete. Agreed fare: ₹${completedRide.finalFare ?? completedRide.agreedFare ?? completedRide.suggestedFare}. Please rate your driver!`,
              bodyMr: `तुमची राइड ${completedRide.rideCode} पूर्ण झाली आहे. कृपया चालकाला रेटिंग द्या.`,
              rideId: completedRide.id,
            },
            {
              pushDedupKey: `ride_completed:${completedRide.id}:customer`,
              preferenceKey: 'rideUpdates',
            },
          ),
          ...(completedRide.driverUserId
            ? [
                this.recordUserNotification(
                  {
                    userId: completedRide.driverUserId,
                    targetRole: 'driver',
                    type: 'rideCompleted',
                    category: 'rides',
                    titleEn: 'Ride Completed',
                    titleMr: 'राइड पूर्ण झाली',
                    bodyEn: `Ride ${completedRide.rideCode} completed. Direct fare: ₹${completedRide.finalFare ?? completedRide.agreedFare ?? completedRide.suggestedFare}.`,
                    bodyMr: `राइड ${completedRide.rideCode} पूर्ण झाली. भाडे: ₹${completedRide.finalFare ?? completedRide.agreedFare ?? completedRide.suggestedFare}.`,
                    rideId: completedRide.id,
                  },
                  {
                    pushDedupKey: `ride_completed:${completedRide.id}:driver`,
                    preferenceKey: 'rideUpdates',
                  },
                ),
              ]
            : []),
        ]);
      }
    } else {
      throw new AppError(
        `Cannot complete ride from status '${ride.status}'.`,
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await this.syncCompletionOutbox(completedRide);

    const view = toDriverRideView(completedRide);
    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'complete_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
        {
          payloadHash: sha256Hex(params.rideId),
          statusCode: 200,
          responseBody: view,
        },
      );
    }

    return view;
  }

  public async cancelRide(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    reason?: string;
    reasonCode?: string;
    idempotencyKey?: string;
    requestId?: string;
  }): Promise<CustomerRideViewDto | DriverRideViewDto> {
    await this.enforceRateLimit(
      'ride_cancel_user',
      params.auth.userId,
      15,
      3600,
      'Too many ride cancellation attempts.',
    );

    if (params.idempotencyKey) {
      const cached = await this.rideRedisStore.getIdempotencyRecord(
        'cancel_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
      );
      if (cached) {
        return cached.responseBody as CustomerRideViewDto | DriverRideViewDto;
      }
    }

    const ride = await this.rideRepo.findRideById(params.rideId);
    if (!ride) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }

    const isCustomer = ride.customerUserId === params.auth.userId;
    const isDriver = ride.driverUserId === params.auth.userId;
    if (!isCustomer && !isDriver) {
      throw new AppError(
        'You do not have permission to cancel this ride.',
        403,
        'FORBIDDEN',
      );
    }

    const actorRole: 'customer' | 'driver' = isDriver ? 'driver' : 'customer';
    const cleanReason = params.reason?.trim() || undefined;

    if (ride.status === 'driver_arrived' && (!cleanReason || cleanReason.length < 3)) {
      throw new AppError(
        'A cancellation reason is mandatory after Driver arrival.',
        400,
        'CANCELLATION_REASON_REQUIRED',
      );
    }

    const activeBatch = ride.activeBatchId
      ? await this.rideRepo.findBatchById(ride.activeBatchId)
      : null;

    const cancelled = await this.rideRepo.cancelRideAtomically({
      rideId: ride.id,
      actorUserId: params.auth.userId,
      actorRole,
      reason: cleanReason,
      reasonCode: params.reasonCode?.trim() || undefined,
      cancelledAt: new Date(this.nowProvider()),
      requestId: params.requestId,
    });

    if (!cancelled) {
      throw new AppError(
        `Ride cannot be cancelled from status '${ride.status}'.`,
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    const cleanupDriverIds = Array.from(
      new Set([
        ...cancelled.attemptedDriverIds,
        ...(activeBatch?.driverIds ?? []),
      ]),
    );
    await Promise.all([
      this.rideRedisStore.removeRideOfferFromDrivers(ride.id, cleanupDriverIds),
      this.rideRedisStore.deleteArrivalCode(ride.id),
    ]);

    if (cancelled.driverId) {
      this.lastLocationBroadcasts.delete(cancelled.driverId);
    }

    await Promise.all([
      this.safeNotify('ride_cancelled', () =>
        this.realtimeNotifier.emitRideCancelled({
          ride: cancelled,
          actorRole,
          actorUserId: params.auth.userId,
          reasonCode: params.reasonCode?.trim() || undefined,
          reason: cleanReason,
        }),
      ),
      activeBatch && activeBatch.driverUserIds.length > 0
        ? this.safeNotify('batch_cancelled', () =>
            this.realtimeNotifier.emitDispatchExpired({
              rideId: cancelled.id,
              batchNumber: activeBatch.batchNumber,
              driverUserIds: activeBatch.driverUserIds,
              reason: 'cancelled',
              expiredAt:
                cancelled.cancelledAt ??
                new Date(this.nowProvider()).toISOString(),
            }),
          )
        : Promise.resolve(),
      actorRole === 'driver'
        ? this.recordUserNotification(
            {
              userId: cancelled.customerUserId,
              targetRole: 'customer',
              type: 'rideCancelled',
              category: 'rides',
              titleEn: 'Ride Cancelled by Driver',
              titleMr: 'चालकाने राइड रद्द केली',
              bodyEn: cleanReason
                ? `Your ride ${cancelled.rideCode} was cancelled: ${cleanReason}`
                : `Your ride ${cancelled.rideCode} was cancelled by the driver.`,
              bodyMr: `तुमची राइड ${cancelled.rideCode} चालकाने रद्द केली.`,
              rideId: cancelled.id,
            },
            {
              pushDedupKey: `ride_cancelled:${cancelled.id}:customer`,
              preferenceKey: 'rideUpdates',
            },
          )
        : cancelled.driverUserId
          ? this.recordUserNotification(
              {
                userId: cancelled.driverUserId,
                targetRole: 'driver',
                type: 'rideCancelled',
                category: 'rides',
                titleEn: 'Ride Cancelled by Customer',
                titleMr: 'ग्राहकाने राइड रद्द केली',
                bodyEn: cleanReason
                  ? `Ride ${cancelled.rideCode} was cancelled: ${cleanReason}`
                  : `Ride ${cancelled.rideCode} was cancelled by the customer.`,
                bodyMr: `राइड ${cancelled.rideCode} ग्राहकाने रद्द केली.`,
                rideId: cancelled.id,
              },
              {
                pushDedupKey: `ride_cancelled:${cancelled.id}:driver`,
                preferenceKey: 'rideUpdates',
              },
            )
          : Promise.resolve(),
    ]);

    const windowStart = new Date(
      this.nowProvider() - this.suspiciousCancelWindowHours * 60 * 60 * 1000,
    );
    const cancellationsInWindow = await this.rideRepo.countRecentCancellations(
      params.auth.userId,
      windowStart,
    );

    if (cancellationsInWindow >= this.suspiciousCancelThreshold) {
      const alert = {
        type: 'suspicious_cancellations' as const,
        actorUserId: params.auth.userId,
        actorRole,
        rideId: ride.id,
        cancellationsInWindow,
        windowHours: this.suspiciousCancelWindowHours,
        createdAt: new Date(this.nowProvider()).toISOString(),
      };
      await this.adminAlertNotifier.notifySuspiciousCancellations(alert);
      await this.safeNotify('admin_suspicious_cancellation', () =>
        this.realtimeNotifier.emitAdminSuspiciousCancellationAlert(alert),
      );
    }

    const view =
      actorRole === 'driver'
        ? toDriverRideView(cancelled)
        : toCustomerRideView(cancelled);

    if (params.idempotencyKey) {
      await this.rideRedisStore.saveIdempotencyRecord(
        'cancel_ride',
        params.auth.userId,
        `${params.rideId}:${params.idempotencyKey}`,
        {
          payloadHash: sha256Hex(params.rideId),
          statusCode: 200,
          responseBody: view,
        },
      );
    }

    return view;
  }

  public async processExpiredDispatchBatches(limit = 25): Promise<{
    scanned: number;
    advanced: number;
  }> {
    const now = new Date(this.nowProvider());
    const expiredRideIds = await this.rideRepo.findExpiredActiveBatchRideIds(
      now,
      Math.max(1, limit),
    );
    let advanced = 0;

    for (const rideId of expiredRideIds) {
      const ride = await this.rideRepo.findRideById(rideId);
      if (!ride || ride.status !== 'searching') {
        continue;
      }
      const prevBatch = ride.activeBatchNumber;
      const updated = await this.advanceDispatchIfExpired(
        ride,
        `worker-dispatch:${rideId}`,
      );
      if (
        updated.activeBatchNumber !== prevBatch ||
        updated.status !== 'searching'
      ) {
        advanced += 1;
      }
    }

    return { scanned: expiredRideIds.length, advanced };
  }

  public async processPendingCompletionOutboxes(options: {
    workerId: string;
    maxAttempts: number;
    retryBaseDelayMs: number;
    lockTtlMs: number;
    limit?: number;
  }): Promise<{
    claimed: number;
    completed: number;
    failed: number;
    exhausted: number;
  }> {
    const nowMs = this.nowProvider();
    const claimed = await this.rideRepo.claimPendingCompletionOutboxes({
      now: new Date(nowMs),
      lockUntil: new Date(nowMs + options.lockTtlMs),
      workerId: options.workerId,
      maxAttempts: options.maxAttempts,
      limit: options.limit ?? 20,
    });

    let completed = 0;
    let failed = 0;
    let exhausted = 0;

    for (const outbox of claimed) {
      try {
        await this.profileBridge.incrementLifetimeCounters({
          rideId: outbox.rideId,
          customerUserId: outbox.customerUserId,
          driverId: outbox.driverId,
          driverUserId: outbox.driverUserId,
          finalFare: outbox.finalFare,
        });
        await this.rideRepo.markCompletionOutboxCompleted(
          outbox.rideId,
          new Date(this.nowProvider()),
        );
        completed += 1;
      } catch (error) {
        const safeMsg =
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'Outbox counter sync failed';
        const nextAttempts = outbox.attempts + 1;
        const isExhausted = nextAttempts >= options.maxAttempts;
        const backoffMs = Math.min(
          300_000,
          options.retryBaseDelayMs * Math.pow(2, outbox.attempts),
        );
        await this.rideRepo.recordCompletionOutboxFailure(
          outbox.rideId,
          safeMsg,
          {
            exhausted: isExhausted,
            nextRetryAt: isExhausted
              ? undefined
              : new Date(this.nowProvider() + backoffMs),
          },
        );
        if (isExhausted) {
          exhausted += 1;
          this.logger.error(
            'Completion outbox exhausted max retry attempts; manual inspection required',
            {
              rideId: outbox.rideId,
              attempts: nextAttempts,
              reason: safeMsg,
            },
          );
        } else {
          failed += 1;
        }
      }
    }

    return {
      claimed: claimed.length,
      completed,
      failed,
      exhausted,
    };
  }

  public async submitRideRating(params: {
    auth: AuthenticatedRequestContext;
    rideId: string;
    ratingValue: number;
    reviewText?: string;
    requestId?: string;
  }): Promise<{ rating: RideRatingDto; ride: CustomerRideViewDto }> {
    await this.enforceRateLimit(
      'ride_rating_user',
      params.auth.userId,
      15,
      3600,
      'Too many ride rating submissions.',
    );

    if (!this.rideRepo.submitRideRatingAtomically) {
      throw new AppError(
        'Ride rating storage is unavailable.',
        503,
        'RATING_UNAVAILABLE',
      );
    }

    const existing = await this.rideRepo.findRideById(params.rideId);
    if (!existing) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (existing.customerUserId !== params.auth.userId) {
      throw new AppError(
        'Only the ride customer can submit a rating.',
        403,
        'FORBIDDEN',
      );
    }
    if (existing.status !== 'completed') {
      throw new AppError(
        'Ratings can only be submitted after ride completion.',
        409,
        'RIDE_NOT_COMPLETED',
      );
    }
    if (existing.ratingGiven !== undefined && existing.ratingGiven !== null) {
      throw new AppError(
        'This ride has already been rated.',
        409,
        'RIDE_ALREADY_RATED',
      );
    }

    const ratingId = `rat_${crypto.randomUUID()}`;
    const ratedAt = new Date(this.nowProvider());
    const cleanReview = params.reviewText?.trim() || undefined;

    const updated = await this.rideRepo.submitRideRatingAtomically({
      rideId: existing.id,
      customerUserId: params.auth.userId,
      ratingId,
      ratingValue: params.ratingValue,
      reviewText: cleanReview,
      ratedAt,
    });

    if (!updated) {
      throw new AppError(
        'This ride has already been rated or is not eligible.',
        409,
        'RIDE_ALREADY_RATED',
      );
    }

    if (updated.ride.driverId && this.profileBridge.updateDriverAverageRating) {
      try {
        await this.profileBridge.updateDriverAverageRating(
          updated.ride.driverId,
          updated.averageRating,
        );
      } catch (error) {
        const msg =
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'Driver average rating update failed';
        this.logger.warn('Failed to sync Driver average rating in Profile DB', {
          rideId: updated.ride.id,
          driverId: updated.ride.driverId,
          reason: msg,
        });
      }
    }

    const rating: RideRatingDto = {
      ratingId: updated.ride.ratingId ?? ratingId,
      rideId: updated.ride.id,
      customerId: updated.ride.customerUserId,
      driverId: updated.ride.driverId ?? '',
      ratingValue: updated.ride.ratingGiven ?? params.ratingValue,
      ...(updated.ride.ratingComment ? { reviewText: updated.ride.ratingComment } : {}),
      ratingCreatedAt: updated.ride.ratingCreatedAt ?? ratedAt.toISOString(),
    };

    return {
      rating,
      ride: toCustomerRideView(updated.ride),
    };
  }
}

