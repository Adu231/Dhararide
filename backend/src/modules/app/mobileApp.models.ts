import { type Connection, type Model, Schema, type Types } from 'mongoose';
import { type UserRole } from '../auth/auth.types';
import {
  type AppNotificationCategory,
  type AppNotificationType,
} from './mobileApp.types';

export interface UserNotificationDocument {
  _id: Types.ObjectId;
  userId: string;
  targetRole: UserRole;
  type: AppNotificationType;
  category: AppNotificationCategory;
  titleEn: string;
  titleMr: string;
  bodyEn: string;
  bodyMr: string;
  rideId?: string;
  deepLink?: string;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationSettingsDocument {
  _id: Types.ObjectId;
  userId: string;
  rideUpdates: boolean;
  bookingAlerts: boolean;
  notificationSounds: boolean;
  vibration: boolean;
  promotionalAlerts: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userNotificationSchema = new Schema<UserNotificationDocument>(
  {
    userId: { type: String, required: true, index: true },
    targetRole: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
    },
    type: {
      type: String,
      enum: [
        'rideBooked',
        'driverAccepted',
        'driverArrived',
        'rideStarted',
        'rideCompleted',
        'rideCancelled',
        'kycApproved',
        'kycRejected',
        'supportUpdate',
        'systemAlert',
      ],
      required: true,
    },
    category: {
      type: String,
      enum: ['rides', 'alerts'],
      required: true,
      index: true,
    },
    titleEn: { type: String, required: true, trim: true, maxlength: 160 },
    titleMr: { type: String, required: true, trim: true, maxlength: 160 },
    bodyEn: { type: String, required: true, trim: true, maxlength: 1000 },
    bodyMr: { type: String, required: true, trim: true, maxlength: 1000 },
    rideId: { type: String, required: false, trim: true },
    deepLink: { type: String, required: false, trim: true, maxlength: 300 },
    isRead: { type: Boolean, required: true, default: false, index: true },
    readAt: { type: Date, required: false },
  },
  {
    collection: 'user_notifications',
    timestamps: true,
  },
);

userNotificationSchema.index({ userId: 1, createdAt: -1 });
userNotificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

const notificationSettingsSchema = new Schema<NotificationSettingsDocument>(
  {
    userId: { type: String, required: true, unique: true },
    rideUpdates: { type: Boolean, required: true, default: true },
    bookingAlerts: { type: Boolean, required: true, default: true },
    notificationSounds: { type: Boolean, required: true, default: true },
    vibration: { type: Boolean, required: true, default: true },
    promotionalAlerts: { type: Boolean, required: true, default: true },
  },
  {
    collection: 'user_notification_settings',
    timestamps: true,
  },
);

export interface ProfileAppModels {
  UserNotification: Model<UserNotificationDocument>;
  NotificationSettings: Model<NotificationSettingsDocument>;
}

export function getProfileAppModels(connection: Connection): ProfileAppModels {
  const UserNotification =
    (connection.models['UserNotification'] as
      | Model<UserNotificationDocument>
      | undefined) ??
    connection.model<UserNotificationDocument>(
      'UserNotification',
      userNotificationSchema,
    );

  const NotificationSettings =
    (connection.models['NotificationSettings'] as
      | Model<NotificationSettingsDocument>
      | undefined) ??
    connection.model<NotificationSettingsDocument>(
      'NotificationSettings',
      notificationSettingsSchema,
    );

  return {
    UserNotification,
    NotificationSettings,
  };
}

