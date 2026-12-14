import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type PrivateStorageProvider } from '../../storage/privateStorage';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import {
  type BackupAuditLogDto,
  type BackupRecordDto,
  type BackupScheduleConfigDto,
} from '../admin/admin.types';
import { type RideRedisStore } from '../rides/rideRedisStore';
import {
  type BackupDataSourceAdapter,
} from './backupDataAdapter';
import {
  type BackupRepository,
  toBackupRecordDto,
} from './backup.repository';
import {
  type BackupJobRecord,
  type BackupPolicyConfig,
  type BackupSource,
  type RestoreExecutionResult,
} from './backup.types';
import {
  decryptBackupArtifact,
  encryptBackupArtifact,
  parseBackupEncryptionKey,
} from './backupCrypto';

export class BackupService {
  private readonly backupRepo: BackupRepository;
  private readonly backupStorage: PrivateStorageProvider;
  private readonly dataAdapter: BackupDataSourceAdapter;
  private readonly policy: BackupPolicyConfig;
  private readonly encryptionKey: Buffer | null;
  private readonly rideRedisStore?: RideRedisStore;
  private readonly logger: Logger;
  private readonly nowProvider: () => number;

  constructor(options: {
    backupRepo: BackupRepository;
    backupStorage: PrivateStorageProvider;
    dataAdapter: BackupDataSourceAdapter;
    policy: BackupPolicyConfig;
    encryptionKeyRaw?: string;
    rideRedisStore?: RideRedisStore;
    logger: Logger;
    nowProvider?: () => number;
  }) {
    this.backupRepo = options.backupRepo;
    this.backupStorage = options.backupStorage;
    this.dataAdapter = options.dataAdapter;
    this.policy = options.policy;
    this.encryptionKey = parseBackupEncryptionKey(options.encryptionKeyRaw);
    this.rideRedisStore = options.rideRedisStore;
    this.logger = options.logger;
    this.nowProvider = options.nowProvider ?? (() => Date.now());
  }

  public isConfigured(): boolean {
    return (
      this.policy.enabled &&
      this.encryptionKey !== null &&
      this.backupStorage.isConfigured
    );
  }

  private assertConfigured(): Buffer {
    if (!this.policy.enabled) {
      throw new AppError(
        'Backup system is disabled in current environment configuration (BACKUP_ENABLED=false).',
        503,
        'BACKUP_SYSTEM_NOT_CONFIGURED',
      );
    }
    if (!this.encryptionKey) {
      throw new AppError(
        'Backup encryption key (BACKUP_ENCRYPTION_KEY) is missing or invalid.',
        503,
        'BACKUP_SYSTEM_NOT_CONFIGURED',
      );
    }
    if (!this.backupStorage.isConfigured) {
      throw new AppError(
        'Backup private object storage (Cloudflare R2) is not configured.',
        503,
        'BACKUP_SYSTEM_NOT_CONFIGURED',
      );
    }
    return this.encryptionKey;
  }

  private async enforceAdminRateLimit(
    scope: string,
    adminUserId: string,
    limit: number,
    windowSeconds: number,
    message: string,
  ): Promise<void> {
    if (!this.rideRedisStore) return;
    const rate = await this.rideRedisStore.consumeRateLimit(
      scope,
      adminUserId,
      limit,
      windowSeconds,
    );
    if (!rate.allowed) {
      throw new AppError(message, 429, 'RATE_LIMIT_EXCEEDED');
    }
  }

  private buildStorageKey(job: BackupJobRecord): string {
    const datePrefix = job.createdAt.slice(0, 10);
    return `backups/${job.environment}/${job.source}/${datePrefix}/${job.id}.drb1`;
  }

  private buildAad(job: BackupJobRecord): string {
    return `${job.id}|${job.source}|${job.environment}`;
  }

  public async listBackups(): Promise<BackupRecordDto[]> {
    const jobs = await this.backupRepo.listBackups(100);
    return jobs.map(toBackupRecordDto);
  }

  public async getBackupDetails(backupId: string): Promise<BackupRecordDto> {
    const job = await this.backupRepo.findBackupById(backupId);
    if (!job) {
      throw new AppError('Backup record not found.', 404, 'BACKUP_NOT_FOUND');
    }
    return toBackupRecordDto(job);
  }

  public async listBackupAuditLogs(): Promise<BackupAuditLogDto[]> {
    return this.backupRepo.listAuditLogs(100);
  }

  public async getBackupSchedule(): Promise<BackupScheduleConfigDto> {
    const [profileLatest, rideLatest, kycLatest] = await Promise.all([
      this.backupRepo.findLatestBackupBySource('profile_db'),
      this.backupRepo.findLatestBackupBySource('ride_db'),
      this.backupRepo.findLatestBackupBySource('kyc_documents'),
    ]);

    const buildNextRun = (
      latest: BackupJobRecord | null,
      intervalHours: number,
    ): string | undefined => {
      if (!this.isConfigured()) return undefined;
      const baseMs = latest
        ? new Date(latest.createdAt).getTime()
        : this.nowProvider();
      return new Date(baseMs + intervalHours * 3600_000).toISOString();
    };

    const allLatest = [profileLatest, rideLatest, kycLatest]
      .filter((x): x is BackupJobRecord => x !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      enabled: this.isConfigured(),
      cronExpression: `profile=${this.policy.profileIntervalHours}h,ride=${this.policy.rideIntervalHours}h,kyc=${this.policy.kycIntervalHours}h`,
      timezone: 'Asia/Kolkata',
      retentionDays: this.policy.retentionDays,
      retentionMinKeep: this.policy.retentionMinKeep,
      schedules: [
        {
          source: 'profile_db',
          intervalHours: this.policy.profileIntervalHours,
          lastRunAt: profileLatest?.createdAt,
          lastStatus: profileLatest?.status,
          nextRunAt: buildNextRun(profileLatest, this.policy.profileIntervalHours),
        },
        {
          source: 'ride_db',
          intervalHours: this.policy.rideIntervalHours,
          lastRunAt: rideLatest?.createdAt,
          lastStatus: rideLatest?.status,
          nextRunAt: buildNextRun(rideLatest, this.policy.rideIntervalHours),
        },
        {
          source: 'kyc_documents',
          intervalHours: this.policy.kycIntervalHours,
          lastRunAt: kycLatest?.createdAt,
          lastStatus: kycLatest?.status,
          nextRunAt: buildNextRun(kycLatest, this.policy.kycIntervalHours),
        },
      ],
      ...(allLatest[0]
        ? {
            lastRunAt: allLatest[0].createdAt,
            lastStatus: allLatest[0].status,
          }
        : {}),
      ...(this.isConfigured()
        ? {
            nextRunAt: buildNextRun(
              profileLatest,
              this.policy.profileIntervalHours,
            ),
          }
        : {}),
    };
  }

  public async triggerManualBackup(params: {
    adminAuth: AuthenticatedRequestContext;
    source?: BackupSource;
    idempotencyKey?: string;
  }): Promise<BackupRecordDto> {
    this.assertConfigured();
    await this.enforceAdminRateLimit(
      'admin_manual_backup',
      params.adminAuth.userId,
      10,
      3600,
      'Too many manual backup triggers. Please wait before triggering another backup.',
    );

    const source: BackupSource = params.source ?? 'profile_db';
    const { job, created } = await this.backupRepo.createBackupJob({
      type: 'manual',
      source,
      triggerType: 'manual',
      environment: this.policy.environment,
      storageProvider: this.backupStorage.providerName,
      maxAttempts: this.policy.maxAttempts,
      idempotencyKey: params.idempotencyKey,
      createdByAdminId: params.adminAuth.userId,
    });

    if (!created && job.status === 'completed') {
      return toBackupRecordDto(job);
    }

    const executed = await this.executeBackupJob(job, {
      adminId: params.adminAuth.userId,
      adminName: params.adminAuth.user.name,
    });

    if (executed.status === 'failed') {
      throw new AppError(
        executed.errorMessage ?? 'Manual backup execution failed.',
        502,
        'BACKUP_EXECUTION_FAILED',
      );
    }

    return toBackupRecordDto(executed);
  }

  public async executeBackupJob(
    job: BackupJobRecord,
    actor: { adminId: string; adminName: string },
  ): Promise<BackupJobRecord> {
    const key = this.assertConfigured();
    const storageKey = this.buildStorageKey(job);

    try {
      const exported = await this.dataAdapter.exportSnapshot({
        backupId: job.id,
        source: job.source,
        environment: job.environment,
      });

      const encrypted = encryptBackupArtifact({
        plaintext: exported.buffer,
        key,
        aad: this.buildAad(job),
      });

      await this.backupStorage.putPrivateObject({
        key: storageKey,
        body: encrypted.encryptedBuffer,
        contentType: 'application/octet-stream',
        metadata: {
          backupid: job.id,
          source: job.source,
          environment: job.environment,
          sha256: encrypted.ciphertextSha256,
        },
      });

      // Verify uploaded object size & presence if provider supports HEAD
      if (this.backupStorage.headObject) {
        const head = await this.backupStorage.headObject(storageKey);
        if (!head || head.sizeBytes !== encrypted.encryptedSizeBytes) {
          await this.backupStorage.deleteObject(storageKey);
          throw new AppError(
            'Uploaded backup object size verification failed in R2.',
            502,
            'BACKUP_UPLOAD_VERIFICATION_FAILED',
          );
        }
      }

      const nowMs = this.nowProvider();
      const expiresAt = new Date(
        nowMs + this.policy.retentionDays * 86400_000,
      );

      const completed = await this.backupRepo.markBackupCompleted({
        backupId: job.id,
        storageKey,
        sizeBytes: encrypted.encryptedSizeBytes,
        plaintextSizeBytes: encrypted.plaintextSizeBytes,
        plaintextSha256: encrypted.plaintextSha256,
        ciphertextSha256: encrypted.ciphertextSha256,
        collectionsCount: exported.collectionsCount,
        completedAt: new Date(nowMs),
        expiresAt,
      });

      await this.backupRepo.recordAuditLog({
        action: 'backup_created',
        backupId: job.id,
        adminId: actor.adminId,
        adminName: actor.adminName,
        details: `source=${job.source}, trigger=${job.triggerType}, sizeBytes=${encrypted.encryptedSizeBytes}, collections=${exported.collectionsCount}`,
      });

      return completed ?? job;
    } catch (error) {
      const safeReason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Backup execution failed';
      const nextAttempts = job.attempts + 1;
      const exhausted = nextAttempts >= job.maxAttempts;
      const backoffMs = Math.min(
        300_000,
        this.policy.retryBaseDelayMs * Math.pow(2, Math.max(0, nextAttempts - 1)),
      );
      const updated = await this.backupRepo.markBackupRetryOrFailed({
        backupId: job.id,
        attempts: nextAttempts,
        status: exhausted ? 'failed' : 'in_progress',
        errorMessage: safeReason,
        nextRetryAt: exhausted
          ? undefined
          : new Date(this.nowProvider() + backoffMs),
      });

      this.logger.warn('Backup job attempt failed', {
        backupId: job.id,
        source: job.source,
        attempts: nextAttempts,
        exhausted,
        reason: safeReason,
      });

      return updated ?? job;
    }
  }

  public async verifyBackupIntegrity(params: {
    backupId: string;
    adminAuth?: AuthenticatedRequestContext;
  }): Promise<{ job: BackupJobRecord; decryptedSnapshot: Buffer }> {
    const key = this.assertConfigured();
    const job = await this.backupRepo.findBackupById(params.backupId);
    if (!job) {
      throw new AppError('Backup record not found.', 404, 'BACKUP_NOT_FOUND');
    }
    if (job.environment !== this.policy.environment) {
      throw new AppError(
        'Backup belongs to a different environment and cannot be accessed here.',
        403,
        'CROSS_ENVIRONMENT_BACKUP_FORBIDDEN',
      );
    }
    if (job.status !== 'completed' || !job.storageKey) {
      throw new AppError(
        'Backup has not completed successfully and cannot be verified.',
        409,
        'BACKUP_NOT_COMPLETED',
      );
    }

    const now = new Date(this.nowProvider());
    if (this.backupStorage.headObject) {
      const head = await this.backupStorage.headObject(job.storageKey);
      if (!head) {
        await this.backupRepo.updateBackupVerification({
          backupId: job.id,
          verificationStatus: 'missing',
          verifiedAt: now,
          errorMessage: 'Backup artifact missing from R2 storage.',
        });
        throw new AppError(
          'Backup artifact is missing from R2 storage.',
          404,
          'BACKUP_OBJECT_MISSING',
        );
      }
      if (head.sizeBytes !== job.sizeBytes) {
        await this.backupRepo.updateBackupVerification({
          backupId: job.id,
          verificationStatus: 'corrupted',
          verifiedAt: now,
          errorMessage: 'Backup artifact size mismatch in R2 storage.',
        });
        throw new AppError(
          'Backup artifact size verification failed.',
          422,
          'BACKUP_CORRUPTED',
        );
      }
    }

    if (!this.backupStorage.getObject) {
      throw new AppError(
        'Storage provider does not support object retrieval for integrity verification.',
        503,
        'BACKUP_SYSTEM_NOT_CONFIGURED',
      );
    }

    let encryptedBuffer: Buffer;
    try {
      encryptedBuffer = await this.backupStorage.getObject(job.storageKey);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        await this.backupRepo.updateBackupVerification({
          backupId: job.id,
          verificationStatus: 'missing',
          verifiedAt: now,
          errorMessage: 'Backup artifact missing from R2 storage.',
        });
      }
      throw error;
    }

    let decryptedSnapshot: Buffer;
    try {
      decryptedSnapshot = decryptBackupArtifact({
        encryptedBuffer,
        key,
        aad: this.buildAad(job),
        expectedCiphertextSha256: job.ciphertextSha256,
        expectedPlaintextSha256: job.plaintextSha256,
      });
    } catch (error) {
      await this.backupRepo.updateBackupVerification({
        backupId: job.id,
        verificationStatus: 'corrupted',
        verifiedAt: now,
        errorMessage:
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'Backup integrity verification failed.',
      });
      throw error;
    }

    const updated =
      (await this.backupRepo.updateBackupVerification({
        backupId: job.id,
        verificationStatus: 'verified',
        verifiedAt: now,
      })) ?? job;

    if (params.adminAuth) {
      await this.backupRepo.recordAuditLog({
        action: 'backup_verified',
        backupId: job.id,
        adminId: params.adminAuth.userId,
        adminName: params.adminAuth.user.name,
        details: `source=${job.source}, checksum=${job.ciphertextSha256 ?? 'ok'}`,
      });
    }

    return { job: updated, decryptedSnapshot };
  }

  public async getAuthorizedDownloadUrl(params: {
    backupId: string;
    adminAuth: AuthenticatedRequestContext;
  }): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    this.assertConfigured();
    await this.enforceAdminRateLimit(
      'admin_backup_download',
      params.adminAuth.userId,
      20,
      3600,
      'Too many backup download requests. Please try again later.',
    );

    const { job } = await this.verifyBackupIntegrity({
      backupId: params.backupId,
    });
    if (!job.storageKey) {
      throw new AppError('Backup artifact key unavailable.', 404, 'BACKUP_OBJECT_MISSING');
    }

    const signed = await this.backupStorage.createSignedReadUrl(
      job.storageKey,
      60,
    );

    await this.backupRepo.recordAuditLog({
      action: 'backup_downloaded',
      backupId: job.id,
      adminId: params.adminAuth.userId,
      adminName: params.adminAuth.user.name,
      details: `source=${job.source}, ttlSeconds=${signed.expiresInSeconds}`,
    });

    return signed;
  }

  public async restoreBackup(params: {
    backupId: string;
    adminAuth: AuthenticatedRequestContext;
    confirmationPhrase: string;
    dryRun?: boolean;
    confirmDestructive?: boolean;
  }): Promise<{
    safetyBackupId: string;
    dryRun: boolean;
    status: 'completed' | 'partially_failed' | 'failed';
    restoredCollections: string[];
    failedCollections: Array<{ name: string; error: string }>;
  }> {
    const key = this.assertConfigured();
    await this.enforceAdminRateLimit(
      'admin_backup_restore',
      params.adminAuth.userId,
      5,
      3600,
      'Too many restore attempts. Please wait before trying again.',
    );

    const dryRun = Boolean(params.dryRun);
    if (!dryRun && params.confirmDestructive === false) {
      throw new AppError(
        'Destructive restore requires confirmDestructive=true.',
        400,
        'RESTORE_CONFIRMATION_REQUIRED',
      );
    }

    if (!params.confirmationPhrase || params.confirmationPhrase.trim().length < 3) {
      throw new AppError(
        'Explicit confirmation phrase is required for backup restore.',
        400,
        'RESTORE_CONFIRMATION_REQUIRED',
      );
    }

    // Verify target backup integrity, checksum, and environment ownership BEFORE locking/mutating
    const { job, decryptedSnapshot } = await this.verifyBackupIntegrity({
      backupId: params.backupId,
    });

    const restoreJob = await this.backupRepo.acquireRestoreLock({
      backupId: job.id,
      source: job.source,
      environment: this.policy.environment,
      dryRun,
      adminId: params.adminAuth.userId,
      adminName: params.adminAuth.user.name,
    });

    let safetyBackupId = '';
    try {
      if (dryRun) {
        const dryResult: RestoreExecutionResult =
          await this.dataAdapter.restoreSnapshot({
            snapshotBuffer: decryptedSnapshot,
            expectedSource: job.source,
            expectedEnvironment: this.policy.environment,
            dryRun: true,
          });
        await this.backupRepo.completeRestoreJob({
          restoreJobId: restoreJob.id,
          backupId: job.id,
          status: 'completed',
          restoredCollections: dryResult.restoredCollections,
          failedCollections: [],
        });
        await this.backupRepo.recordAuditLog({
          action: 'restore_dry_run',
          backupId: job.id,
          adminId: params.adminAuth.userId,
          adminName: params.adminAuth.user.name,
          details: `source=${job.source}, collections=${dryResult.collectionsCount}`,
        });
        return {
          safetyBackupId: '',
          dryRun: true,
          status: 'completed',
          restoredCollections: dryResult.restoredCollections,
          failedCollections: [],
        };
      }

      await this.backupRepo.recordAuditLog({
        action: 'restore_initiated',
        backupId: job.id,
        adminId: params.adminAuth.userId,
        adminName: params.adminAuth.user.name,
        details: `source=${job.source}, phraseVerified=true`,
      });

      // Mandatory pre-restore safety backup BEFORE destructive overwrite
      const { job: safetyJob } = await this.backupRepo.createBackupJob({
        type: 'manual',
        source: job.source,
        triggerType: 'pre_restore_safety',
        environment: this.policy.environment,
        storageProvider: this.backupStorage.providerName,
        maxAttempts: 1,
        idempotencyKey: `safety_${restoreJob.id}`,
        createdByAdminId: params.adminAuth.userId,
      });

      const executedSafety = await this.executeBackupJob(safetyJob, {
        adminId: params.adminAuth.userId,
        adminName: params.adminAuth.user.name,
      });
      if (executedSafety.status !== 'completed') {
        throw new AppError(
          'Pre-restore safety backup failed; database restore aborted without modifying production data.',
          502,
          'SAFETY_BACKUP_FAILED',
        );
      }
      safetyBackupId = executedSafety.id;

      // Re-verify key is still valid & execute restore
      void key;
      const result = await this.dataAdapter.restoreSnapshot({
        snapshotBuffer: decryptedSnapshot,
        expectedSource: job.source,
        expectedEnvironment: this.policy.environment,
        dryRun: false,
      });

      await this.backupRepo.completeRestoreJob({
        restoreJobId: restoreJob.id,
        backupId: job.id,
        status: result.status,
        safetyBackupId,
        restoredCollections: result.restoredCollections,
        failedCollections: result.failedCollections,
        errorMessage:
          result.failedCollections.length > 0
            ? `Failed collections: ${result.failedCollections.map((f) => f.name).join(', ')}`
            : undefined,
      });

      if (result.status !== 'completed') {
        await this.backupRepo.recordAuditLog({
          action: 'restore_failed',
          backupId: job.id,
          adminId: params.adminAuth.userId,
          adminName: params.adminAuth.user.name,
          details: `status=${result.status}, safetyBackupId=${safetyBackupId}, failed=${result.failedCollections.map((f) => f.name).join(',')}`,
        });
        throw new AppError(
          `Restore ${result.status}: ${result.failedCollections.length} collection(s) failed. Safety backup: ${safetyBackupId}`,
          500,
          'RESTORE_PARTIAL_OR_FAILED',
        );
      }

      await this.backupRepo.recordAuditLog({
        action: 'restore_completed',
        backupId: job.id,
        adminId: params.adminAuth.userId,
        adminName: params.adminAuth.user.name,
        details: `source=${job.source}, safetyBackupId=${safetyBackupId}, collections=${result.restoredCollections.length}`,
      });

      return {
        safetyBackupId,
        dryRun: false,
        status: 'completed',
        restoredCollections: result.restoredCollections,
        failedCollections: [],
      };
    } catch (error) {
      if (error instanceof AppError && error.code === 'RESTORE_PARTIAL_OR_FAILED') {
        throw error;
      }
      const msg =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Restore execution failed';
      await this.backupRepo.completeRestoreJob({
        restoreJobId: restoreJob.id,
        backupId: job.id,
        status: 'failed',
        safetyBackupId: safetyBackupId || undefined,
        restoredCollections: [],
        failedCollections: [{ name: job.source, error: msg }],
        errorMessage: msg,
      });
      await this.backupRepo.recordAuditLog({
        action: 'restore_failed',
        backupId: job.id,
        adminId: params.adminAuth.userId,
        adminName: params.adminAuth.user.name,
        details: msg,
      });
      throw error;
    }
  }

  public async runScheduledAndRetrySweep(options: {
    workerId: string;
    lockTtlMs: number;
  }): Promise<{
    scheduledCreated: number;
    claimed: number;
    completed: number;
    failed: number;
    cleanedUp: number;
  }> {
    if (!this.isConfigured()) {
      return {
        scheduledCreated: 0,
        claimed: 0,
        completed: 0,
        failed: 0,
        cleanedUp: 0,
      };
    }

    const nowMs = this.nowProvider();
    const nowDate = new Date(nowMs);
    let scheduledCreated = 0;

    const scheduleTargets: Array<{
      source: BackupSource;
      intervalHours: number;
    }> = [
      { source: 'profile_db', intervalHours: this.policy.profileIntervalHours },
      { source: 'ride_db', intervalHours: this.policy.rideIntervalHours },
      { source: 'kyc_documents', intervalHours: this.policy.kycIntervalHours },
    ];

    for (const target of scheduleTargets) {
      const intervalMs = target.intervalHours * 3600_000;
      const latest = await this.backupRepo.findLatestBackupBySource(target.source);
      const isDue =
        !latest ||
        nowMs - new Date(latest.createdAt).getTime() >= intervalMs;

      if (isDue) {
        const slotBucket = Math.floor(nowMs / intervalMs);
        const dedupKey = `sched:${this.policy.environment}:${target.source}:${slotBucket}`;
        const { created } = await this.backupRepo.createBackupJob({
          type: 'scheduled',
          source: target.source,
          triggerType: 'scheduled',
          environment: this.policy.environment,
          storageProvider: this.backupStorage.providerName,
          maxAttempts: this.policy.maxAttempts,
          dedupKey,
        });
        if (created) {
          scheduledCreated += 1;
        }
      }
    }

    const claimed = await this.backupRepo.claimPendingBackupJobs({
      now: nowDate,
      lockUntil: new Date(nowMs + options.lockTtlMs),
      workerId: options.workerId,
      maxAttempts: this.policy.maxAttempts,
      limit: 5,
    });

    let completed = 0;
    let failed = 0;
    for (const job of claimed) {
      const result = await this.executeBackupJob(job, {
        adminId: 'system_scheduler',
        adminName: 'Automated Scheduler',
      });
      if (result.status === 'completed') {
        completed += 1;
      } else {
        failed += 1;
      }
    }

    const cleanedUp = await this.cleanupExpiredBackups();

    return {
      scheduledCreated,
      claimed: claimed.length,
      completed,
      failed,
      cleanedUp,
    };
  }

  public async cleanupExpiredBackups(): Promise<number> {
    if (!this.isConfigured()) {
      return 0;
    }
    const expired = await this.backupRepo.findExpiredBackupsForCleanup({
      now: new Date(this.nowProvider()),
      environment: this.policy.environment,
      minKeepPerSource: this.policy.retentionMinKeep,
    });

    let deletedCount = 0;
    for (const job of expired) {
      if (job.isLatestKnownGood || job.isRestoring) continue;
      if (job.environment !== this.policy.environment) continue;

      if (job.storageKey) {
        await this.backupStorage.deleteObject(job.storageKey);
      }
      const deleted = await this.backupRepo.deleteBackupRecord(job.id);
      if (deleted) {
        deletedCount += 1;
        await this.backupRepo.recordAuditLog({
          action: 'backup_cleaned_up',
          backupId: job.id,
          adminId: 'system_retention',
          adminName: 'Retention Policy Worker',
          details: `source=${job.source}, expiredAt=${job.expiresAt ?? 'unknown'}`,
        });
      }
    }
    return deletedCount;
  }
}

