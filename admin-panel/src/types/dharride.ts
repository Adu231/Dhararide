// Exact TypeScript mirrors of DharRide Flutter models in lib/data/models/

export type UserRole = 'customer' | 'driver' | 'admin';

export type AppLanguage = 'en' | 'mr';

export type DriverVerificationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type DriverAvailability = 'online' | 'offline';

export type RideStatus =
  | 'searching'
  | 'driverAccepted'
  | 'driverArriving'
  | 'driverArrived'
  | 'rideStarted'
  | 'rideCompleted'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'onlineUpi';

export type PaymentStatus = 'pending' | 'markedPaid' | 'confirmed';

export type ComplaintStatus = 'open' | 'inReview' | 'resolved' | 'closed';

export type ReviewModerationStatus = 'visible' | 'flagged' | 'hidden';

export type DocumentType =
  | 'aadhaarFront'
  | 'aadhaarBack'
  | 'drivingLicenceFront'
  | 'drivingLicenceBack'
  | 'rcBook'
  | 'driverProfilePhoto';

export interface UserModel {
  id: string;
  name: string;
  phone: string;
  email?: string;
  role: UserRole;
  language: AppLanguage;
  profileImage?: string;
  isSuspended: boolean;
  totalRides?: number;
  createdAt: string;
}

export interface DriverDocumentItem {
  type: DocumentType;
  fileName: string;
  fileSizeBytes: number;
  uploadedAt: string;
  isMasked: boolean;
  secureStorageKey: string;
  mimeType?: string;
  // Signed temporary preview URL returned only to authenticated Admins
  signedPreviewUrl?: string;
}

export interface DriverDocuments {
  aadhaarFront?: DriverDocumentItem;
  aadhaarBack?: DriverDocumentItem;
  drivingLicenceFront?: DriverDocumentItem;
  drivingLicenceBack?: DriverDocumentItem;
  rcBook?: DriverDocumentItem;
  /** Stored slot for DocumentType.driverProfilePhoto. */
  driverPhoto?: DriverDocumentItem;
  documentConsentGiven: boolean;
  consentTimestamp?: string;
  maskedAadhaarLast4?: string;
}

export interface DriverModel {
  id: string;
  userId: string;
  name: string;
  phone: string;
  autoNumber: string;
  upiId?: string;
  upiQrUrl?: string;
  verificationStatus: DriverVerificationStatus;
  rejectionReason?: string;
  isSuspended?: boolean;
  availability: DriverAvailability;
  rating: number;
  totalRides: number;
  totalEarnings: number;
  profileImage?: string;
  currentLatitude?: number;
  currentLongitude?: number;
  lastLocationUpdate?: string;
  h3Index?: string;
  createdAt: string;
  documents?: DriverDocuments;
}

export interface LocationPointModel {
  placeName: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface RideModel {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  autoNumber?: string;
  driverRating?: number;
  driverUpiId?: string;
  pickup: LocationPointModel;
  destination: LocationPointModel;
  suggestedFare: number;
  finalFare?: number;
  status: RideStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionId?: string;
  passengerCount: number;
  cancelReason?: string;
  cancelledByUserId?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledByName?: string;
  cancelledByPhone?: string;
  cancellationReasonCode?: string;
  cancellationReason?: string;
  cancellationNote?: string;
  cancelledAt?: string;
  previousStatusBeforeCancel?: RideStatus;
  ratingId?: string;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: string;
  ratingPromptDismissed?: boolean;
  reviewModerationStatus?: ReviewModerationStatus;
  reviewModerationNote?: string;
  reviewModeratedAt?: string;
  reviewModeratedBy?: string;
  createdAt: string;
  acceptedAt?: string;
  completedAt?: string;
  arrivalCodeVerified?: boolean;
}

export interface ComplaintModel {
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
}

export interface AdminNotification {
  id: string;
  type: 'driver_verification' | 'registration' | 'ride_alert' | 'complaint';
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  targetRoute?: string;
}

export interface DashboardStats {
  totalCustomers: number;
  totalDrivers: number;
  pendingDrivers: number;
  approvedDrivers: number;
  rejectedDrivers: number;
  totalRides: number;
  activeRides: number;
  completedRides: number;
  cancelledRides: number;
  totalDriverFareVolume: number;
}

export type ReportEntityType =
  | 'customers'
  | 'drivers'
  | 'rides'
  | 'payments'
  | 'complaints'
  | 'notifications'
  | 'settings';

export type BackupType = 'manual' | 'scheduled';
export type BackupStatus = 'completed' | 'in_progress' | 'failed';

export interface BackupRecord {
  id: string;
  createdAt: string;
  type: BackupType;
  sizeBytes: number;
  status: BackupStatus;
  storageProvider: string;
  encrypted: boolean;
  collectionsCount?: number;
  errorMessage?: string;
}

export interface BackupScheduleConfig {
  enabled: boolean;
  cronExpression: string; // e.g. '0 2 * * *'
  timezone: string; // 'Asia/Kolkata' (02:00 AM IST)
  lastRunAt?: string;
  lastStatus?: BackupStatus;
  nextRunAt?: string;
}

export interface BackupAuditLog {
  id: string;
  action: 'backup_created' | 'backup_downloaded' | 'restore_initiated' | 'restore_completed' | 'restore_failed';
  backupId: string;
  adminId: string;
  adminName: string;
  timestamp: string;
  details: string;
}

export type AppUpdateType = 'mandatory' | 'optional';

export interface AppUpdateConfig {
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateType: AppUpdateType;
  title: string;
  description: string;
  releaseNotes: string;
  enabled: boolean;
  updatedAt: string;
  source: 'local_preview' | 'backend' | 'remote_api';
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

export type PushNotificationStatus =
  | 'draft'
  | 'scheduled'
  | 'published_preview';

export interface AdminPushNotificationRecord {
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
  status: PushNotificationStatus;
}

