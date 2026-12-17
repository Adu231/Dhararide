import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import {
  type AdminBackupRecordDocument,
  getProfileAdminModels,
} from '../admin/admin.models';
import {
  type BackupAuditLogDto,
  type BackupRecordDto,
} from '../admin/admin.types';
import {
  type BackupRestoreJobDocument,
  getProfileBackupModels,
} from './backup.models';
import {
  type BackupAuditAction,
  type BackupEnvironment,
  type BackupJobRecord,
  type BackupRestoreJobRecord,
  type BackupSource,
  type BackupStatus,
  type BackupTriggerType,
  type BackupVerificationStatus,
} from './backup.types';

export interface CreateBackupJobInput {
  type: 'manual' | 'scheduled';
  source: BackupSource;
  triggerType: BackupTriggerType;
  environment: BackupEnvironment;
  storageProvider: string;
  maxAttempts: number;
  dedupKey?: string;
  idempotencyKey?: string;
  createdByAdminId?: string;
}

export interface BackupRepository {
  createBackupJob(
    input: CreateBackupJobInput,
  ): Promise<{ job: BackupJobRecord; created: boolean }>;
  findBackupById(backupId: string): Promise<BackupJobRecord | null>;
  listBackups(limit?: number): Promise<BackupJobRecord[]>;
  findLatestBackupBySource(source: BackupSource): Promise<BackupJobRecord | null>;
  claimPendingBackupJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<BackupJobRecord[]>;
  markBackupCompleted(params: {
    backupId: string;
    storageKey: string;
    sizeBytes: number;
    plaintextSizeBytes: number;
    plaintextSha256: string;
    ciphertextSha256: string;
    collectionsCount: number;
    completedAt: Date;
    expiresAt: Date;
  }): Promise<BackupJobRecord | null>;
  markBackupRetryOrFailed(params: {
    backupId: string;
    attempts: number;
    status: 'in_progress' | 'failed';
    errorMessage: string;
    nextRetryAt?: Date;
  }): Promise<BackupJobRecord | null>;
  updateBackupVerification(params: {
    backupId: string;
    verificationStatus: BackupVerificationStatus;
    verifiedAt: Date;
    errorMessage?: string;
  }): Promise<BackupJobRecord | null>;
  findExpiredBackupsForCleanup(params: {
    now: Date;
    environment: BackupEnvironment;
    minKeepPerSource: number;
  }): Promise<BackupJobRecord[]>;
  deleteBackupRecord(backupId: string): Promise<boolean>;

  acquireRestoreLock(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
    dryRun: boolean;
    adminId: string;
    adminName: string;
  }): Promise<BackupRestoreJobRecord>;
  completeRestoreJob(params: {
    restoreJobId: string;
    backupId: string;
    status: 'completed' | 'partially_failed' | 'failed';
    safetyBackupId?: string;
    restoredCollections: string[];
    failedCollections: Array<{ name: string; error: string }>;
    errorMessage?: string;
  }): Promise<BackupRestoreJobRecord | null>;
  findActiveRestoreJob(): Promise<BackupRestoreJobRecord | null>;

  recordAuditLog(input: {
    action: BackupAuditAction;
    backupId: string;
    adminId: string;
    adminName: string;
    details: string;
  }): Promise<void>;
  listAuditLogs(limit?: number): Promise<BackupAuditLogDto[]>;
}

function mapBackupDoc(doc: AdminBackupRecordDocument): BackupJobRecord {
  return {
    id: doc._id.toString(),
    type: doc.type,
    source: doc.source ?? 'profile_db',
    triggerType: doc.triggerType ?? doc.type,
    environment: doc.environment ?? 'development',
    sizeBytes: doc.sizeBytes,
    plaintextSizeBytes: doc.plaintextSizeBytes ?? doc.sizeBytes,
    status: doc.status,
    storageProvider: doc.storageProvider,
    storageKey: doc.storageKey,
    encrypted: doc.encrypted,
    plaintextSha256: doc.plaintextSha256,
    ciphertextSha256: doc.ciphertextSha256,
    verificationStatus: doc.verificationStatus ?? 'unverified',
    verifiedAt: doc.verifiedAt?.toISOString(),
    collectionsCount: doc.collectionsCount ?? 0,
    errorMessage: doc.errorMessage,
    startedAt: doc.startedAt?.toISOString(),
    completedAt: doc.completedAt?.toISOString(),
    expiresAt: doc.expiresAt?.toISOString(),
    attempts: doc.attempts ?? 0,
    maxAttempts: doc.maxAttempts ?? 3,
    nextRetryAt: doc.nextRetryAt?.toISOString(),
    lockedUntil: doc.lockedUntil?.toISOString(),
    lockedBy: doc.lockedBy,
    isRestoring: Boolean(doc.isRestoring),
    isLatestKnownGood: Boolean(doc.isLatestKnownGood),
    dedupKey: doc.dedupKey,
    idempotencyKey: doc.idempotencyKey,
    createdByAdminId: doc.createdByAdminId,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function toBackupRecordDto(job: BackupJobRecord): BackupRecordDto {
  return {
    id: job.id,
    createdAt: job.createdAt,
    type: job.type,
    source: job.source,
    triggerType: job.triggerType,
    sizeBytes: job.sizeBytes,
    status: job.status,
    storageProvider: job.storageProvider,
    encrypted: job.encrypted,
    collectionsCount: job.collectionsCount,
    ...(job.plaintextSha256 ? { plaintextSha256: job.plaintextSha256 } : {}),
    ...(job.ciphertextSha256 ? { ciphertextSha256: job.ciphertextSha256 } : {}),
    verificationStatus: job.verificationStatus,
    ...(job.verifiedAt ? { verifiedAt: job.verifiedAt } : {}),
    isLatestKnownGood: job.isLatestKnownGood,
    ...(job.startedAt ? { startedAt: job.startedAt } : {}),
    ...(job.completedAt ? { completedAt: job.completedAt } : {}),
    ...(job.expiresAt ? { expiresAt: job.expiresAt } : {}),
    ...(job.errorMessage ? { errorMessage: job.errorMessage } : {}),
  };
}

function mapRestoreDoc(doc: BackupRestoreJobDocument): BackupRestoreJobRecord {
  return {
    id: doc._id.toString(),
    backupId: doc.backupId,
    source: doc.source,
    environment: doc.environment,
    dryRun: doc.dryRun,
    status: doc.status,
    safetyBackupId: doc.safetyBackupId,
    restoredCollections: [...doc.restoredCollections],
    failedCollections: doc.failedCollections.map((f) => ({
      name: f.name,
      error: f.error,
    })),
    initiatedByAdminId: doc.initiatedByAdminId,
    initiatedByAdminName: doc.initiatedByAdminName,
    errorMessage: doc.errorMessage,
    startedAt: doc.startedAt.toISOString(),
    completedAt: doc.completedAt?.toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

export class MongooseBackupRepository implements BackupRepository {
  private readonly getProfileConnection: () => Connection | null;

  constructor(getProfileConnection: () => Connection | null) {
    this.getProfileConnection = getProfileConnection;
  }

  private getModels() {
    const conn = this.getProfileConnection();
    if (!conn || conn.readyState !== 1) {
      throw new AppError(
        'Profile database is unavailable. Please try again later.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return {
      ...getProfileAdminModels(conn),
      ...getProfileBackupModels(conn),
    };
  }

  public async createBackupJob(
    input: CreateBackupJobInput,
  ): Promise<{ job: BackupJobRecord; created: boolean }> {
    const { AdminBackupRecord } = this.getModels();

    if (input.idempotencyKey) {
      const existingByIdem = await AdminBackupRecord.findOne({
        idempotencyKey: input.idempotencyKey,
      }).exec();
      if (existingByIdem) {
        return { job: mapBackupDoc(existingByIdem), created: false };
      }
    }

    if (input.dedupKey) {
      const existingByDedup = await AdminBackupRecord.findOne({
        dedupKey: input.dedupKey,
      }).exec();
      if (existingByDedup) {
        return { job: mapBackupDoc(existingByDedup), created: false };
      }
    }

    // Prevent overlapping in-progress backup jobs for the same source (unless pre-restore safety)
    if (input.triggerType !== 'pre_restore_safety') {
      const overlapping = await AdminBackupRecord.findOne({
        source: input.source,
        status: 'in_progress',
      }).exec();
      if (overlapping) {
        return { job: mapBackupDoc(overlapping), created: false };
      }
    }

    try {
      const doc = await AdminBackupRecord.create({
        type: input.type,
        source: input.source,
        triggerType: input.triggerType,
        environment: input.environment,
        sizeBytes: 0,
        status: 'in_progress',
        storageProvider: input.storageProvider,
        encrypted: true,
        verificationStatus: 'unverified',
        startedAt: new Date(),
        attempts: 0,
        maxAttempts: input.maxAttempts,
        isRestoring: false,
        isLatestKnownGood: false,
        ...(input.dedupKey ? { dedupKey: input.dedupKey } : {}),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        ...(input.createdByAdminId
          ? { createdByAdminId: input.createdByAdminId }
          : {}),
      });
      return { job: mapBackupDoc(doc), created: true };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const query = input.idempotencyKey
          ? { idempotencyKey: input.idempotencyKey }
          : { dedupKey: input.dedupKey };
        const existing = await AdminBackupRecord.findOne(query).exec();
        if (existing) {
          return { job: mapBackupDoc(existing), created: false };
        }
      }
      throw error;
    }
  }

  public async findBackupById(backupId: string): Promise<BackupJobRecord | null> {
    if (!Types.ObjectId.isValid(backupId)) {
      return null;
    }
    const { AdminBackupRecord } = this.getModels();
    const doc = await AdminBackupRecord.findById(backupId).exec();
    return doc ? mapBackupDoc(doc) : null;
  }

  public async listBackups(limit = 50): Promise<BackupJobRecord[]> {
    const { AdminBackupRecord } = this.getModels();
    const docs = await AdminBackupRecord.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs.map(mapBackupDoc);
  }

  public async findLatestBackupBySource(
    source: BackupSource,
  ): Promise<BackupJobRecord | null> {
    const { AdminBackupRecord } = this.getModels();
    const doc = await AdminBackupRecord.findOne({ source })
      .sort({ createdAt: -1 })
      .exec();
    return doc ? mapBackupDoc(doc) : null;
  }

  public async claimPendingBackupJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<BackupJobRecord[]> {
    const { AdminBackupRecord } = this.getModels();
    const claimed: BackupJobRecord[] = [];
    for (let i = 0; i < Math.max(1, params.limit); i++) {
      const doc = await AdminBackupRecord.findOneAndUpdate(
        {
          status: 'in_progress',
          $or: [{ attempts: { $exists: false } }, { attempts: { $lt: params.maxAttempts } }],
          $and: [
            {
              $or: [
                { lockedUntil: { $exists: false } },
                { lockedUntil: null },
                { lockedUntil: { $lte: params.now } },
              ],
            },
            {
              $or: [
                { nextRetryAt: { $exists: false } },
                { nextRetryAt: null },
                { nextRetryAt: { $lte: params.now } },
              ],
            },
          ],
        },
        {
          $set: {
            lockedUntil: params.lockUntil,
            lockedBy: params.workerId,
          },
        },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      ).exec();
      if (!doc) break;
      claimed.push(mapBackupDoc(doc));
    }
    return claimed;
  }

  public async markBackupCompleted(params: {
    backupId: string;
    storageKey: string;
    sizeBytes: number;
    plaintextSizeBytes: number;
    plaintextSha256: string;
    ciphertextSha256: string;
    collectionsCount: number;
    completedAt: Date;
    expiresAt: Date;
  }): Promise<BackupJobRecord | null> {
    if (!Types.ObjectId.isValid(params.backupId)) {
      return null;
    }
    const { AdminBackupRecord } = this.getModels();
    const doc = await AdminBackupRecord.findByIdAndUpdate(
      params.backupId,
      {
        $set: {
          status: 'completed' satisfies BackupStatus,
          storageKey: params.storageKey,
          sizeBytes: params.sizeBytes,
          plaintextSizeBytes: params.plaintextSizeBytes,
          plaintextSha256: params.plaintextSha256,
          ciphertextSha256: params.ciphertextSha256,
          verificationStatus: 'verified' satisfies BackupVerificationStatus,
          verifiedAt: params.completedAt,
          collectionsCount: params.collectionsCount,
          completedAt: params.completedAt,
          expiresAt: params.expiresAt,
          isLatestKnownGood: true,
        },
        $unset: {
          lockedUntil: 1,
          lockedBy: 1,
          nextRetryAt: 1,
          errorMessage: 1,
        },
        $inc: { attempts: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    if (doc && doc.source) {
      await AdminBackupRecord.updateMany(
        {
          _id: { $ne: doc._id },
          source: doc.source,
          isLatestKnownGood: true,
        },
        { $set: { isLatestKnownGood: false } },
      ).exec();
    }

    return doc ? mapBackupDoc(doc) : null;
  }

  public async markBackupRetryOrFailed(params: {
    backupId: string;
    attempts: number;
    status: 'in_progress' | 'failed';
    errorMessage: string;
    nextRetryAt?: Date;
  }): Promise<BackupJobRecord | null> {
    if (!Types.ObjectId.isValid(params.backupId)) {
      return null;
    }
    const { AdminBackupRecord } = this.getModels();
    const doc = await AdminBackupRecord.findByIdAndUpdate(
      params.backupId,
      {
        $set: {
          status: params.status,
          attempts: params.attempts,
          errorMessage: params.errorMessage.slice(0, 500),
          ...(params.nextRetryAt ? { nextRetryAt: params.nextRetryAt } : {}),
        },
        $unset: {
          lockedUntil: 1,
          lockedBy: 1,
          ...(params.nextRetryAt ? {} : { nextRetryAt: 1 }),
        },
      },
      { returnDocument: 'after' },
    ).exec();
    return doc ? mapBackupDoc(doc) : null;
  }

  public async updateBackupVerification(params: {
    backupId: string;
    verificationStatus: BackupVerificationStatus;
    verifiedAt: Date;
    errorMessage?: string;
  }): Promise<BackupJobRecord | null> {
    if (!Types.ObjectId.isValid(params.backupId)) {
      return null;
    }
    const { AdminBackupRecord } = this.getModels();
    const doc = await AdminBackupRecord.findByIdAndUpdate(
      params.backupId,
      {
        $set: {
          verificationStatus: params.verificationStatus,
          verifiedAt: params.verifiedAt,
          ...(params.errorMessage
            ? { errorMessage: params.errorMessage.slice(0, 500) }
            : {}),
        },
        ...(params.errorMessage ? {} : { $unset: { errorMessage: 1 } }),
      },
      { returnDocument: 'after' },
    ).exec();
    return doc ? mapBackupDoc(doc) : null;
  }

  public async findExpiredBackupsForCleanup(params: {
    now: Date;
    environment: BackupEnvironment;
    minKeepPerSource: number;
  }): Promise<BackupJobRecord[]> {
    const { AdminBackupRecord } = this.getModels();
    const sources: BackupSource[] = ['profile_db', 'ride_db', 'kyc_documents'];
    const expiredCandidates: BackupJobRecord[] = [];

    for (const source of sources) {
      const completedForSource = await AdminBackupRecord.find({
        source,
        environment: params.environment,
        status: 'completed',
      })
        .sort({ createdAt: -1 })
        .exec();

      const protectedIds = new Set(
        completedForSource
          .slice(0, params.minKeepPerSource)
          .map((d) => d._id.toString()),
      );

      for (const doc of completedForSource) {
        if (protectedIds.has(doc._id.toString())) continue;
        if (doc.isLatestKnownGood || doc.isRestoring) continue;
        if (doc.expiresAt && doc.expiresAt.getTime() <= params.now.getTime()) {
          expiredCandidates.push(mapBackupDoc(doc));
        }
      }
    }

    return expiredCandidates;
  }

  public async deleteBackupRecord(backupId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(backupId)) {
      return false;
    }
    const { AdminBackupRecord } = this.getModels();
    const res = await AdminBackupRecord.deleteOne({
      _id: new Types.ObjectId(backupId),
      isLatestKnownGood: { $ne: true },
      isRestoring: { $ne: true },
    }).exec();
    return res.deletedCount === 1;
  }

  public async acquireRestoreLock(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
    dryRun: boolean;
    adminId: string;
    adminName: string;
  }): Promise<BackupRestoreJobRecord> {
    const { AdminBackupRecord, BackupRestoreJob } = this.getModels();

    const activeRestore = await BackupRestoreJob.findOne({
      status: 'in_progress',
    }).exec();
    if (activeRestore) {
      throw new AppError(
        'Another restore operation is already in progress.',
        409,
        'RESTORE_IN_PROGRESS',
      );
    }

    const lockedBackup = await AdminBackupRecord.findOneAndUpdate(
      {
        _id: new Types.ObjectId(params.backupId),
        isRestoring: { $ne: true },
      },
      { $set: { isRestoring: true } },
      { returnDocument: 'after' },
    ).exec();

    if (!lockedBackup) {
      throw new AppError(
        'Target backup is missing or currently locked by another restore.',
        409,
        'RESTORE_IN_PROGRESS',
      );
    }

    const job = await BackupRestoreJob.create({
      backupId: params.backupId,
      source: params.source,
      environment: params.environment,
      dryRun: params.dryRun,
      status: 'in_progress',
      restoredCollections: [],
      failedCollections: [],
      initiatedByAdminId: params.adminId,
      initiatedByAdminName: params.adminName,
      startedAt: new Date(),
    });

    return mapRestoreDoc(job);
  }

  public async completeRestoreJob(params: {
    restoreJobId: string;
    backupId: string;
    status: 'completed' | 'partially_failed' | 'failed';
    safetyBackupId?: string;
    restoredCollections: string[];
    failedCollections: Array<{ name: string; error: string }>;
    errorMessage?: string;
  }): Promise<BackupRestoreJobRecord | null> {
    const { AdminBackupRecord, BackupRestoreJob } = this.getModels();

    if (Types.ObjectId.isValid(params.backupId)) {
      await AdminBackupRecord.updateOne(
        { _id: new Types.ObjectId(params.backupId) },
        { $set: { isRestoring: false } },
      ).exec();
    }

    if (!Types.ObjectId.isValid(params.restoreJobId)) {
      return null;
    }

    const doc = await BackupRestoreJob.findByIdAndUpdate(
      params.restoreJobId,
      {
        $set: {
          status: params.status,
          ...(params.safetyBackupId ? { safetyBackupId: params.safetyBackupId } : {}),
          restoredCollections: params.restoredCollections,
          failedCollections: params.failedCollections,
          ...(params.errorMessage
            ? { errorMessage: params.errorMessage.slice(0, 500) }
            : {}),
          completedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    ).exec();

    return doc ? mapRestoreDoc(doc) : null;
  }

  public async findActiveRestoreJob(): Promise<BackupRestoreJobRecord | null> {
    const { BackupRestoreJob } = this.getModels();
    const doc = await BackupRestoreJob.findOne({ status: 'in_progress' }).exec();
    return doc ? mapRestoreDoc(doc) : null;
  }

  public async recordAuditLog(input: {
    action: BackupAuditAction;
    backupId: string;
    adminId: string;
    adminName: string;
    details: string;
  }): Promise<void> {
    const { AdminBackupAuditLog } = this.getModels();
    await AdminBackupAuditLog.create({
      action: input.action,
      backupId: input.backupId,
      adminId: input.adminId,
      adminName: input.adminName,
      details: input.details.slice(0, 500),
    });
  }

  public async listAuditLogs(limit = 100): Promise<BackupAuditLogDto[]> {
    const { AdminBackupAuditLog } = this.getModels();
    const docs = await AdminBackupAuditLog.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs.map((d) => ({
      id: d._id.toString(),
      action: d.action,
      backupId: d.backupId,
      adminId: d.adminId,
      adminName: d.adminName,
      timestamp: d.createdAt.toISOString(),
      details: d.details,
    }));
  }
}

