import { type AppLanguage, type UserRole } from '../auth/auth.types';
import {
  type AppNotificationCategory,
  type AppNotificationType,
} from '../app/mobileApp.types';

export type DevicePlatform = 'android' | 'ios';

export type FlutterFcmNotificationType =
  | 'newRideRequest'
  | 'rideAccepted'
  | 'driverArriving'
  | 'driverArrived'
  | 'rideStarted'
  | 'rideCompleted'
  | 'rideCancelled'
  | 'systemAlert'
  | 'announcement';

export function mapToFlutterFcmNotificationType(
  type: AppNotificationType | string,
): FlutterFcmNotificationType {
  switch (type) {
    case 'rideBooked':
    case 'newRideRequest':
      return 'newRideRequest';
    case 'driverAccepted':
    case 'rideAccepted':
      return 'rideAccepted';
    case 'driverArriving':
      return 'driverArriving';
    case 'driverArrived':
      return 'driverArrived';
    case 'rideStarted':
      return 'rideStarted';
    case 'rideCompleted':
      return 'rideCompleted';
    case 'rideCancelled':
      return 'rideCancelled';
    case 'announcement':
      return 'announcement';
    case 'kycApproved':
    case 'kycRejected':
    case 'supportUpdate':
    case 'systemAlert':
    default:
      return 'systemAlert';
  }
}

export interface FcmTokenSendInput {
  token: string;
  title: string;
  body: string;
  data: Record<string, string>;
  androidChannelId?: string;
}

export interface FcmTokenSendResult {
  ok: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  permanentInvalidToken: boolean;
  retryable: boolean;
}

export interface FcmGateway {
  readonly isConfigured: boolean;
  readonly providerName: string;
  sendToToken(input: FcmTokenSendInput): Promise<FcmTokenSendResult>;
}

export interface DeviceTokenRecord {
  id: string;
  userId: string;
  role: UserRole;
  tokenHash: string;
  token: string;
  platform: DevicePlatform;
  deviceId?: string;
  appVersion?: string;
  isActive: boolean;
  lastSeenAt: string;
  invalidatedAt?: string;
  invalidationReason?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Public API representation of a registered device; raw FCM tokens are strictly omitted.
 */
export interface DeviceTokenPublicDto {
  id: string;
  platform: DevicePlatform;
  deviceId?: string;
  appVersion?: string;
  isActive: boolean;
  lastSeenAt: string;
  updatedAt: string;
}

export type PushDeliverySourceType =
  | 'ride_event'
  | 'user_notification'
  | 'admin_campaign';

export type PushDeliveryJobStatus =
  | 'pending'
  | 'retrying'
  | 'sent'
  | 'partially_sent'
  | 'failed'
  | 'skipped'
  | 'exhausted';

export type PushPreferenceKey =
  | 'rideUpdates'
  | 'bookingAlerts'
  | 'promotionalAlerts'
  | 'always';

export interface PushDeliveryJobRecord {
  id: string;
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
  nextRetryAt?: string;
  lockedUntil?: string;
  lockedBy?: string;
  totalDevicesTargeted: number;
  successCount: number;
  failureCount: number;
  invalidTokensRemoved: number;
  lastError?: string;
  sentAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecipientPushContext {
  userId: string;
  role: UserRole;
  language: AppLanguage;
  isSuspended: boolean;
  rideUpdatesEnabled: boolean;
  bookingAlertsEnabled: boolean;
  promotionalAlertsEnabled: boolean;
  notificationSoundsEnabled: boolean;
  vibrationEnabled: boolean;
}

