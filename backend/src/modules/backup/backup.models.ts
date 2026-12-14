import { type Connection, type Model, Schema, type Types } from 'mongoose';
import {
  type BackupEnvironment,
  type BackupSource,
} from './backup.types';

export interface BackupRestoreJobDocument {
  _id: Types.ObjectId;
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
  startedAt: Date;
  completedAt?: Date;
}

const backupRestoreJobSchema = new Schema<BackupRestoreJobDocument>(
  {
    backupId: { type: String, required: true, index: true },
    source: {
      type: String,
      enum: ['profile_db', 'ride_db', 'kyc_documents'],
      required: true,
    },
    environment: {
      type: String,
      enum: ['development', 'test', 'production'],
      required: true,
    },
    dryRun: { type: Boolean, required: true },
    status: {
      type: String,
      enum: ['in_progress', 'completed', 'partially_failed', 'failed'],
      required: true,
      index: true,
    },
    safetyBackupId: { type: String, required: false },
    restoredCollections: { type: [String], required: true, default: [] },
    failedCollections: {
      type: [
        new Schema(
          {
            name: { type: String, required: true },
            error: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      required: true,
      default: [],
    },
    initiatedByAdminId: { type: String, required: true },
    initiatedByAdminName: { type: String, required: true },
    errorMessage: { type: String, required: false, maxlength: 500 },
    startedAt: { type: Date, required: true, default: () => new Date() },
    completedAt: { type: Date, required: false },
  },
  {
    collection: 'admin_restore_jobs',
  },
);

export interface ProfileBackupModels {
  BackupRestoreJob: Model<BackupRestoreJobDocument>;
}

export function getProfileBackupModels(
  connection: Connection,
): ProfileBackupModels {
  const BackupRestoreJob =
    (connection.models['BackupRestoreJob'] as
      | Model<BackupRestoreJobDocument>
      | undefined) ??
    connection.model<BackupRestoreJobDocument>(
      'BackupRestoreJob',
      backupRestoreJobSchema,
    );

  return { BackupRestoreJob };
}

