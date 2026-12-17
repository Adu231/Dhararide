import crypto from 'node:crypto';
import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import {
  getRideDbModels,
  type RideCompletionOutboxDocument,
  type RideDocument,
  type RideDispatchBatchDocument,
} from './ride.models';
import {
  type CustomerRideViewDto,
  type DriverRideViewDto,
  type PaymentMethod,
  type RideCompletionOutboxRecord,
  type RideDispatchBatchRecord,
  type RideLocationPoint,
  type RideRecord,
  type SuspiciousCancellationAlert,
} from './ride.types';

export interface CreateRideInput {
  customerUserId: string;
  customerName: string;
  customerPhone: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  distanceKm: number;
  passengerCount: number;
  suggestedFare: number;
  customerProposedFare?: number;
  paymentMethod: PaymentMethod;
  createIdempotencyKey?: string;
  requestId?: string;
}

export interface DispatchDriverSnapshot {
  driverId: string;
  userId: string;
  name: string;
  phone: string;
  autoNumber: string;
  rating: number;
  upiId?: string;
}

export interface RideRepository {
  createRide(input: CreateRideInput): Promise<RideRecord>;
  rollbackOrphanedSearchingRide(rideId: string): Promise<void>;
  findRideById(rideId: string): Promise<RideRecord | null>;
  findRideByIdempotencyKey(
    customerUserId: string,
    idempotencyKey: string,
  ): Promise<RideRecord | null>;
  findActiveRideForCustomer(customerUserId: string): Promise<RideRecord | null>;
  findActiveRideForDriverUser(driverUserId: string): Promise<RideRecord | null>;
  findBusyDriverUserIds(driverUserIds: string[]): Promise<string[]>;
  listRidesForParticipant(params: {
    userId: string;
    role: 'customer' | 'driver';
    scope: 'active' | 'archived';
  }): Promise<RideRecord[]>;
  findRidesByIds(rideIds: string[]): Promise<RideRecord[]>;

  createDispatchBatch(params: {
    rideId: string;
    batchNumber: number;
    driverIds: string[];
    driverUserIds: string[];
    dispatchedAt: Date;
    expiresAt: Date;
  }): Promise<RideDispatchBatchRecord>;
  findBatchById(batchId: string): Promise<RideDispatchBatchRecord | null>;
  findActiveBatchForRide(rideId: string): Promise<RideDispatchBatchRecord | null>;
  findExpiredActiveBatchRideIds(now: Date, limit: number): Promise<string[]>;
  closeBatchIfStillActive(params: {
    batchId: string;
    nextStatus: 'expired' | 'declined' | 'cancelled';
  }): Promise<boolean>;
  recordDriverDeclineOnActiveBatch(params: {
    rideId: string;
    driverId: string;
  }): Promise<RideDispatchBatchRecord | null>;
  markRideNoDriverAvailable(params: {
    rideId: string;
    requestId?: string;
  }): Promise<RideRecord | null>;

  acceptRideAtomically(params: {
    rideId: string;
    batchId: string;
    driver: DispatchDriverSnapshot;
    agreedFare: number;
    acceptedAt: Date;
    requestId?: string;
  }): Promise<RideRecord>;

  markDriverArrivedAtomically(params: {
    rideId: string;
    driverUserId: string;
    arrivalCodeHash: string;
    arrivalCodeExpiresAt: Date;
    arrivedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null>;

  markArrivalCodeVerifiedAtomically(params: {
    rideId: string;
    driverUserId: string;
    verifiedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null>;

  startRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    startedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null>;

  completeRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    completedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null>;
  findCompletionOutboxByRideId(
    rideId: string,
  ): Promise<RideCompletionOutboxRecord | null>;
  claimPendingCompletionOutboxes(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<RideCompletionOutboxRecord[]>;
  markCompletionOutboxCompleted(rideId: string, syncedAt: Date): Promise<void>;
  recordCompletionOutboxFailure(
    rideId: string,
    errorMessage: string,
    options?: {
      nextRetryAt?: Date;
      exhausted?: boolean;
    },
  ): Promise<void>;

  cancelRideAtomically(params: {
    rideId: string;
    actorUserId: string;
    actorRole: 'customer' | 'driver';
    reason?: string;
    reasonCode?: string;
    cancelledAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null>;

  countRecentCancellations(actorUserId: string, sinceDate: Date): Promise<number>;
  saveAdminAlert(alert: SuspiciousCancellationAlert): Promise<void>;
  submitRideRatingAtomically?(params: {
    rideId: string;
    customerUserId: string;
    ratingId: string;
    ratingValue: number;
    reviewText?: string;
    ratedAt: Date;
  }): Promise<{ ride: RideRecord; averageRating: number } | null>;
}

export function toCustomerRideView(
  ride: RideRecord,
  arrivalVerificationCode?: string,
): CustomerRideViewDto {
  return {
    id: ride.id,
    rideCode: ride.rideCode,
    customerId: ride.customerUserId,
    customerName: ride.customerName,
    customerPhone: ride.customerPhone,
    ...(ride.driverId ? { driverId: ride.driverId } : {}),
    ...(ride.driverName ? { driverName: ride.driverName } : {}),
    ...(ride.driverPhone ? { driverPhone: ride.driverPhone } : {}),
    ...(ride.autoNumber ? { autoNumber: ride.autoNumber } : {}),
    ...(ride.driverRating !== undefined ? { driverRating: ride.driverRating } : {}),
    ...(ride.driverUpiId ? { driverUpiId: ride.driverUpiId } : {}),
    pickup: ride.pickup,
    destination: ride.destination,
    distanceKm: ride.distanceKm,
    passengerCount: ride.passengerCount,
    suggestedFare: ride.suggestedFare,
    ...(ride.customerProposedFare !== undefined
      ? { customerProposedFare: ride.customerProposedFare }
      : {}),
    ...(ride.agreedFare !== undefined ? { agreedFare: ride.agreedFare } : {}),
    ...(ride.finalFare !== undefined ? { finalFare: ride.finalFare } : {}),
    fareAgreementStatus: ride.fareAgreementStatus,
    paymentMethod: ride.paymentMethod,
    paymentStatus: ride.paymentStatus,
    status: ride.status,
    ...(arrivalVerificationCode ? { arrivalVerificationCode } : {}),
    ...(ride.arrivalCodeExpiresAt
      ? { arrivalCodeExpiresAt: ride.arrivalCodeExpiresAt }
      : {}),
    arrivalCodeVerified: ride.arrivalCodeVerified,
    ...(ride.cancelReason ? { cancelReason: ride.cancelReason } : {}),
    ...(ride.cancellationReasonCode
      ? { cancellationReasonCode: ride.cancellationReasonCode }
      : {}),
    ...(ride.cancelledByRole ? { cancelledByRole: ride.cancelledByRole } : {}),
    ...(ride.cancelledAt ? { cancelledAt: ride.cancelledAt } : {}),
    createdAt: ride.createdAt,
    ...(ride.acceptedAt ? { acceptedAt: ride.acceptedAt } : {}),
    ...(ride.arrivedAt ? { arrivedAt: ride.arrivedAt } : {}),
    ...(ride.startedAt ? { startedAt: ride.startedAt } : {}),
    ...(ride.completedAt ? { completedAt: ride.completedAt } : {}),
    ...(ride.ratingId ? { ratingId: ride.ratingId } : {}),
    ...(ride.ratingGiven !== undefined ? { ratingGiven: ride.ratingGiven } : {}),
    ...(ride.ratingComment && ride.reviewModerationStatus !== 'hidden'
      ? { ratingComment: ride.ratingComment }
      : {}),
    ...(ride.ratingCreatedAt ? { ratingCreatedAt: ride.ratingCreatedAt } : {}),
    ...(ride.reviewModerationStatus
      ? { reviewModerationStatus: ride.reviewModerationStatus }
      : {}),
  };
}

export function toDriverRideView(ride: RideRecord): DriverRideViewDto {
  return {
    id: ride.id,
    rideCode: ride.rideCode,
    customerId: ride.customerUserId,
    customerName: ride.customerName,
    customerPhone: ride.customerPhone,
    ...(ride.driverId ? { driverId: ride.driverId } : {}),
    ...(ride.driverName ? { driverName: ride.driverName } : {}),
    ...(ride.autoNumber ? { autoNumber: ride.autoNumber } : {}),
    pickup: ride.pickup,
    destination: ride.destination,
    distanceKm: ride.distanceKm,
    passengerCount: ride.passengerCount,
    suggestedFare: ride.suggestedFare,
    ...(ride.customerProposedFare !== undefined
      ? { customerProposedFare: ride.customerProposedFare }
      : {}),
    ...(ride.agreedFare !== undefined ? { agreedFare: ride.agreedFare } : {}),
    ...(ride.finalFare !== undefined ? { finalFare: ride.finalFare } : {}),
    fareAgreementStatus: ride.fareAgreementStatus,
    paymentMethod: ride.paymentMethod,
    paymentStatus: ride.paymentStatus,
    status: ride.status,
    ...(ride.arrivalCodeExpiresAt
      ? { arrivalCodeExpiresAt: ride.arrivalCodeExpiresAt }
      : {}),
    arrivalCodeVerified: ride.arrivalCodeVerified,
    ...(ride.cancelReason ? { cancelReason: ride.cancelReason } : {}),
    ...(ride.cancellationReasonCode
      ? { cancellationReasonCode: ride.cancellationReasonCode }
      : {}),
    ...(ride.cancelledByRole ? { cancelledByRole: ride.cancelledByRole } : {}),
    ...(ride.cancelledAt ? { cancelledAt: ride.cancelledAt } : {}),
    createdAt: ride.createdAt,
    ...(ride.acceptedAt ? { acceptedAt: ride.acceptedAt } : {}),
    ...(ride.arrivedAt ? { arrivedAt: ride.arrivedAt } : {}),
    ...(ride.startedAt ? { startedAt: ride.startedAt } : {}),
    ...(ride.completedAt ? { completedAt: ride.completedAt } : {}),
    ...(ride.ratingId ? { ratingId: ride.ratingId } : {}),
    ...(ride.ratingGiven !== undefined ? { ratingGiven: ride.ratingGiven } : {}),
    ...(ride.ratingComment && ride.reviewModerationStatus !== 'hidden'
      ? { ratingComment: ride.ratingComment }
      : {}),
    ...(ride.ratingCreatedAt ? { ratingCreatedAt: ride.ratingCreatedAt } : {}),
    ...(ride.reviewModerationStatus
      ? { reviewModerationStatus: ride.reviewModerationStatus }
      : {}),
  };
}

function mapRideDoc(doc: RideDocument): RideRecord {
  return {
    id: doc._id.toString(),
    rideCode: doc.rideCode,
    customerUserId: doc.customerUserId,
    customerName: doc.customerName,
    customerPhone: doc.customerPhone,
    driverId: doc.driverId,
    driverUserId: doc.driverUserId,
    driverName: doc.driverName,
    driverPhone: doc.driverPhone,
    autoNumber: doc.autoNumber,
    driverRating: doc.driverRating,
    driverUpiId: doc.driverUpiId,
    pickup: {
      placeName: doc.pickup.placeName,
      address: doc.pickup.address,
      latitude: doc.pickup.latitude,
      longitude: doc.pickup.longitude,
    },
    destination: {
      placeName: doc.destination.placeName,
      address: doc.destination.address,
      latitude: doc.destination.latitude,
      longitude: doc.destination.longitude,
    },
    distanceKm: doc.distanceKm,
    passengerCount: doc.passengerCount,
    suggestedFare: doc.suggestedFare,
    customerProposedFare: doc.customerProposedFare,
    agreedFare: doc.agreedFare,
    finalFare: doc.finalFare,
    fareAgreementStatus: doc.fareAgreementStatus,
    paymentMethod: doc.paymentMethod,
    paymentStatus: doc.paymentStatus,
    status: doc.status,
    activeBatchId: doc.activeBatchId,
    activeBatchNumber: doc.activeBatchNumber,
    attemptedDriverIds: [...doc.attemptedDriverIds],
    createIdempotencyKey: doc.createIdempotencyKey,
    arrivalCodeHash: doc.arrivalCodeHash,
    arrivalCodeExpiresAt: doc.arrivalCodeExpiresAt?.toISOString(),
    arrivalCodeVerified: doc.arrivalCodeVerified,
    arrivalCodeVerifiedAt: doc.arrivalCodeVerifiedAt?.toISOString(),
    cancelReason: doc.cancelReason,
    cancellationReasonCode: doc.cancellationReasonCode,
    cancelledByUserId: doc.cancelledByUserId,
    cancelledByRole: doc.cancelledByRole,
    cancelledAt: doc.cancelledAt?.toISOString(),
    previousStatusBeforeCancel: doc.previousStatusBeforeCancel,
    acceptedAt: doc.acceptedAt?.toISOString(),
    arrivedAt: doc.arrivedAt?.toISOString(),
    startedAt: doc.startedAt?.toISOString(),
    completedAt: doc.completedAt?.toISOString(),
    ratingId: doc.ratingId,
    ratingGiven: doc.ratingGiven,
    ratingComment: doc.ratingComment,
    ratingCreatedAt: doc.ratingCreatedAt?.toISOString(),
    reviewModerationStatus: doc.reviewModerationStatus,
    reviewModerationNote: doc.reviewModerationNote,
    reviewModeratedAt: doc.reviewModeratedAt?.toISOString(),
    reviewModeratedBy: doc.reviewModeratedBy,
    archiveAfter: doc.archiveAfter.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapBatchDoc(doc: RideDispatchBatchDocument): RideDispatchBatchRecord {
  return {
    id: doc._id.toString(),
    rideId: doc.rideId.toString(),
    batchNumber: doc.batchNumber,
    driverIds: [...doc.driverIds],
    driverUserIds: [...doc.driverUserIds],
    declinedDriverIds: [...doc.declinedDriverIds],
    status: doc.status,
    acceptedDriverId: doc.acceptedDriverId,
    dispatchedAt: doc.dispatchedAt.toISOString(),
    expiresAt: doc.expiresAt.toISOString(),
  };
}

function mapOutboxDoc(
  doc: RideCompletionOutboxDocument,
): RideCompletionOutboxRecord {
  return {
    id: doc._id.toString(),
    rideId: doc.rideId.toString(),
    customerUserId: doc.customerUserId,
    driverId: doc.driverId,
    driverUserId: doc.driverUserId,
    finalFare: doc.finalFare,
    status: doc.status,
    attempts: doc.attempts,
    nextRetryAt: doc.nextRetryAt?.toISOString(),
    lockedUntil: doc.lockedUntil?.toISOString(),
    lockedBy: doc.lockedBy,
    lastError: doc.lastError,
    syncedAt: doc.syncedAt?.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

const ACTIVE_RIDE_STATUSES = [
  'searching',
  'driver_assigned',
  'driver_arriving',
  'driver_arrived',
  'in_progress',
] as const;

const ASSIGNED_ACTIVE_RIDE_STATUSES = [
  'driver_assigned',
  'driver_arriving',
  'driver_arrived',
  'in_progress',
] as const;

export class MongooseRideRepository implements RideRepository {
  private readonly getConnection: () => Connection | null;

  constructor(getConnection: () => Connection | null) {
    this.getConnection = getConnection;
  }

  private getModels() {
    const conn = this.getConnection();
    if (!conn || conn.readyState !== 1) {
      throw new AppError(
        'Ride database is unavailable. Please try again later.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return getRideDbModels(conn);
  }

  public async createRide(input: CreateRideInput): Promise<RideRecord> {
    const { Ride, RideLifecycleEvent } = this.getModels();
    const now = new Date();
    const archiveAfter = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const expiresAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
    const rideCode = `RIDE-${crypto.randomInt(1000, 10000)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    let doc: RideDocument;
    try {
      doc = await Ride.create({
        rideCode,
        customerUserId: input.customerUserId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        pickup: input.pickup,
        destination: input.destination,
        distanceKm: input.distanceKm,
        passengerCount: input.passengerCount,
        suggestedFare: input.suggestedFare,
        ...(input.customerProposedFare !== undefined
          ? { customerProposedFare: input.customerProposedFare }
          : {}),
        fareAgreementStatus: 'pending',
        paymentMethod: input.paymentMethod,
        paymentStatus: 'pending',
        status: 'searching',
        activeBatchNumber: 0,
        attemptedDriverIds: [],
        ...(input.createIdempotencyKey
          ? { createIdempotencyKey: input.createIdempotencyKey }
          : {}),
        arrivalCodeVerified: false,
        archiveAfter,
        expiresAt,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(
          'You already have an active ride in progress.',
          409,
          'ACTIVE_RIDE_EXISTS',
        );
      }
      throw error;
    }

    await RideLifecycleEvent.create({
      rideId: doc._id,
      toStatus: 'searching',
      actorUserId: input.customerUserId,
      actorRole: 'customer',
      requestId: input.requestId,
    });

    return mapRideDoc(doc);
  }

  public async rollbackOrphanedSearchingRide(rideId: string): Promise<void> {
    if (!Types.ObjectId.isValid(rideId)) {
      return;
    }
    const { Ride, RideDispatchBatch, RideLifecycleEvent } = this.getModels();
    const rideObjId = new Types.ObjectId(rideId);
    const hasBatch = await RideDispatchBatch.exists({ rideId: rideObjId });
    if (hasBatch) {
      return;
    }
    const deleted = await Ride.deleteOne({
      _id: rideObjId,
      status: 'searching',
    }).exec();
    if (deleted.deletedCount === 1) {
      await RideLifecycleEvent.deleteMany({ rideId: rideObjId }).exec();
    }
  }

  public async findRideById(rideId: string): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(rideId)) {
      return null;
    }
    const { Ride } = this.getModels();
    const doc = await Ride.findById(rideId).exec();
    return doc ? mapRideDoc(doc) : null;
  }

  public async findRideByIdempotencyKey(
    customerUserId: string,
    idempotencyKey: string,
  ): Promise<RideRecord | null> {
    const { Ride } = this.getModels();
    const doc = await Ride.findOne({
      customerUserId,
      createIdempotencyKey: idempotencyKey,
    }).exec();
    return doc ? mapRideDoc(doc) : null;
  }

  public async findActiveRideForCustomer(
    customerUserId: string,
  ): Promise<RideRecord | null> {
    const { Ride } = this.getModels();
    const doc = await Ride.findOne({
      customerUserId,
      status: { $in: [...ACTIVE_RIDE_STATUSES] },
    }).exec();
    return doc ? mapRideDoc(doc) : null;
  }

  public async findActiveRideForDriverUser(
    driverUserId: string,
  ): Promise<RideRecord | null> {
    const { Ride } = this.getModels();
    const doc = await Ride.findOne({
      driverUserId,
      status: { $in: [...ASSIGNED_ACTIVE_RIDE_STATUSES] },
    }).exec();
    return doc ? mapRideDoc(doc) : null;
  }

  public async findBusyDriverUserIds(
    driverUserIds: string[],
  ): Promise<string[]> {
    if (driverUserIds.length === 0) {
      return [];
    }
    const { Ride } = this.getModels();
    const busyIds = await Ride.distinct('driverUserId', {
      driverUserId: { $in: driverUserIds },
      status: { $in: [...ASSIGNED_ACTIVE_RIDE_STATUSES] },
    }).exec();
    return busyIds.filter((id): id is string => typeof id === 'string');
  }

  public async listRidesForParticipant(params: {
    userId: string;
    role: 'customer' | 'driver';
    scope: 'active' | 'archived';
  }): Promise<RideRecord[]> {
    const { Ride } = this.getModels();
    const now = new Date();
    const ownerField =
      params.role === 'customer' ? 'customerUserId' : 'driverUserId';
    const retentionFilter =
      params.scope === 'active'
        ? { archiveAfter: { $gt: now } }
        : { archiveAfter: { $lte: now }, expiresAt: { $gt: now } };

    const docs = await Ride.find({
      [ownerField]: params.userId,
      ...retentionFilter,
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();

    return docs.map(mapRideDoc);
  }

  public async findRidesByIds(rideIds: string[]): Promise<RideRecord[]> {
    const objectIds = rideIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (objectIds.length === 0) {
      return [];
    }
    const { Ride } = this.getModels();
    const docs = await Ride.find({ _id: { $in: objectIds } }).exec();
    return docs.map(mapRideDoc);
  }

  public async createDispatchBatch(params: {
    rideId: string;
    batchNumber: number;
    driverIds: string[];
    driverUserIds: string[];
    dispatchedAt: Date;
    expiresAt: Date;
  }): Promise<RideDispatchBatchRecord> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      throw new AppError('Invalid ride ID.', 400, 'INVALID_RIDE_ID');
    }
    const { Ride, RideDispatchBatch } = this.getModels();
    const rideObjId = new Types.ObjectId(params.rideId);

    let batchDoc: RideDispatchBatchDocument;
    try {
      batchDoc = await RideDispatchBatch.create({
        rideId: rideObjId,
        batchNumber: params.batchNumber,
        driverIds: params.driverIds,
        driverUserIds: params.driverUserIds,
        declinedDriverIds: [],
        status: 'active',
        dispatchedAt: params.dispatchedAt,
        expiresAt: params.expiresAt,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existingActive = await this.findActiveBatchForRide(params.rideId);
        if (existingActive) {
          return existingActive;
        }
      }
      throw error;
    }

    await Ride.updateOne(
      { _id: rideObjId, status: 'searching' },
      {
        $set: {
          activeBatchId: batchDoc._id.toString(),
          activeBatchNumber: params.batchNumber,
        },
        $addToSet: {
          attemptedDriverIds: { $each: params.driverIds },
        },
      },
    ).exec();

    return mapBatchDoc(batchDoc);
  }

  public async findBatchById(
    batchId: string,
  ): Promise<RideDispatchBatchRecord | null> {
    if (!Types.ObjectId.isValid(batchId)) {
      return null;
    }
    const { RideDispatchBatch } = this.getModels();
    const doc = await RideDispatchBatch.findById(batchId).exec();
    return doc ? mapBatchDoc(doc) : null;
  }

  public async findActiveBatchForRide(
    rideId: string,
  ): Promise<RideDispatchBatchRecord | null> {
    if (!Types.ObjectId.isValid(rideId)) {
      return null;
    }
    const { RideDispatchBatch } = this.getModels();
    const doc = await RideDispatchBatch.findOne({
      rideId: new Types.ObjectId(rideId),
      status: 'active',
    }).exec();
    return doc ? mapBatchDoc(doc) : null;
  }

  public async findExpiredActiveBatchRideIds(
    now: Date,
    limit: number,
  ): Promise<string[]> {
    const { RideDispatchBatch } = this.getModels();
    const docs = await RideDispatchBatch.find({
      status: 'active',
      expiresAt: { $lte: now },
    })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .select({ rideId: 1 })
      .exec();
    return Array.from(new Set(docs.map((d) => d.rideId.toString())));
  }

  public async closeBatchIfStillActive(params: {
    batchId: string;
    nextStatus: 'expired' | 'declined' | 'cancelled';
  }): Promise<boolean> {
    if (!Types.ObjectId.isValid(params.batchId)) {
      return false;
    }
    const { RideDispatchBatch } = this.getModels();
    const res = await RideDispatchBatch.updateOne(
      { _id: params.batchId, status: 'active' },
      { $set: { status: params.nextStatus } },
    ).exec();
    return res.modifiedCount === 1;
  }

  public async recordDriverDeclineOnActiveBatch(params: {
    rideId: string;
    driverId: string;
  }): Promise<RideDispatchBatchRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { RideDispatchBatch } = this.getModels();
    const updated = await RideDispatchBatch.findOneAndUpdate(
      {
        rideId: new Types.ObjectId(params.rideId),
        status: 'active',
        driverIds: params.driverId,
      },
      { $addToSet: { declinedDriverIds: params.driverId } },
      { returnDocument: 'after' },
    ).exec();
    return updated ? mapBatchDoc(updated) : null;
  }

  public async markRideNoDriverAvailable(params: {
    rideId: string;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride, RideLifecycleEvent } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      { _id: params.rideId, status: 'searching' },
      {
        $set: { status: 'no_driver_available' },
        $unset: { activeBatchId: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    if (updated) {
      await RideLifecycleEvent.create({
        rideId: updated._id,
        fromStatus: 'searching',
        toStatus: 'no_driver_available',
        actorUserId: 'system',
        actorRole: 'system',
        requestId: params.requestId,
      });
    }
    return updated ? mapRideDoc(updated) : null;
  }

  public async acceptRideAtomically(params: {
    rideId: string;
    batchId: string;
    driver: DispatchDriverSnapshot;
    agreedFare: number;
    acceptedAt: Date;
    requestId?: string;
  }): Promise<RideRecord> {
    if (
      !Types.ObjectId.isValid(params.rideId) ||
      !Types.ObjectId.isValid(params.batchId)
    ) {
      throw new AppError('Invalid ride or dispatch batch identifier.', 400, 'INVALID_ID');
    }
    const {
      Ride,
      RideDispatchBatch,
      RideAssignment,
      RideLifecycleEvent,
    } = this.getModels();

    const batchUpdated = await RideDispatchBatch.findOneAndUpdate(
      {
        _id: params.batchId,
        rideId: new Types.ObjectId(params.rideId),
        status: 'active',
        driverIds: params.driver.driverId,
        expiresAt: { $gt: params.acceptedAt },
      },
      {
        $set: {
          status: 'accepted',
          acceptedDriverId: params.driver.driverId,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!batchUpdated) {
      throw new AppError(
        'Dispatch offer has expired or is no longer active.',
        409,
        'DISPATCH_BATCH_EXPIRED',
      );
    }

    const restoreBatchIfUnused = async () => {
      await RideDispatchBatch.updateOne(
        {
          _id: batchUpdated._id,
          status: 'accepted',
          acceptedDriverId: params.driver.driverId,
        },
        {
          $set: { status: 'active' },
          $unset: { acceptedDriverId: 1 },
        },
      ).exec();
    };

    try {
      await RideAssignment.create({
        rideId: new Types.ObjectId(params.rideId),
        driverId: params.driver.driverId,
        driverUserId: params.driver.userId,
        batchId: batchUpdated._id,
        agreedFare: params.agreedFare,
        assignedAt: params.acceptedAt,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(
          'This ride has already been accepted by another Driver.',
          409,
          'RIDE_ALREADY_ASSIGNED',
        );
      }
      await restoreBatchIfUnused();
      throw error;
    }

    let updatedRide: RideDocument | null = null;
    try {
      updatedRide = await Ride.findOneAndUpdate(
        {
          _id: params.rideId,
          status: 'searching',
          $or: [{ driverId: { $exists: false } }, { driverId: null }],
          activeBatchId: params.batchId,
        },
        {
          $set: {
            status: 'driver_assigned',
            driverId: params.driver.driverId,
            driverUserId: params.driver.userId,
            driverName: params.driver.name,
            driverPhone: params.driver.phone,
            autoNumber: params.driver.autoNumber,
            driverRating: params.driver.rating,
            ...(params.driver.upiId ? { driverUpiId: params.driver.upiId } : {}),
            agreedFare: params.agreedFare,
            finalFare: params.agreedFare,
            fareAgreementStatus: 'mutually_agreed',
            acceptedAt: params.acceptedAt,
          },
          $unset: { activeBatchId: 1 },
        },
        { returnDocument: 'after' },
      ).exec();
    } catch (error) {
      await RideAssignment.deleteOne({
        rideId: new Types.ObjectId(params.rideId),
        driverId: params.driver.driverId,
      }).exec();
      await restoreBatchIfUnused();
      if (isDuplicateKeyError(error)) {
        throw new AppError(
          'Driver already has another active ride in progress.',
          409,
          'DRIVER_ACTIVE_RIDE_EXISTS',
        );
      }
      throw error;
    }

    if (!updatedRide) {
      await RideAssignment.deleteOne({
        rideId: new Types.ObjectId(params.rideId),
        driverId: params.driver.driverId,
      }).exec();
      await restoreBatchIfUnused();
      throw new AppError(
        'This ride is no longer available for acceptance.',
        409,
        'RIDE_ALREADY_ASSIGNED',
      );
    }

    await RideLifecycleEvent.create({
      rideId: updatedRide._id,
      fromStatus: 'searching',
      toStatus: 'driver_assigned',
      actorUserId: params.driver.userId,
      actorRole: 'driver',
      requestId: params.requestId,
    });

    return mapRideDoc(updatedRide);
  }

  public async markDriverArrivedAtomically(params: {
    rideId: string;
    driverUserId: string;
    arrivalCodeHash: string;
    arrivalCodeExpiresAt: Date;
    arrivedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride, RideLifecycleEvent } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      {
        _id: params.rideId,
        driverUserId: params.driverUserId,
        status: { $in: ['driver_assigned', 'driver_arriving'] },
      },
      {
        $set: {
          status: 'driver_arrived',
          arrivalCodeHash: params.arrivalCodeHash,
          arrivalCodeExpiresAt: params.arrivalCodeExpiresAt,
          arrivalCodeVerified: false,
          arrivedAt: params.arrivedAt,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (updated) {
      await RideLifecycleEvent.create({
        rideId: updated._id,
        toStatus: 'driver_arrived',
        actorUserId: params.driverUserId,
        actorRole: 'driver',
        requestId: params.requestId,
      });
    }
    return updated ? mapRideDoc(updated) : null;
  }

  public async markArrivalCodeVerifiedAtomically(params: {
    rideId: string;
    driverUserId: string;
    verifiedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      {
        _id: params.rideId,
        driverUserId: params.driverUserId,
        status: 'driver_arrived',
        arrivalCodeVerified: false,
      },
      {
        $set: {
          arrivalCodeVerified: true,
          arrivalCodeVerifiedAt: params.verifiedAt,
        },
        $unset: { arrivalCodeHash: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    return updated ? mapRideDoc(updated) : null;
  }

  public async startRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    startedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride, RideLifecycleEvent } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      {
        _id: params.rideId,
        driverUserId: params.driverUserId,
        status: 'driver_arrived',
        arrivalCodeVerified: true,
      },
      {
        $set: {
          status: 'in_progress',
          startedAt: params.startedAt,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (updated) {
      await RideLifecycleEvent.create({
        rideId: updated._id,
        fromStatus: 'driver_arrived',
        toStatus: 'in_progress',
        actorUserId: params.driverUserId,
        actorRole: 'driver',
        requestId: params.requestId,
      });
    }
    return updated ? mapRideDoc(updated) : null;
  }

  public async completeRideAtomically(params: {
    rideId: string;
    driverUserId: string;
    completedAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride, RideLifecycleEvent, RideCompletionOutbox } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      {
        _id: params.rideId,
        driverUserId: params.driverUserId,
        status: 'in_progress',
      },
      {
        $set: {
          status: 'completed',
          completedAt: params.completedAt,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (updated) {
      await Promise.all([
        RideLifecycleEvent.create({
          rideId: updated._id,
          fromStatus: 'in_progress',
          toStatus: 'completed',
          actorUserId: params.driverUserId,
          actorRole: 'driver',
          requestId: params.requestId,
        }),
        RideCompletionOutbox.updateOne(
          { rideId: updated._id },
          {
            $setOnInsert: {
              rideId: updated._id,
              customerUserId: updated.customerUserId,
              driverId: updated.driverId ?? '',
              driverUserId: updated.driverUserId ?? params.driverUserId,
              finalFare: updated.finalFare ?? updated.suggestedFare,
              status: 'pending',
              attempts: 0,
            },
          },
          { upsert: true },
        ).exec(),
      ]);
    }
    return updated ? mapRideDoc(updated) : null;
  }

  public async findCompletionOutboxByRideId(
    rideId: string,
  ): Promise<RideCompletionOutboxRecord | null> {
    if (!Types.ObjectId.isValid(rideId)) {
      return null;
    }
    const { RideCompletionOutbox } = this.getModels();
    const doc = await RideCompletionOutbox.findOne({
      rideId: new Types.ObjectId(rideId),
    }).exec();
    return doc ? mapOutboxDoc(doc) : null;
  }

  public async claimPendingCompletionOutboxes(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<RideCompletionOutboxRecord[]> {
    const { RideCompletionOutbox } = this.getModels();
    const claimed: RideCompletionOutboxRecord[] = [];
    const cap = Math.max(1, params.limit);

    for (let i = 0; i < cap; i++) {
      const doc = await RideCompletionOutbox.findOneAndUpdate(
        {
          status: { $in: ['pending', 'failed'] },
          attempts: { $lt: params.maxAttempts },
          $and: [
            {
              $or: [
                { lockedUntil: { $exists: false } },
                { lockedUntil: null },
                { lockedUntil: { $lte: params.now } },
              ],
            },
            {
              $or: [
                { nextRetryAt: { $exists: false } },
                { nextRetryAt: null },
                { nextRetryAt: { $lte: params.now } },
              ],
            },
          ],
        },
        {
          $set: {
            lockedUntil: params.lockUntil,
            lockedBy: params.workerId,
          },
        },
        {
          sort: { nextRetryAt: 1, updatedAt: 1 },
          returnDocument: 'after',
        },
      ).exec();

      if (!doc) {
        break;
      }
      claimed.push(mapOutboxDoc(doc));
    }

    return claimed;
  }

  public async markCompletionOutboxCompleted(
    rideId: string,
    syncedAt: Date,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(rideId)) {
      return;
    }
    const { RideCompletionOutbox } = this.getModels();
    await RideCompletionOutbox.updateOne(
      { rideId: new Types.ObjectId(rideId) },
      {
        $set: { status: 'completed', syncedAt },
        $unset: { lastError: 1, lockedUntil: 1, lockedBy: 1, nextRetryAt: 1 },
        $inc: { attempts: 1 },
      },
    ).exec();
  }

  public async recordCompletionOutboxFailure(
    rideId: string,
    errorMessage: string,
    options?: {
      nextRetryAt?: Date;
      exhausted?: boolean;
    },
  ): Promise<void> {
    if (!Types.ObjectId.isValid(rideId)) {
      return;
    }
    const { RideCompletionOutbox } = this.getModels();
    await RideCompletionOutbox.updateOne(
      { rideId: new Types.ObjectId(rideId), status: { $ne: 'completed' } },
      {
        $set: {
          status: options?.exhausted ? 'exhausted' : 'failed',
          lastError: errorMessage.slice(0, 500),
          ...(options?.nextRetryAt ? { nextRetryAt: options.nextRetryAt } : {}),
        },
        $unset: { lockedUntil: 1, lockedBy: 1 },
        $inc: { attempts: 1 },
      },
    ).exec();
  }

  public async cancelRideAtomically(params: {
    rideId: string;
    actorUserId: string;
    actorRole: 'customer' | 'driver';
    reason?: string;
    reasonCode?: string;
    cancelledAt: Date;
    requestId?: string;
  }): Promise<RideRecord | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride, RideDispatchBatch, RideLifecycleEvent, RideCancellation } =
      this.getModels();

    const ownerFilter =
      params.actorRole === 'customer'
        ? { customerUserId: params.actorUserId }
        : { driverUserId: params.actorUserId };

    const cancellableStatuses =
      params.actorRole === 'customer'
        ? (['searching', 'driver_assigned', 'driver_arriving', 'driver_arrived'] as const)
        : (['driver_assigned', 'driver_arriving', 'driver_arrived'] as const);

    const beforeDoc = await Ride.findOneAndUpdate(
      {
        _id: params.rideId,
        ...ownerFilter,
        status: { $in: cancellableStatuses },
      },
      {
        $set: {
          status: 'cancelled',
          cancelledByUserId: params.actorUserId,
          cancelledByRole: params.actorRole,
          ...(params.reason ? { cancelReason: params.reason } : {}),
          ...(params.reasonCode ? { cancellationReasonCode: params.reasonCode } : {}),
          cancelledAt: params.cancelledAt,
        },
        $unset: { activeBatchId: 1, arrivalCodeHash: 1 },
      },
      { returnDocument: 'before' },
    ).exec();

    if (!beforeDoc) {
      return null;
    }

    await Ride.updateOne(
      { _id: beforeDoc._id },
      { $set: { previousStatusBeforeCancel: beforeDoc.status } },
    ).exec();

    await RideDispatchBatch.updateMany(
      { rideId: beforeDoc._id, status: 'active' },
      { $set: { status: 'cancelled' } },
    ).exec();

    await Promise.all([
      RideCancellation.create({
        rideId: beforeDoc._id,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        previousStatus: beforeDoc.status,
        reasonCode: params.reasonCode,
        reason: params.reason,
      }),
      RideLifecycleEvent.create({
        rideId: beforeDoc._id,
        fromStatus: beforeDoc.status,
        toStatus: 'cancelled',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        note: params.reason,
        requestId: params.requestId,
      }),
    ]);

    const afterDoc = await Ride.findById(beforeDoc._id).exec();
    return afterDoc ? mapRideDoc(afterDoc) : null;
  }

  public async countRecentCancellations(
    actorUserId: string,
    sinceDate: Date,
  ): Promise<number> {
    const { RideCancellation } = this.getModels();
    return RideCancellation.countDocuments({
      actorUserId,
      createdAt: { $gte: sinceDate },
    }).exec();
  }

  public async saveAdminAlert(alert: SuspiciousCancellationAlert): Promise<void> {
    if (!Types.ObjectId.isValid(alert.rideId)) {
      return;
    }
    const { AdminAlert } = this.getModels();
    await AdminAlert.create({
      type: alert.type,
      actorUserId: alert.actorUserId,
      actorRole: alert.actorRole,
      rideId: new Types.ObjectId(alert.rideId),
      cancellationsInWindow: alert.cancellationsInWindow,
      windowHours: alert.windowHours,
      acknowledged: false,
    });
  }

  public async submitRideRatingAtomically(params: {
    rideId: string;
    customerUserId: string;
    ratingId: string;
    ratingValue: number;
    reviewText?: string;
    ratedAt: Date;
  }): Promise<{ ride: RideRecord; averageRating: number } | null> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      return null;
    }
    const { Ride } = this.getModels();
    const updated = await Ride.findOneAndUpdate(
      {
        _id: new Types.ObjectId(params.rideId),
        customerUserId: params.customerUserId,
        status: 'completed',
        $or: [{ ratingGiven: { $exists: false } }, { ratingGiven: null }],
      },
      {
        $set: {
          ratingId: params.ratingId,
          ratingGiven: params.ratingValue,
          ...(params.reviewText ? { ratingComment: params.reviewText } : {}),
          ratingCreatedAt: params.ratedAt,
          reviewModerationStatus: 'visible',
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      return null;
    }

    let averageRating = params.ratingValue;
    if (updated.driverId) {
      const agg = await Ride.aggregate<{ avgRating: number }>([
        {
          $match: {
            driverId: updated.driverId,
            status: 'completed',
            ratingGiven: { $gte: 1, $lte: 5 },
          },
        },
        {
          $group: {
            _id: null,
            avgRating: { $avg: '$ratingGiven' },
          },
        },
      ]).exec();
      if (agg[0] && typeof agg[0].avgRating === 'number' && Number.isFinite(agg[0].avgRating)) {
        averageRating = Math.round(agg[0].avgRating * 100) / 100;
      }
    }

    return {
      ride: mapRideDoc(updated),
      averageRating,
    };
  }
}

