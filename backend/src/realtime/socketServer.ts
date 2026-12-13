import type http from 'node:http';
import { Server as SocketIoServer, type Socket } from 'socket.io';
import { z } from 'zod';
import { type Logger, sanitizeLogString } from '../logs/logger';
import { type AuthMiddlewareHandlers } from '../middleware/authMiddleware';
import { type DriverProfileRecord } from '../modules/drivers/driver.types';
import {
  type RideRepository,
  toCustomerRideView,
  toDriverRideView,
} from '../modules/rides/ride.repository';
import { type RideService } from '../modules/rides/ride.service';
import {
  type CustomerRideViewDto,
  type DriverRideViewDto,
  type RideDispatchBatchRecord,
  type RideRecord,
  type RideStatus,
  type SuspiciousCancellationAlert,
} from '../modules/rides/ride.types';
import { type RideRedisStore } from '../modules/rides/rideRedisStore';
import { AppError } from '../utils/appError';
import {
  type RealtimeAdapterCapabilityReport,
  type RealtimeAdapterProvider,
  SingleInstanceRealtimeAdapterProvider,
} from './redisAdapter';
import {
  type AuthenticatedSocket,
  createSocketAuthMiddleware,
  revalidateSocketSession,
} from './socketAuth';
import {
  type ArrivalCodeVerifiedPayload,
  type CustomerDriverLocationPayload,
  type CustomerRideStatusPayload,
  type DriverAcceptedRidePayload,
  type DriverArrivalPayload,
  type IncomingRideRequestPayload,
  type RealtimeRideNotifier,
  type RideCancelledPayload,
  type RideCompletedPayload,
  type RideRequestExpiredPayload,
  type RideStartedPayload,
  type RideStateSyncPayload,
  SocketEventNames,
  SocketRoomNames,
  toCamelRideStatus,
} from './socketEvents';

const rideRoomPayloadSchema = z.object({
  rideId: z.string().trim().min(1).max(80),
});

const rideSyncPayloadSchema = z.object({
  rideId: z.string().trim().min(1).max(80).optional(),
});

const driverLocationPayloadSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timestamp: z.string().trim().optional(),
});

type SocketAckCallback = (response: Record<string, unknown>) => void;

function invokeAck(ack: unknown, payload: Record<string, unknown>): void {
  if (typeof ack === 'function') {
    (ack as SocketAckCallback)(payload);
  }
}

export class SocketRealtimeRideNotifier implements RealtimeRideNotifier {
  private io: SocketIoServer | null = null;
  private readonly logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  public bindServer(io: SocketIoServer | null): void {
    this.io = io;
  }

  private safeEmit(
    rooms: string | string[],
    event: string,
    payload: unknown,
    meta: Record<string, unknown>,
  ): void {
    if (!this.io) {
      return;
    }
    try {
      const targets = Array.isArray(rooms) ? rooms.filter(Boolean) : [rooms];
      if (targets.length === 0) {
        return;
      }
      this.io.to(targets).emit(event, payload);
    } catch (error) {
      const reason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Socket emit failure';
      this.logger.warn('Failed to emit Socket.IO ride event', {
        event,
        reason,
        ...meta,
      });
    }
  }

  public async emitDispatchBatch(params: {
    ride: RideRecord;
    batch: RideDispatchBatchRecord;
    driverView: DriverRideViewDto;
    responseWindowSeconds: number;
    driverDistancesKm?: Record<string, number>;
  }): Promise<void> {
    if (!this.io) {
      return;
    }

    for (let i = 0; i < params.batch.driverUserIds.length; i++) {
      const driverUserId = params.batch.driverUserIds[i];
      const driverId = params.batch.driverIds[i];
      if (!driverUserId) {
        continue;
      }
      const payload: IncomingRideRequestPayload = {
        ride: params.driverView,
        batchNumber: params.batch.batchNumber,
        batchSize: params.batch.driverIds.length,
        responseWindowSeconds: params.responseWindowSeconds,
        expiresAt: params.batch.expiresAt,
        ...(driverId && params.driverDistancesKm?.[driverId] !== undefined
          ? { distanceToPickupKm: params.driverDistancesKm[driverId] }
          : {}),
      };
      this.safeEmit(
        SocketRoomNames.user(driverUserId),
        SocketEventNames.RIDE_REQUEST,
        payload,
        { rideId: params.ride.id, batchNumber: params.batch.batchNumber },
      );
    }
  }

  public async emitDispatchExpired(params: {
    rideId: string;
    batchNumber: number;
    driverUserIds: string[];
    reason: 'expired' | 'declined' | 'accepted_by_other' | 'cancelled';
    expiredAt: string;
  }): Promise<void> {
    if (!this.io) {
      return;
    }

    const payload: RideRequestExpiredPayload = {
      rideId: params.rideId,
      batchNumber: params.batchNumber,
      reason: params.reason,
      expiredAt: params.expiredAt,
    };

    for (const driverUserId of params.driverUserIds) {
      if (!driverUserId) {
        continue;
      }
      this.safeEmit(
        SocketRoomNames.user(driverUserId),
        SocketEventNames.RIDE_REQUEST_EXPIRED,
        payload,
        { rideId: params.rideId, batchNumber: params.batchNumber },
      );
    }
  }

  public async emitCustomerRideStatus(params: {
    rideId: string;
    customerUserId: string;
    status: RideStatus;
    batchNumber?: number;
    nextBatchDispatched?: boolean;
    timestamp: string;
  }): Promise<void> {
    const payload: CustomerRideStatusPayload = {
      rideId: params.rideId,
      customerId: params.customerUserId,
      status: toCamelRideStatus(params.status),
      ...(params.batchNumber !== undefined
        ? { batchNumber: params.batchNumber }
        : {}),
      ...(params.nextBatchDispatched !== undefined
        ? { nextBatchDispatched: params.nextBatchDispatched }
        : {}),
      timestamp: params.timestamp,
    };

    this.safeEmit(
      [
        SocketRoomNames.user(params.customerUserId),
        SocketRoomNames.rideCustomer(params.rideId),
      ],
      SocketEventNames.RIDE_STATUS,
      payload,
      { rideId: params.rideId, status: params.status },
    );
  }

  public async emitDriverAccepted(params: {
    ride: RideRecord;
  }): Promise<void> {
    const ride = params.ride;
    if (!ride.driverId || !ride.driverName || !ride.driverPhone || !ride.autoNumber) {
      return;
    }

    const payload: DriverAcceptedRidePayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      driverId: ride.driverId,
      driverName: ride.driverName,
      driverPhone: ride.driverPhone,
      autoNumber: ride.autoNumber,
      ...(ride.driverRating !== undefined ? { driverRating: ride.driverRating } : {}),
      ...(ride.driverUpiId ? { driverUpiId: ride.driverUpiId } : {}),
      acceptedAt: ride.acceptedAt ?? new Date().toISOString(),
    };

    this.safeEmit(
      [
        SocketRoomNames.user(ride.customerUserId),
        SocketRoomNames.rideCustomer(ride.id),
      ],
      SocketEventNames.RIDE_ACCEPTED,
      payload,
      { rideId: ride.id, driverId: ride.driverId },
    );
  }

  public async emitDriverLocationToCustomer(
    payload: CustomerDriverLocationPayload,
  ): Promise<void> {
    this.safeEmit(
      [
        SocketRoomNames.user(payload.customerId),
        SocketRoomNames.rideCustomer(payload.rideId),
      ],
      SocketEventNames.RIDE_DRIVER_LOCATION,
      payload,
      { rideId: payload.rideId, driverId: payload.driverId },
    );
  }

  public async emitDriverArrived(params: {
    ride: RideRecord;
    timestamp: string;
  }): Promise<void> {
    const ride = params.ride;
    if (!ride.driverId) {
      return;
    }

    const payload: DriverArrivalPayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      driverId: ride.driverId,
      status: 'driverArrived',
      ...(ride.arrivalCodeExpiresAt
        ? { arrivalCodeExpiresAt: ride.arrivalCodeExpiresAt }
        : {}),
      timestamp: params.timestamp,
    };

    // Never send arrival verification code in driver events or socket broadcast logs.
    this.safeEmit(
      [
        SocketRoomNames.user(ride.customerUserId),
        SocketRoomNames.rideCustomer(ride.id),
      ],
      SocketEventNames.RIDE_DRIVER_ARRIVED,
      payload,
      { rideId: ride.id, driverId: ride.driverId },
    );
  }

  public async emitArrivalCodeVerified(params: {
    ride: RideRecord;
    verifiedAt: string;
  }): Promise<void> {
    const ride = params.ride;
    if (!ride.driverId || !ride.driverUserId) {
      return;
    }

    const payload: ArrivalCodeVerifiedPayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      driverId: ride.driverId,
      arrivalCodeVerified: true,
      verifiedAt: params.verifiedAt,
    };

    this.safeEmit(
      [
        SocketRoomNames.user(ride.customerUserId),
        SocketRoomNames.user(ride.driverUserId),
        SocketRoomNames.ride(ride.id),
      ],
      SocketEventNames.RIDE_ARRIVAL_VERIFIED,
      payload,
      { rideId: ride.id },
    );
  }

  public async emitRideStarted(params: {
    ride: RideRecord;
  }): Promise<void> {
    const ride = params.ride;
    if (!ride.driverId || !ride.driverUserId) {
      return;
    }

    const payload: RideStartedPayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      driverId: ride.driverId,
      startedAt: ride.startedAt ?? new Date().toISOString(),
    };

    this.safeEmit(
      [
        SocketRoomNames.user(ride.customerUserId),
        SocketRoomNames.user(ride.driverUserId),
        SocketRoomNames.ride(ride.id),
      ],
      SocketEventNames.RIDE_STARTED,
      payload,
      { rideId: ride.id },
    );
  }

  public async emitRideCompleted(params: {
    ride: RideRecord;
  }): Promise<void> {
    const ride = params.ride;
    if (!ride.driverId || !ride.driverUserId) {
      return;
    }

    const payload: RideCompletedPayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      driverId: ride.driverId,
      finalFare: ride.finalFare ?? ride.agreedFare ?? ride.suggestedFare,
      paymentStatus: ride.paymentStatus,
      completedAt: ride.completedAt ?? new Date().toISOString(),
    };

    this.safeEmit(
      [
        SocketRoomNames.user(ride.customerUserId),
        SocketRoomNames.user(ride.driverUserId),
        SocketRoomNames.ride(ride.id),
      ],
      SocketEventNames.RIDE_COMPLETED,
      payload,
      { rideId: ride.id },
    );
  }

  public async emitRideCancelled(params: {
    ride: RideRecord;
    actorRole: 'customer' | 'driver';
    actorUserId: string;
    reasonCode?: string;
    reason?: string;
  }): Promise<void> {
    const ride = params.ride;
    const payload: RideCancelledPayload = {
      rideId: ride.id,
      customerId: ride.customerUserId,
      ...(ride.driverId ? { driverId: ride.driverId } : {}),
      cancelledByRole: params.actorRole,
      cancelledByUserId: params.actorUserId,
      ...(params.reasonCode ? { reasonCode: params.reasonCode } : {}),
      reason: params.reason ?? ride.cancelReason ?? 'Cancelled',
      cancelledAt: ride.cancelledAt ?? new Date().toISOString(),
    };

    const targets = [
      SocketRoomNames.user(ride.customerUserId),
      SocketRoomNames.ride(ride.id),
      ...(ride.driverUserId ? [SocketRoomNames.user(ride.driverUserId)] : []),
    ];

    this.safeEmit(targets, SocketEventNames.RIDE_CANCELLED, payload, {
      rideId: ride.id,
      actorRole: params.actorRole,
    });
  }

  public async emitAdminSuspiciousCancellationAlert(
    alert: SuspiciousCancellationAlert,
  ): Promise<void> {
    this.safeEmit(
      SocketRoomNames.adminAlerts,
      SocketEventNames.ADMIN_ALERT,
      alert,
      { rideId: alert.rideId, actorRole: alert.actorRole },
    );
  }
}

export interface DharRideSocketServerOptions {
  httpServer: http.Server;
  corsAllowedOrigins: string[];
  authMiddleware: AuthMiddlewareHandlers;
  rideRepo: RideRepository;
  rideRedisStore: RideRedisStore;
  rideService: RideService;
  notifier: SocketRealtimeRideNotifier;
  findDriverByUserId?: (userId: string) => Promise<DriverProfileRecord | null>;
  adapterProvider?: RealtimeAdapterProvider;
  logger: Logger;
  secretForArrivalCodeDecryption?: string;
}

export class DharRideSocketServer {
  private readonly io: SocketIoServer;
  private readonly authMiddleware: AuthMiddlewareHandlers;
  private readonly rideRepo: RideRepository;
  private readonly rideRedisStore: RideRedisStore;
  private readonly rideService: RideService;
  private readonly notifier: SocketRealtimeRideNotifier;
  private readonly findDriverByUserId?: (
    userId: string,
  ) => Promise<DriverProfileRecord | null>;
  private readonly adapterProvider: RealtimeAdapterProvider;
  private readonly logger: Logger;
  private readonly secretForArrivalCodeDecryption?: string;

  constructor(options: DharRideSocketServerOptions) {
    this.authMiddleware = options.authMiddleware;
    this.rideRepo = options.rideRepo;
    this.rideRedisStore = options.rideRedisStore;
    this.rideService = options.rideService;
    this.notifier = options.notifier;
    this.findDriverByUserId = options.findDriverByUserId;
    this.adapterProvider =
      options.adapterProvider ??
      new SingleInstanceRealtimeAdapterProvider({ logger: options.logger });
    this.logger = options.logger;
    this.secretForArrivalCodeDecryption = options.secretForArrivalCodeDecryption;

    this.io = new SocketIoServer(options.httpServer, {
      cors: {
        origin: (origin, callback) => {
          if (!origin) {
            callback(null, true);
            return;
          }
          if (options.corsAllowedOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(new Error('Origin is not allowed by Socket.IO CORS policy'));
        },
        credentials: true,
        methods: ['GET', 'POST'],
      },
      transports: ['websocket', 'polling'],
      serveClient: false,
    });

    this.io.use(
      createSocketAuthMiddleware({
        authMiddleware: this.authMiddleware,
        findDriverByUserId: this.findDriverByUserId,
        logger: this.logger,
      }),
    );

    this.io.on('connection', (socket: Socket) => {
      void this.handleConnection(socket as AuthenticatedSocket);
    });

    this.notifier.bindServer(this.io);
  }

  public async initialize(): Promise<void> {
    await this.adapterProvider.attachToServer(this.io);
  }

  public getCapabilityReport(): RealtimeAdapterCapabilityReport {
    return this.adapterProvider.getCapabilityReport();
  }

  public getIoServer(): SocketIoServer {
    return this.io;
  }

  private async handleConnection(socket: AuthenticatedSocket): Promise<void> {
    const { auth, driverId } = socket.data;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    await socket.join(SocketRoomNames.user(auth.userId));
    if (auth.role === 'driver' && driverId) {
      await socket.join(SocketRoomNames.driver(driverId));
    }
    if (
      auth.role === 'admin' &&
      auth.amr.includes('pwd') &&
      auth.amr.includes('otp')
    ) {
      await socket.join(SocketRoomNames.adminAlerts);
    }

    socket.on(
      SocketEventNames.RIDE_JOIN,
      async (rawPayload: unknown, ack?: unknown) => {
        await this.handleJoinRideRoom(socket, rawPayload, ack);
      },
    );

    socket.on(
      SocketEventNames.RIDE_LEAVE,
      async (rawPayload: unknown, ack?: unknown) => {
        await this.handleLeaveRideRoom(socket, rawPayload, ack);
      },
    );

    socket.on(
      SocketEventNames.RIDE_SYNC,
      async (rawPayload: unknown, ack?: unknown) => {
        await this.handleRideSync(socket, rawPayload, ack);
      },
    );

    socket.on(
      SocketEventNames.DRIVER_LOCATION,
      async (rawPayload: unknown, ack?: unknown) => {
        await this.handleDriverLocation(socket, rawPayload, ack);
      },
    );
  }

  private async handleJoinRideRoom(
    socket: AuthenticatedSocket,
    rawPayload: unknown,
    ack: unknown,
  ): Promise<void> {
    const auth = await revalidateSocketSession({
      socket,
      authMiddleware: this.authMiddleware,
      logger: this.logger,
    });
    if (!auth) {
      invokeAck(ack, {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Session is invalid or revoked.',
      });
      return;
    }

    const parsed = rideRoomPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      invokeAck(ack, {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'Valid rideId is required.',
      });
      return;
    }

    const { rideId } = parsed.data;
    const ride = await this.rideRepo.findRideById(rideId);
    if (!ride) {
      invokeAck(ack, {
        ok: false,
        code: 'RIDE_NOT_FOUND',
        message: 'Ride not found.',
      });
      return;
    }

    const isCustomerOwner =
      auth.role === 'customer' && ride.customerUserId === auth.userId;
    const isAssignedDriver =
      auth.role === 'driver' && ride.driverUserId === auth.userId;
    const isAuthorizedAdmin =
      auth.role === 'admin' &&
      auth.amr.includes('pwd') &&
      auth.amr.includes('otp');

    if (!isCustomerOwner && !isAssignedDriver && !isAuthorizedAdmin) {
      this.logger.warn('Blocked unauthorized Socket.IO ride room join attempt', {
        userId: auth.userId,
        role: auth.role,
        rideId,
      });
      invokeAck(ack, {
        ok: false,
        code: 'FORBIDDEN',
        message: 'You are not authorized to join this ride room.',
      });
      return;
    }

    await socket.join(SocketRoomNames.ride(rideId));
    if (isCustomerOwner) {
      await socket.join(SocketRoomNames.rideCustomer(rideId));
    }

    invokeAck(ack, { ok: true, rideId });
  }

  private async handleLeaveRideRoom(
    socket: AuthenticatedSocket,
    rawPayload: unknown,
    ack: unknown,
  ): Promise<void> {
    const parsed = rideRoomPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      invokeAck(ack, {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'Valid rideId is required.',
      });
      return;
    }

    const { rideId } = parsed.data;
    await socket.leave(SocketRoomNames.ride(rideId));
    await socket.leave(SocketRoomNames.rideCustomer(rideId));
    invokeAck(ack, { ok: true, rideId });
  }

  private async handleRideSync(
    socket: AuthenticatedSocket,
    rawPayload: unknown,
    ack: unknown,
  ): Promise<void> {
    const auth = await revalidateSocketSession({
      socket,
      authMiddleware: this.authMiddleware,
      logger: this.logger,
    });
    if (!auth) {
      invokeAck(ack, {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Session is invalid or revoked.',
      });
      return;
    }

    const parsed = rideSyncPayloadSchema.safeParse(rawPayload ?? {});
    if (!parsed.success) {
      invokeAck(ack, {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'Malformed ride sync request.',
      });
      return;
    }

    let ride: RideRecord | null = null;
    if (parsed.data.rideId) {
      const candidate = await this.rideRepo.findRideById(parsed.data.rideId);
      if (!candidate) {
        invokeAck(ack, {
          ok: false,
          code: 'RIDE_NOT_FOUND',
          message: 'Ride not found.',
        });
        return;
      }
      const allowed =
        auth.role === 'admin' ||
        candidate.customerUserId === auth.userId ||
        candidate.driverUserId === auth.userId;
      if (!allowed) {
        invokeAck(ack, {
          ok: false,
          code: 'FORBIDDEN',
          message: 'You are not authorized to sync this ride.',
        });
        return;
      }
      ride = candidate;
    } else if (auth.role === 'customer') {
      ride = await this.rideRepo.findActiveRideForCustomer(auth.userId);
    } else if (auth.role === 'driver') {
      ride = await this.rideRepo.findActiveRideForDriverUser(auth.userId);
    }

    let view: CustomerRideViewDto | DriverRideViewDto | null = null;
    let driverLocation: RideStateSyncPayload['driverLocation'];

    if (ride) {
      if (auth.role === 'driver' && ride.driverUserId === auth.userId) {
        view = toDriverRideView(ride);
      } else {
        let arrivalCode: string | undefined;
        if (
          auth.role === 'customer' &&
          ride.customerUserId === auth.userId &&
          ride.status === 'driver_arrived' &&
          !ride.arrivalCodeVerified &&
          this.secretForArrivalCodeDecryption
        ) {
          const arrivalRec = await this.rideRedisStore.getArrivalCode(ride.id);
          if (arrivalRec) {
            arrivalCode =
              this.rideRedisStore.decryptArrivalCodeForCustomer(
                arrivalRec.encryptedCodeForCustomer,
                this.secretForArrivalCodeDecryption,
              ) ?? undefined;
          }
        }
        view = toCustomerRideView(ride, arrivalCode);

        if (
          ride.driverId &&
          ['driver_assigned', 'driver_arriving', 'driver_arrived', 'in_progress'].includes(
            ride.status,
          )
        ) {
          const liveLoc = await this.rideRedisStore.getDriverLocation(ride.driverId);
          if (liveLoc) {
            driverLocation = {
              rideId: ride.id,
              driverId: ride.driverId,
              latitude: liveLoc.latitude,
              longitude: liveLoc.longitude,
              h3Index: liveLoc.h3Index,
              timestamp: new Date(liveLoc.updatedAtMs).toISOString(),
            };
          }
        }
      }
    }

    const payload: RideStateSyncPayload = {
      ride: view,
      ...(driverLocation ? { driverLocation } : {}),
      syncedAt: new Date().toISOString(),
    };

    invokeAck(ack, { ok: true, data: payload });
  }

  private async handleDriverLocation(
    socket: AuthenticatedSocket,
    rawPayload: unknown,
    ack: unknown,
  ): Promise<void> {
    const auth = await revalidateSocketSession({
      socket,
      authMiddleware: this.authMiddleware,
      logger: this.logger,
    });
    if (!auth) {
      invokeAck(ack, {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Session is invalid or revoked.',
      });
      return;
    }

    if (auth.role !== 'driver') {
      invokeAck(ack, {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Only authenticated Drivers can submit driver location updates.',
      });
      return;
    }

    const parsed = driverLocationPayloadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      invokeAck(ack, {
        ok: false,
        code: 'INVALID_COORDINATES',
        message: 'Invalid GPS coordinates provided.',
      });
      return;
    }

    let recordedAtMs: number | undefined;
    if (parsed.data.timestamp) {
      const ts = Date.parse(parsed.data.timestamp);
      if (Number.isNaN(ts)) {
        invokeAck(ack, {
          ok: false,
          code: 'INVALID_TIMESTAMP',
          message: 'Location timestamp must be valid ISO-8601.',
        });
        return;
      }
      recordedAtMs = ts;
    }

    try {
      const result = await this.rideService.updateDriverLiveLocation({
        auth,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        recordedAtMs,
      });
      invokeAck(ack, { ok: true, data: result });
    } catch (error) {
      const appErr =
        error instanceof AppError
          ? error
          : new AppError('Failed to update driver location.', 500, 'INTERNAL_ERROR');
      invokeAck(ack, {
        ok: false,
        code: appErr.code,
        message: appErr.message,
      });
    }
  }

  public async disconnectUser(userId: string, reason = 'session_revoked'): Promise<void> {
    const sockets = await this.io.in(SocketRoomNames.user(userId)).fetchSockets();
    for (const s of sockets) {
      s.emit('auth:session_revoked', { reason });
      s.disconnect(true);
    }
  }

  public async disconnectSession(
    sessionId: string,
    reason = 'session_revoked',
  ): Promise<void> {
    const sockets = await this.io.fetchSockets();
    for (const s of sockets) {
      const socketData = s.data as { auth?: { sessionId?: string } };
      if (socketData.auth?.sessionId === sessionId) {
        s.emit('auth:session_revoked', { reason });
        s.disconnect(true);
      }
    }
  }

  public async close(): Promise<void> {
    this.notifier.bindServer(null);
    await new Promise<void>((resolve) => {
      this.io.close(() => resolve());
    });
    await this.adapterProvider.close();
  }
}
