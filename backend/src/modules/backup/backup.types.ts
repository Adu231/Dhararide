export type BackupSource = 'profile_db' | 'ride_db' | 'kyc_documents';
export type BackupTriggerType = 'manual' | 'scheduled' | 'pre_restore_safety';
export type BackupStatus = 'completed' | 'in_progress' | 'failed';
export type BackupVerificationStatus =
  | 'unverified'
  | 'verified'
  | 'corrupted'
  | 'missing';
export type BackupEnvironment = 'development' | 'test' | 'production';

export type BackupAuditAction =
  | 'backup_created'
  | 'backup_verified'
  | 'backup_cleaned_up'
  | 'backup_downloaded'
  | 'restore_dry_run'
  | 'restore_initiated'
  | 'restore_completed'
  | 'restore_failed';

export interface BackupJobRecord {
  id: string;
  type: 'manual' | 'scheduled';
  source: BackupSource;
  triggerType: BackupTriggerType;
  environment: BackupEnvironment;
  sizeBytes: number;
  plaintextSizeBytes: number;
  status: BackupStatus;
  storageProvider: string;
  storageKey?: string;
  encrypted: boolean;
  plaintextSha256?: string;
  ciphertextSha256?: string;
  verificationStatus: BackupVerificationStatus;
  verifiedAt?: string;
  collectionsCount: number;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
  attempts: number;
  maxAttempts: number;
  nextRetryAt?: string;
  lockedUntil?: string;
  lockedBy?: string;
  isRestoring: boolean;
  isLatestKnownGood: boolean;
  dedupKey?: string;
  idempotencyKey?: string;
  createdByAdminId?: string;
  createdAt: string;
}

export interface BackupRestoreJobRecord {
  id: string;
  backupId: string;
  source: BackupSource;
  environment: BackupEnvironment;
  dryRun: boolean;
  status: 'in_progress' | 'completed' | 'partially_failed' | 'failed';
  safetyBackupId?: string;
  restoredCollections: string[];
  failedCollections: Array<{ name: string; error: string }>;
  initiatedByAdminId: string;
  initiatedByAdminName: string;
  errorMessage?: string;
  startedAt: string;
  completedAt?: string;
}

export interface BackupSnapshotPayload {
  formatVersion: 1;
  backupId: string;
  source: BackupSource;
  environment: BackupEnvironment;
  exportedAt: string;
  collections: Record<string, unknown[]>;
  kycObjects?: Array<{
    driverId: string;
    slot: string;
    storageKey: string;
    sha256Digest: string;
    mimeType: string;
    contentBase64: string;
  }>;
}

export interface BackupExportResult {
  buffer: Buffer;
  collectionsCount: number;
}

export interface RestoreExecutionResult {
  dryRun: boolean;
  status: 'completed' | 'partially_failed' | 'failed';
  collectionsCount: number;
  restoredCollections: string[];
  failedCollections: Array<{ name: string; error: string }>;
}

export interface BackupPolicyConfig {
  enabled: boolean;
  environment: BackupEnvironment;
  profileIntervalHours: number;
  rideIntervalHours: number;
  kycIntervalHours: number;
  retentionDays: number;
  retentionMinKeep: number;
  maxAttempts: number;
  retryBaseDelayMs: number;
}

