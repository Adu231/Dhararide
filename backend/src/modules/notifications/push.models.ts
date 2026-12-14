import { type Connection, type Model, Schema, type Types } from 'mongoose';
import { type AppNotificationCategory } from '../app/mobileApp.types';
import { type UserRole } from '../auth/auth.types';
import {
  type DevicePlatform,
  type PushDeliveryJobStatus,
  type PushDeliverySourceType,
  type PushPreferenceKey,
} from './push.types';

export interface DeviceTokenDocument {
  _id: Types.ObjectId;
  userId: string;
  role: UserRole;
  tokenHash: string;
  token: string;
  platform: DevicePlatform;
  deviceId?: string;
  appVersion?: string;
  isActive: boolean;
  lastSeenAt: Date;
  invalidatedAt?: Date;
  invalidationReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PushDeliveryJobDocument {
  _id: Types.ObjectId;
  sourceType: PushDeliverySourceType;
  sourceId: string;
  dedupKey: string;
  targetUserId: string;
  targetRole: UserRole;
  notificationType: string;
  category: AppNotificationCategory;
  preferenceKey: PushPreferenceKey;
  titleEn: string;
  titleMr: string;
  bodyEn: string;
  bodyMr: string;
  rideId?: string;
  deepLink?: string;
  extraData?: Record<string, string>;
  deliveredTokenHashes: string[];
  status: PushDeliveryJobStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt?: Date;
  lockedUntil?: Date;
  lockedBy?: string;
  totalDevicesTargeted: number;
  successCount: number;
  failureCount: number;
  invalidTokensRemoved: number;
  lastError?: string;
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const deviceTokenSchema = new Schema<DeviceTokenDocument>(
  {
    userId: { type: String, required: true, index: true },
    role: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
    },
    tokenHash: { type: String, required: true, unique: true },
    token: { type: String, required: true },
    platform: {
      type: String,
      enum: ['android', 'ios'],
      required: true,
      default: 'android',
    },
    deviceId: { type: String, required: false, trim: true, maxlength: 160 },
    appVersion: { type: String, required: false, trim: true, maxlength: 64 },
    isActive: { type: Boolean, required: true, default: true, index: true },
    lastSeenAt: { type: Date, required: true, default: () => new Date() },
    invalidatedAt: { type: Date, required: false },
    invalidationReason: { type: String, required: false, maxlength: 200 },
  },
  {
    collection: 'user_device_tokens',
    timestamps: true,
  },
);

deviceTokenSchema.index({ userId: 1, isActive: 1, updatedAt: -1 });
deviceTokenSchema.index({ userId: 1, deviceId: 1, isActive: 1 });

const pushDeliveryJobSchema = new Schema<PushDeliveryJobDocument>(
  {
    sourceType: {
      type: String,
      enum: ['ride_event', 'user_notification', 'admin_campaign'],
      required: true,
      index: true,
    },
    sourceId: { type: String, required: true, index: true },
    dedupKey: { type: String, required: true, unique: true },
    targetUserId: { type: String, required: true, index: true },
    targetRole: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
    },
    notificationType: { type: String, required: true, maxlength: 80 },
    category: {
      type: String,
      enum: ['rides', 'alerts'],
      required: true,
    },
    preferenceKey: {
      type: String,
      enum: ['rideUpdates', 'bookingAlerts', 'promotionalAlerts', 'always'],
      required: true,
      default: 'rideUpdates',
    },
    titleEn: { type: String, required: true, trim: true, maxlength: 160 },
    titleMr: { type: String, required: true, trim: true, maxlength: 160 },
    bodyEn: { type: String, required: true, trim: true, maxlength: 1000 },
    bodyMr: { type: String, required: true, trim: true, maxlength: 1000 },
    rideId: { type: String, required: false, trim: true },
    deepLink: { type: String, required: false, trim: true, maxlength: 300 },
    extraData: { type: Schema.Types.Mixed, required: false },
    deliveredTokenHashes: { type: [String], required: true, default: [] },
    status: {
      type: String,
      enum: [
        'pending',
        'retrying',
        'sent',
        'partially_sent',
        'failed',
        'skipped',
        'exhausted',
      ],
      required: true,
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, required: true, default: 0 },
    maxAttempts: { type: Number, required: true, default: 5 },
    nextRetryAt: { type: Date, required: false },
    lockedUntil: { type: Date, required: false },
    lockedBy: { type: String, required: false },
    totalDevicesTargeted: { type: Number, required: true, default: 0 },
    successCount: { type: Number, required: true, default: 0 },
    failureCount: { type: Number, required: true, default: 0 },
    invalidTokensRemoved: { type: Number, required: true, default: 0 },
    lastError: { type: String, required: false, maxlength: 500 },
    sentAt: { type: Date, required: false },
  },
  {
    collection: 'push_delivery_jobs',
    timestamps: true,
  },
);

pushDeliveryJobSchema.index({ status: 1, nextRetryAt: 1, lockedUntil: 1 });
pushDeliveryJobSchema.index({ sourceType: 1, sourceId: 1 });

export interface ProfilePushModels {
  DeviceToken: Model<DeviceTokenDocument>;
  PushDeliveryJob: Model<PushDeliveryJobDocument>;
}

export function getProfilePushModels(connection: Connection): ProfilePushModels {
  const DeviceToken =
    (connection.models['DeviceToken'] as
      | Model<DeviceTokenDocument>
      | undefined) ??
    connection.model<DeviceTokenDocument>('DeviceToken', deviceTokenSchema);

  const PushDeliveryJob =
    (connection.models['PushDeliveryJob'] as
      | Model<PushDeliveryJobDocument>
      | undefined) ??
    connection.model<PushDeliveryJobDocument>(
      'PushDeliveryJob',
      pushDeliveryJobSchema,
    );

  return {
    DeviceToken,
    PushDeliveryJob,
  };
}

