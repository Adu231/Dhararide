import { type Connection, type Model, Schema, type Types } from 'mongoose';
import {
  type CompletionOutboxStatus,
  type DispatchBatchStatus,
  type FareAgreementStatus,
  type PaymentMethod,
  type PaymentStatus,
  type ReviewModerationStatus,
  type RideLocationPoint,
  type RideStatus,
} from './ride.types';

export interface RideDocument {
  _id: Types.ObjectId;
  rideCode: string;
  customerUserId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverUserId?: string;
  driverName?: string;
  driverPhone?: string;
  autoNumber?: string;
  driverRating?: number;
  driverUpiId?: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  distanceKm: number;
  passengerCount: number;
  suggestedFare: number;
  customerProposedFare?: number;
  agreedFare?: number;
  finalFare?: number;
  fareAgreementStatus: FareAgreementStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: RideStatus;
  activeBatchId?: string;
  activeBatchNumber: number;
  attemptedDriverIds: string[];
  createIdempotencyKey?: string;
  arrivalCodeHash?: string;
  arrivalCodeExpiresAt?: Date;
  arrivalCodeVerified: boolean;
  arrivalCodeVerifiedAt?: Date;
  cancelReason?: string;
  cancellationReasonCode?: string;
  cancelledByUserId?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledAt?: Date;
  previousStatusBeforeCancel?: RideStatus;
  acceptedAt?: Date;
  arrivedAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  ratingId?: string;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: Date;
  reviewModerationStatus?: ReviewModerationStatus;
  reviewModerationNote?: string;
  reviewModeratedAt?: Date;
  reviewModeratedBy?: string;
  archiveAfter: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface RideDispatchBatchDocument {
  _id: Types.ObjectId;
  rideId: Types.ObjectId;
  batchNumber: number;
  driverIds: string[];
  driverUserIds: string[];
  declinedDriverIds: string[];
  status: DispatchBatchStatus;
  acceptedDriverId?: string;
  dispatchedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface RideAssignmentDocument {
  _id: Types.ObjectId;
  rideId: Types.ObjectId;
  driverId: string;
  driverUserId: string;
  batchId: Types.ObjectId;
  agreedFare?: number;
  assignedAt: Date;
}

export interface RideLifecycleEventDocument {
  _id: Types.ObjectId;
  rideId: Types.ObjectId;
  fromStatus?: RideStatus;
  toStatus: RideStatus;
  actorUserId: string;
  actorRole: 'customer' | 'driver' | 'system';
  note?: string;
  requestId?: string;
  createdAt: Date;
}

export interface RideCancellationDocument {
  _id: Types.ObjectId;
  rideId: Types.ObjectId;
  actorUserId: string;
  actorRole: 'customer' | 'driver';
  previousStatus: RideStatus;
  reasonCode?: string;
  reason?: string;
  createdAt: Date;
}

export interface AdminAlertDocument {
  _id: Types.ObjectId;
  type: 'suspicious_cancellations';
  actorUserId: string;
  actorRole: 'customer' | 'driver';
  rideId: Types.ObjectId;
  cancellationsInWindow: number;
  windowHours: number;
  acknowledged: boolean;
  acknowledgedAt?: Date;
  acknowledgedByAdminId?: string;
  createdAt: Date;
}

export interface RideCompletionOutboxDocument {
  _id: Types.ObjectId;
  rideId: Types.ObjectId;
  customerUserId: string;
  driverId: string;
  driverUserId: string;
  finalFare: number;
  status: CompletionOutboxStatus;
  attempts: number;
  nextRetryAt?: Date;
  lockedUntil?: Date;
  lockedBy?: string;
  lastError?: string;
  syncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const locationPointSchema = new Schema<RideLocationPoint>(
  {
    placeName: { type: String, required: true, trim: true, maxlength: 200 },
    address: { type: String, required: true, trim: true, maxlength: 400 },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
  },
  { _id: false },
);

const rideSchema = new Schema<RideDocument>(
  {
    rideCode: { type: String, required: true, unique: true },
    customerUserId: { type: String, required: true },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    driverId: { type: String, required: false, index: true },
    driverUserId: { type: String, required: false },
    driverName: { type: String, required: false },
    driverPhone: { type: String, required: false },
    autoNumber: { type: String, required: false },
    driverRating: { type: Number, required: false },
    driverUpiId: { type: String, required: false },
    pickup: { type: locationPointSchema, required: true },
    destination: { type: locationPointSchema, required: true },
    distanceKm: { type: Number, required: true, min: 0 },
    passengerCount: { type: Number, required: true, min: 1, max: 4, default: 1 },
    suggestedFare: { type: Number, required: true, min: 20 },
    customerProposedFare: { type: Number, required: false, min: 20 },
    agreedFare: { type: Number, required: false, min: 20 },
    finalFare: { type: Number, required: false, min: 20 },
    fareAgreementStatus: {
      type: String,
      enum: ['pending', 'mutually_agreed'],
      required: true,
      default: 'pending',
    },
    paymentMethod: {
      type: String,
      enum: ['cash', 'onlineUpi'],
      required: true,
      default: 'cash',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'markedPaid', 'confirmed'],
      required: true,
      default: 'pending',
    },
    status: {
      type: String,
      enum: [
        'searching',
        'driver_assigned',
        'driver_arriving',
        'driver_arrived',
        'in_progress',
        'completed',
        'cancelled',
        'no_driver_available',
      ],
      required: true,
      default: 'searching',
    },
    activeBatchId: { type: String, required: false },
    activeBatchNumber: { type: Number, required: true, default: 0 },
    attemptedDriverIds: { type: [String], required: true, default: [] },
    createIdempotencyKey: { type: String, required: false },
    arrivalCodeHash: { type: String, required: false },
    arrivalCodeExpiresAt: { type: Date, required: false },
    arrivalCodeVerified: { type: Boolean, required: true, default: false },
    arrivalCodeVerifiedAt: { type: Date, required: false },
    cancelReason: { type: String, required: false, maxlength: 500 },
    cancellationReasonCode: { type: String, required: false, maxlength: 64 },
    cancelledByUserId: { type: String, required: false },
    cancelledByRole: {
      type: String,
      enum: ['customer', 'driver'],
      required: false,
    },
    cancelledAt: { type: Date, required: false },
    previousStatusBeforeCancel: {
      type: String,
      enum: [
        'searching',
        'driver_assigned',
        'driver_arriving',
        'driver_arrived',
        'in_progress',
        'completed',
        'cancelled',
        'no_driver_available',
      ],
      required: false,
    },
    acceptedAt: { type: Date, required: false },
    arrivedAt: { type: Date, required: false },
    startedAt: { type: Date, required: false },
    completedAt: { type: Date, required: false },
    ratingId: { type: String, required: false },
    ratingGiven: { type: Number, required: false, min: 1, max: 5 },
    ratingComment: { type: String, required: false, maxlength: 1000 },
    ratingCreatedAt: { type: Date, required: false },
    reviewModerationStatus: {
      type: String,
      enum: ['visible', 'flagged', 'hidden'],
      required: false,
    },
    reviewModerationNote: { type: String, required: false, maxlength: 500 },
    reviewModeratedAt: { type: Date, required: false },
    reviewModeratedBy: { type: String, required: false },
    archiveAfter: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'rides',
    timestamps: true,
  },
);

rideSchema.index(
  { customerUserId: 1, createIdempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      createIdempotencyKey: { $type: 'string' },
    },
  },
);
rideSchema.index(
  { customerUserId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          'searching',
          'driver_assigned',
          'driver_arriving',
          'driver_arrived',
          'in_progress',
        ],
      },
    },
  },
);
rideSchema.index(
  { driverUserId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      driverUserId: { $type: 'string' },
      status: {
        $in: [
          'driver_assigned',
          'driver_arriving',
          'driver_arrived',
          'in_progress',
        ],
      },
    },
  },
);
rideSchema.index({ customerUserId: 1, createdAt: -1 });
rideSchema.index({ driverUserId: 1, createdAt: -1 });
rideSchema.index({ status: 1, createdAt: -1 });
rideSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const rideDispatchBatchSchema = new Schema<RideDispatchBatchDocument>(
  {
    rideId: {
      type: Schema.Types.ObjectId,
      ref: 'Ride',
      required: true,
    },
    batchNumber: { type: Number, required: true, min: 1 },
    driverIds: { type: [String], required: true, default: [] },
    driverUserIds: { type: [String], required: true, default: [] },
    declinedDriverIds: { type: [String], required: true, default: [] },
    status: {
      type: String,
      enum: ['active', 'expired', 'accepted', 'declined', 'cancelled'],
      required: true,
      default: 'active',
    },
    acceptedDriverId: { type: String, required: false },
    dispatchedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'ride_dispatch_batches',
    timestamps: true,
  },
);

rideDispatchBatchSchema.index({ rideId: 1, batchNumber: 1 }, { unique: true });
rideDispatchBatchSchema.index(
  { rideId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
  },
);
rideDispatchBatchSchema.index({ status: 1, expiresAt: 1 });

const rideAssignmentSchema = new Schema<RideAssignmentDocument>(
  {
    rideId: {
      type: Schema.Types.ObjectId,
      ref: 'Ride',
      required: true,
      unique: true,
    },
    driverId: { type: String, required: true },
    driverUserId: { type: String, required: true },
    batchId: { type: Schema.Types.ObjectId, ref: 'RideDispatchBatch', required: true },
    agreedFare: { type: Number, required: false },
    assignedAt: { type: Date, required: true },
  },
  {
    collection: 'ride_assignments',
  },
);

const rideLifecycleEventSchema = new Schema<RideLifecycleEventDocument>(
  {
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true, index: true },
    fromStatus: {
      type: String,
      enum: [
        'searching',
        'driver_assigned',
        'driver_arriving',
        'driver_arrived',
        'in_progress',
        'completed',
        'cancelled',
        'no_driver_available',
      ],
      required: false,
    },
    toStatus: {
      type: String,
      enum: [
        'searching',
        'driver_assigned',
        'driver_arriving',
        'driver_arrived',
        'in_progress',
        'completed',
        'cancelled',
        'no_driver_available',
      ],
      required: true,
    },
    actorUserId: { type: String, required: true },
    actorRole: {
      type: String,
      enum: ['customer', 'driver', 'system'],
      required: true,
    },
    note: { type: String, required: false, maxlength: 500 },
    requestId: { type: String, required: false },
  },
  {
    collection: 'ride_lifecycle_events',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

const rideCancellationSchema = new Schema<RideCancellationDocument>(
  {
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true },
    actorUserId: { type: String, required: true },
    actorRole: {
      type: String,
      enum: ['customer', 'driver'],
      required: true,
    },
    previousStatus: {
      type: String,
      enum: [
        'searching',
        'driver_assigned',
        'driver_arriving',
        'driver_arrived',
        'in_progress',
        'completed',
        'cancelled',
        'no_driver_available',
      ],
      required: true,
    },
    reasonCode: { type: String, required: false },
    reason: { type: String, required: false, maxlength: 500 },
  },
  {
    collection: 'ride_cancellations',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

rideCancellationSchema.index({ actorUserId: 1, createdAt: -1 });

const adminAlertSchema = new Schema<AdminAlertDocument>(
  {
    type: {
      type: String,
      enum: ['suspicious_cancellations'],
      required: true,
    },
    actorUserId: { type: String, required: true, index: true },
    actorRole: {
      type: String,
      enum: ['customer', 'driver'],
      required: true,
    },
    rideId: { type: Schema.Types.ObjectId, ref: 'Ride', required: true },
    cancellationsInWindow: { type: Number, required: true },
    windowHours: { type: Number, required: true },
    acknowledged: { type: Boolean, required: true, default: false },
    acknowledgedAt: { type: Date, required: false },
    acknowledgedByAdminId: { type: String, required: false },
  },
  {
    collection: 'admin_alerts',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

const rideCompletionOutboxSchema = new Schema<RideCompletionOutboxDocument>(
  {
    rideId: {
      type: Schema.Types.ObjectId,
      ref: 'Ride',
      required: true,
      unique: true,
    },
    customerUserId: { type: String, required: true },
    driverId: { type: String, required: true },
    driverUserId: { type: String, required: true },
    finalFare: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'completed', 'failed', 'exhausted'],
      required: true,
      default: 'pending',
    },
    attempts: { type: Number, required: true, default: 0 },
    nextRetryAt: { type: Date, required: false },
    lockedUntil: { type: Date, required: false },
    lockedBy: { type: String, required: false, maxlength: 120 },
    lastError: { type: String, required: false, maxlength: 500 },
    syncedAt: { type: Date, required: false },
  },
  {
    collection: 'ride_completion_outbox',
    timestamps: true,
  },
);

rideCompletionOutboxSchema.index({ status: 1, nextRetryAt: 1, updatedAt: 1 });

export interface RideDbModels {
  Ride: Model<RideDocument>;
  RideDispatchBatch: Model<RideDispatchBatchDocument>;
  RideAssignment: Model<RideAssignmentDocument>;
  RideLifecycleEvent: Model<RideLifecycleEventDocument>;
  RideCancellation: Model<RideCancellationDocument>;
  AdminAlert: Model<AdminAlertDocument>;
  RideCompletionOutbox: Model<RideCompletionOutboxDocument>;
}

export function getRideDbModels(connection: Connection): RideDbModels {
  const Ride =
    (connection.models['Ride'] as Model<RideDocument> | undefined) ??
    connection.model<RideDocument>('Ride', rideSchema);

  const RideDispatchBatch =
    (connection.models['RideDispatchBatch'] as
      | Model<RideDispatchBatchDocument>
      | undefined) ??
    connection.model<RideDispatchBatchDocument>(
      'RideDispatchBatch',
      rideDispatchBatchSchema,
    );

  const RideAssignment =
    (connection.models['RideAssignment'] as
      | Model<RideAssignmentDocument>
      | undefined) ??
    connection.model<RideAssignmentDocument>(
      'RideAssignment',
      rideAssignmentSchema,
    );

  const RideLifecycleEvent =
    (connection.models['RideLifecycleEvent'] as
      | Model<RideLifecycleEventDocument>
      | undefined) ??
    connection.model<RideLifecycleEventDocument>(
      'RideLifecycleEvent',
      rideLifecycleEventSchema,
    );

  const RideCancellation =
    (connection.models['RideCancellation'] as
      | Model<RideCancellationDocument>
      | undefined) ??
    connection.model<RideCancellationDocument>(
      'RideCancellation',
      rideCancellationSchema,
    );

  const AdminAlert =
    (connection.models['AdminAlert'] as Model<AdminAlertDocument> | undefined) ??
    connection.model<AdminAlertDocument>('AdminAlert', adminAlertSchema);

  const RideCompletionOutbox =
    (connection.models['RideCompletionOutbox'] as
      | Model<RideCompletionOutboxDocument>
      | undefined) ??
    connection.model<RideCompletionOutboxDocument>(
      'RideCompletionOutbox',
      rideCompletionOutboxSchema,
    );

  return {
    Ride,
    RideDispatchBatch,
    RideAssignment,
    RideLifecycleEvent,
    RideCancellation,
    AdminAlert,
    RideCompletionOutbox,
  };
}

