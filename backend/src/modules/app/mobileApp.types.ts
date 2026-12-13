import { type ComplaintStatus } from '../admin/admin.types';
import { type UserRole } from '../auth/auth.types';

export type AppNotificationType =
  | 'rideBooked'
  | 'driverAccepted'
  | 'driverArrived'
  | 'rideStarted'
  | 'rideCompleted'
  | 'rideCancelled'
  | 'kycApproved'
  | 'kycRejected'
  | 'supportUpdate'
  | 'systemAlert';

export type AppNotificationCategory = 'rides' | 'alerts';

export interface AppComplaintDto {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  rideId?: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AppNotificationDto {
  id: string;
  type: AppNotificationType;
  category: AppNotificationCategory;
  titleEn: string;
  titleMr: string;
  bodyEn: string;
  bodyMr: string;
  timestamp: string;
  createdAt: string;
  isRead: boolean;
  rideId?: string;
  targetRole: UserRole;
  targetUserId: string;
  deepLink?: string;
}

export interface CreateAppNotificationInput {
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
}

export interface AppNotificationSettingsDto {
  rideUpdates: boolean;
  bookingAlerts: boolean;
  notificationSounds: boolean;
  vibration: boolean;
  promotionalAlerts: boolean;
  updatedAt?: string;
}

export interface PublicAppUpdateConfigDto {
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateType: 'mandatory' | 'optional';
  title: string;
  description: string;
  releaseNotes: string;
  enabled: boolean;
}

