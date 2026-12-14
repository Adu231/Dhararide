import { type Connection, type Model, Schema, type Types } from 'mongoose';
import { type UserRole } from '../auth/auth.types';
import {
  type ComplaintStatus,
  type PushNotificationType,
  type PushTargetAudience,
} from './admin.types';

export interface AdminAuditLogDocument {
  _id: Types.ObjectId;
  adminUserId: string;
  action: string;
  targetType:
    | 'customer'
    | 'driver'
    | 'ride'
    | 'complaint'
    | 'app_update'
    | 'backup'
    | 'notification';
  targetId: string;
  details?: string;
  requestId?: string;
  createdAt: Date;
}

export interface AdminAppUpdateConfigDocument {
  _id: Types.ObjectId;
  configKey: string;
  latestVersionName: string;
  latestVersionCode: number;
  minSupportedVersionCode: number;
  updateType: 'mandatory' | 'optional';
  title: string;
  description: string;
  releaseNotes: string;
  enabled: boolean;
  updatedByAdminId: string;
  updatedAt: Date;
  createdAt: Date;
}

export interface AdminNotificationAckDocument {
  _id: Types.ObjectId;
  notificationId: string;
  acknowledgedByAdminId: string;
  acknowledgedAt: Date;
}

export type AdminPushCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'sent'
  | 'partially_sent'
  | 'failed'
  | 'published_preview';

export interface AdminPushDeliverySummary {
  totalRecipients: number;
  totalDevicesTargeted: number;
  successCount: number;
  failureCount: number;
  invalidTokensRemoved: number;
}

export interface AdminPushNotificationDocument {
  _id: Types.ObjectId;
  title: string;
  message: string;
  notificationType: PushNotificationType;
  targetAudience: PushTargetAudience;
  specificUserQuery?: string;
  deepLink?: string;
  scheduleMode: 'send_now' | 'schedule';
  scheduledFor?: Date;
  status: AdminPushCampaignStatus;
  deliverySummary?: AdminPushDeliverySummary;
  sentAt?: Date;
  lastError?: string;
  createdByAdminId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminBackupRecordDocument {
  _id: Types.ObjectId;
  type: 'manual' | 'scheduled';
  source?: 'profile_db' | 'ride_db' | 'kyc_documents';
  triggerType?: 'manual' | 'scheduled' | 'pre_restore_safety';
  environment?: 'development' | 'test' | 'production';
  sizeBytes: number;
  plaintextSizeBytes?: number;
  status: 'completed' | 'in_progress' | 'failed';
  storageProvider: string;
  storageKey?: string;
  encrypted: boolean;
  plaintextSha256?: string;
  ciphertextSha256?: string;
  verificationStatus?: 'unverified' | 'verified' | 'corrupted' | 'missing';
  verifiedAt?: Date;
  collectionsCount?: number;
  errorMessage?: string;
  startedAt?: Date;
  completedAt?: Date;
  expiresAt?: Date;
  attempts?: number;
  maxAttempts?: number;
  nextRetryAt?: Date;
  lockedUntil?: Date;
  lockedBy?: string;
  isRestoring?: boolean;
  isLatestKnownGood?: boolean;
  dedupKey?: string;
  idempotencyKey?: string;
  createdByAdminId?: string;
  createdAt: Date;
}

export interface AdminBackupAuditLogDocument {
  _id: Types.ObjectId;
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
  details: string;
  createdAt: Date;
}

export interface SupportComplaintDocument {
  _id: Types.ObjectId;
  userId: string;
  userName: string;
  userRole: UserRole;
  rideId?: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  adminNotes?: string;
  updatedByAdminId?: string;
  idempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const adminAuditLogSchema = new Schema<AdminAuditLogDocument>(
  {
    adminUserId: { type: String, required: true, index: true },
    action: { type: String, required: true, maxlength: 100 },
    targetType: {
      type: String,
      enum: [
        'customer',
        'driver',
        'ride',
        'complaint',
        'app_update',
        'backup',
        'notification',
      ],
      required: true,
    },
    targetId: { type: String, required: true, maxlength: 120 },
    details: { type: String, required: false, maxlength: 500 },
    requestId: { type: String, required: false },
  },
  {
    collection: 'admin_audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

adminAuditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

const adminAppUpdateConfigSchema = new Schema<AdminAppUpdateConfigDocument>(
  {
    configKey: { type: String, required: true, unique: true, default: 'global' },
    latestVersionName: { type: String, required: true, trim: true },
    latestVersionCode: { type: Number, required: true, min: 1 },
    minSupportedVersionCode: { type: Number, required: true, min: 1 },
    updateType: {
      type: String,
      enum: ['mandatory', 'optional'],
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    releaseNotes: { type: String, required: true, trim: true, maxlength: 2000 },
    enabled: { type: Boolean, required: true, default: false },
    updatedByAdminId: { type: String, required: true },
  },
  {
    collection: 'admin_app_update_config',
    timestamps: true,
  },
);

const adminNotificationAckSchema = new Schema<AdminNotificationAckDocument>(
  {
    notificationId: { type: String, required: true, unique: true },
    acknowledgedByAdminId: { type: String, required: true },
    acknowledgedAt: { type: Date, required: true },
  },
  {
    collection: 'admin_notification_acks',
  },
);

const adminPushNotificationSchema = new Schema<AdminPushNotificationDocument>(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    notificationType: {
      type: String,
      enum: [
        'general_announcement',
        'ride_booking_reminder',
        'important_notice',
        'service_update',
        'promotional',
        'maintenance_alert',
        'custom',
      ],
      required: true,
    },
    targetAudience: {
      type: String,
      enum: ['all_users', 'customers', 'drivers', 'specific_user'],
      required: true,
    },
    specificUserQuery: { type: String, required: false, maxlength: 120 },
    deepLink: { type: String, required: false, maxlength: 240 },
    scheduleMode: {
      type: String,
      enum: ['send_now', 'schedule'],
      required: true,
    },
    scheduledFor: { type: Date, required: false },
    status: {
      type: String,
      enum: [
        'draft',
        'scheduled',
        'sending',
        'sent',
        'partially_sent',
        'failed',
        'published_preview',
      ],
      required: true,
      default: 'draft',
    },
    deliverySummary: {
      type: Schema.Types.Mixed,
      required: false,
    },
    sentAt: { type: Date, required: false },
    lastError: { type: String, required: false, maxlength: 500 },
    createdByAdminId: { type: String, required: true },
  },
  {
    collection: 'admin_push_notifications',
    timestamps: true,
  },
);

const adminBackupRecordSchema = new Schema<AdminBackupRecordDocument>(
  {
    type: { type: String, enum: ['manual', 'scheduled'], required: true },
    source: {
      type: String,
      enum: ['profile_db', 'ride_db', 'kyc_documents'],
      required: false,
      index: true,
    },
    triggerType: {
      type: String,
      enum: ['manual', 'scheduled', 'pre_restore_safety'],
      required: false,
    },
    environment: {
      type: String,
      enum: ['development', 'test', 'production'],
      required: false,
    },
    sizeBytes: { type: Number, required: true, min: 0 },
    plaintextSizeBytes: { type: Number, required: false, min: 0 },
    status: {
      type: String,
      enum: ['completed', 'in_progress', 'failed'],
      required: true,
      index: true,
    },
    storageProvider: { type: String, required: true, maxlength: 80 },
    storageKey: { type: String, required: false, maxlength: 300 },
    encrypted: { type: Boolean, required: true, default: true },
    plaintextSha256: { type: String, required: false, maxlength: 128 },
    ciphertextSha256: { type: String, required: false, maxlength: 128 },
    verificationStatus: {
      type: String,
      enum: ['unverified', 'verified', 'corrupted', 'missing'],
      required: false,
      default: 'unverified',
    },
    verifiedAt: { type: Date, required: false },
    collectionsCount: { type: Number, required: false },
    errorMessage: { type: String, required: false, maxlength: 500 },
    startedAt: { type: Date, required: false },
    completedAt: { type: Date, required: false },
    expiresAt: { type: Date, required: false, index: true },
    attempts: { type: Number, required: false, default: 0 },
    maxAttempts: { type: Number, required: false, default: 3 },
    nextRetryAt: { type: Date, required: false },
    lockedUntil: { type: Date, required: false },
    lockedBy: { type: String, required: false },
    isRestoring: { type: Boolean, required: false, default: false },
    isLatestKnownGood: { type: Boolean, required: false, default: false },
    dedupKey: { type: String, required: false },
    idempotencyKey: { type: String, required: false },
    createdByAdminId: { type: String, required: false },
  },
  {
    collection: 'admin_backup_records',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

adminBackupRecordSchema.index(
  { dedupKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupKey: { $exists: true, $type: 'string' } },
  },
);
adminBackupRecordSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $exists: true, $type: 'string' },
    },
  },
);

const adminBackupAuditLogSchema = new Schema<AdminBackupAuditLogDocument>(
  {
    action: {
      type: String,
      enum: [
        'backup_created',
        'backup_verified',
        'backup_cleaned_up',
        'backup_downloaded',
        'restore_dry_run',
        'restore_initiated',
        'restore_completed',
        'restore_failed',
      ],
      required: true,
    },
    backupId: { type: String, required: true },
    adminId: { type: String, required: true },
    adminName: { type: String, required: true },
    details: { type: String, required: true, maxlength: 500 },
  },
  {
    collection: 'admin_backup_audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

const supportComplaintSchema = new Schema<SupportComplaintDocument>(
  {
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true, trim: true, maxlength: 120 },
    userRole: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
    },
    rideId: { type: String, required: false, index: true },
    category: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['open', 'inReview', 'resolved', 'closed'],
      required: true,
      default: 'open',
      index: true,
    },
    adminNotes: { type: String, required: false, trim: true, maxlength: 1000 },
    updatedByAdminId: { type: String, required: false },
    idempotencyKey: { type: String, required: false, maxlength: 128 },
  },
  {
    collection: 'support_complaints',
    timestamps: true,
  },
);

supportComplaintSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $exists: true, $type: 'string' },
    },
  },
);

export interface ProfileAdminModels {
  AdminAuditLog: Model<AdminAuditLogDocument>;
  AdminAppUpdateConfig: Model<AdminAppUpdateConfigDocument>;
  AdminNotificationAck: Model<AdminNotificationAckDocument>;
  AdminPushNotification: Model<AdminPushNotificationDocument>;
  AdminBackupRecord: Model<AdminBackupRecordDocument>;
  AdminBackupAuditLog: Model<AdminBackupAuditLogDocument>;
}

export function getProfileAdminModels(
  connection: Connection,
): ProfileAdminModels {
  const AdminAuditLog =
    (connection.models['AdminAuditLog'] as Model<AdminAuditLogDocument> | undefined) ??
    connection.model<AdminAuditLogDocument>('AdminAuditLog', adminAuditLogSchema);

  const AdminAppUpdateConfig =
    (connection.models['AdminAppUpdateConfig'] as
      | Model<AdminAppUpdateConfigDocument>
      | undefined) ??
    connection.model<AdminAppUpdateConfigDocument>(
      'AdminAppUpdateConfig',
      adminAppUpdateConfigSchema,
    );

  const AdminNotificationAck =
    (connection.models['AdminNotificationAck'] as
      | Model<AdminNotificationAckDocument>
      | undefined) ??
    connection.model<AdminNotificationAckDocument>(
      'AdminNotificationAck',
      adminNotificationAckSchema,
    );

  const AdminPushNotification =
    (connection.models['AdminPushNotification'] as
      | Model<AdminPushNotificationDocument>
      | undefined) ??
    connection.model<AdminPushNotificationDocument>(
      'AdminPushNotification',
      adminPushNotificationSchema,
    );

  const AdminBackupRecord =
    (connection.models['AdminBackupRecord'] as
      | Model<AdminBackupRecordDocument>
      | undefined) ??
    connection.model<AdminBackupRecordDocument>(
      'AdminBackupRecord',
      adminBackupRecordSchema,
    );

  const AdminBackupAuditLog =
    (connection.models['AdminBackupAuditLog'] as
      | Model<AdminBackupAuditLogDocument>
      | undefined) ??
    connection.model<AdminBackupAuditLogDocument>(
      'AdminBackupAuditLog',
      adminBackupAuditLogSchema,
    );

  return {
    AdminAuditLog,
    AdminAppUpdateConfig,
    AdminNotificationAck,
    AdminPushNotification,
    AdminBackupRecord,
    AdminBackupAuditLog,
  };
}

export interface RideComplaintModelSet {
  SupportComplaint: Model<SupportComplaintDocument>;
}

export function getRideComplaintModels(
  connection: Connection,
): RideComplaintModelSet {
  const SupportComplaint =
    (connection.models['SupportComplaint'] as
      | Model<SupportComplaintDocument>
      | undefined) ??
    connection.model<SupportComplaintDocument>(
      'SupportComplaint',
      supportComplaintSchema,
    );

  return { SupportComplaint };
}

