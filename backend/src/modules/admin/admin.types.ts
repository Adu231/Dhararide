import {
  type AppLanguage,
  type PublicUserDto,
  type UserRole,
} from '../auth/auth.types';
import {
  type RideCancellationRecord,
  type RideDispatchBatchRecord,
  type RideLifecycleEventRecord,
  type RideLocationPoint,
  type RideStatus,
  type ReviewModerationStatus,
} from '../rides/ride.types';

export type AdminPanelRideStatus =
  | 'searching'
  | 'driverAccepted'
  | 'driverArriving'
  | 'driverArrived'
  | 'rideStarted'
  | 'rideCompleted'
  | 'cancelled'
  | 'noDriverAvailable';

export function toAdminPanelRideStatus(status: RideStatus): AdminPanelRideStatus {
  switch (status) {
    case 'searching':
      return 'searching';
    case 'driver_assigned':
      return 'driverAccepted';
    case 'driver_arriving':
      return 'driverArriving';
    case 'driver_arrived':
      return 'driverArrived';
    case 'in_progress':
      return 'rideStarted';
    case 'completed':
      return 'rideCompleted';
    case 'cancelled':
      return 'cancelled';
    case 'no_driver_available':
      return 'noDriverAvailable';
  }
}

export interface AdminPanelRideDto {
  id: string;
  rideCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  autoNumber?: string;
  driverRating?: number;
  driverUpiId?: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  suggestedFare: number;
  finalFare?: number;
  status: AdminPanelRideStatus;
  paymentMethod: 'cash' | 'onlineUpi';
  paymentStatus: 'pending' | 'markedPaid' | 'confirmed';
  passengerCount: number;
  cancelReason?: string;
  cancelledByUserId?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledByName?: string;
  cancellationReasonCode?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  previousStatusBeforeCancel?: AdminPanelRideStatus;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: string;
  reviewModerationStatus?: ReviewModerationStatus;
  reviewModerationNote?: string;
  reviewModeratedAt?: string;
  reviewModeratedBy?: string;
  createdAt: string;
  acceptedAt?: string;
  completedAt?: string;
  arrivalCodeVerified: boolean;
}

export interface AdminRideDetailsDto {
  ride: AdminPanelRideDto;
  batches: RideDispatchBatchRecord[];
  lifecycleEvents: RideLifecycleEventRecord[];
  cancellation: RideCancellationRecord | null;
  complaints: AdminComplaintDto[];
}

export interface DashboardStatsDto {
  totalCustomers: number;
  totalDrivers: number;
  pendingDrivers: number;
  approvedDrivers: number;
  rejectedDrivers: number;
  suspendedDrivers: number;
  totalRides: number;
  activeRides: number;
  completedRides: number;
  cancelledRides: number;
  totalDriverFareVolume: number;
  unreadOperationalAlerts: number;
}

export type ComplaintStatus = 'open' | 'inReview' | 'resolved' | 'closed';

export interface AdminComplaintDto {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  rideId?: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  adminNotes?: string;
  updatedByAdminId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminNotificationDto {
  id: string;
  type: 'driver_verification' | 'registration' | 'ride_alert' | 'complaint';
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  targetRoute?: string;
}

export interface AdminAppUpdateConfigDto {
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateType: 'mandatory' | 'optional';
  title: string;
  description: string;
  releaseNotes: string;
  enabled: boolean;
  updatedAt: string;
  source: 'backend';
}

export type PushTargetAudience =
  | 'all_users'
  | 'customers'
  | 'drivers'
  | 'specific_user';

export type PushNotificationType =
  | 'general_announcement'
  | 'ride_booking_reminder'
  | 'important_notice'
  | 'service_update'
  | 'promotional'
  | 'maintenance_alert'
  | 'custom';

export interface AdminPushNotificationDeliverySummary {
  totalRecipients: number;
  totalDevicesTargeted: number;
  successCount: number;
  failureCount: number;
  invalidTokensRemoved: number;
}

export interface AdminPushNotificationDto {
  id: string;
  title: string;
  message: string;
  notificationType: PushNotificationType;
  targetAudience: PushTargetAudience;
  specificUserQuery?: string;
  deepLink?: string;
  scheduleMode: 'send_now' | 'schedule';
  scheduledFor?: string;
  createdAt: string;
  status:
    | 'draft'
    | 'scheduled'
    | 'sending'
    | 'sent'
    | 'partially_sent'
    | 'failed'
    | 'published_preview';
  deliverySummary?: AdminPushNotificationDeliverySummary;
  sentAt?: string;
  lastError?: string;
}

export interface BackupRecordDto {
  id: string;
  createdAt: string;
  type: 'manual' | 'scheduled';
  source?: 'profile_db' | 'ride_db' | 'kyc_documents';
  triggerType?: 'manual' | 'scheduled' | 'pre_restore_safety';
  sizeBytes: number;
  status: 'completed' | 'in_progress' | 'failed';
  storageProvider: string;
  encrypted: boolean;
  collectionsCount?: number;
  plaintextSha256?: string;
  ciphertextSha256?: string;
  verificationStatus?: 'unverified' | 'verified' | 'corrupted' | 'missing';
  verifiedAt?: string;
  isLatestKnownGood?: boolean;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  errorMessage?: string;
}

export interface BackupScheduleSourceDto {
  source: 'profile_db' | 'ride_db' | 'kyc_documents';
  intervalHours: number;
  lastRunAt?: string;
  lastStatus?: 'completed' | 'in_progress' | 'failed';
  nextRunAt?: string;
}

export interface BackupScheduleConfigDto {
  enabled: boolean;
  cronExpression: string;
  timezone: string;
  retentionDays?: number;
  retentionMinKeep?: number;
  schedules?: BackupScheduleSourceDto[];
  lastRunAt?: string;
  lastStatus?: 'completed' | 'in_progress' | 'failed';
  nextRunAt?: string;
}

export interface BackupAuditLogDto {
  id: string;
  action:
    | 'backup_created'
    | 'backup_verified'
    | 'backup_cleaned_up'
    | 'backup_downloaded'
    | 'restore_dry_run'
    | 'restore_initiated'
    | 'restore_completed'
    | 'restore_failed';
  backupId: string;
  adminId: string;
  adminName: string;
  timestamp: string;
  details: string;
}

export interface AdminAuditLogEntry {
  id: string;
  adminUserId: string;
  action: string;
  targetType: 'customer' | 'driver' | 'ride' | 'complaint' | 'app_update' | 'backup' | 'notification';
  targetId: string;
  details?: string;
  requestId?: string;
  createdAt: string;
}

export interface AdminCustomerDetailsDto {
  customer: PublicUserDto & { language: AppLanguage };
  recentRides: AdminPanelRideDto[];
}

