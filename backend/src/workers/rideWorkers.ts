import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../logs/logger';
import { type BackupService } from '../modules/backup/backup.service';
import { type PushNotificationService } from '../modules/notifications/pushNotification.service';
import { type RideService } from '../modules/rides/ride.service';

export interface RideWorkersOptions {
  rideService: RideService;
  pushService?: PushNotificationService;
  backupService?: BackupService;
  logger: Logger;
  dispatchSweepIntervalMs: number;
  outboxSweepIntervalMs: number;
  outboxMaxAttempts: number;
  outboxRetryBaseDelayMs: number;
  outboxLockTtlMs: number;
  pushSweepIntervalMs?: number;
  pushLockTtlMs?: number;
  backupSweepIntervalMs?: number;
  backupLockTtlMs?: number;
  isInfrastructureReady?: () => boolean;
  workerId?: string;
}

export class RideBackgroundWorkers {
  private readonly rideService: RideService;
  private readonly pushService?: PushNotificationService;
  private readonly backupService?: BackupService;
  private readonly logger: Logger;
  private readonly dispatchSweepIntervalMs: number;
  private readonly outboxSweepIntervalMs: number;
  private readonly outboxMaxAttempts: number;
  private readonly outboxRetryBaseDelayMs: number;
  private readonly outboxLockTtlMs: number;
  private readonly pushSweepIntervalMs: number;
  private readonly pushLockTtlMs: number;
  private readonly backupSweepIntervalMs: number;
  private readonly backupLockTtlMs: number;
  private readonly isInfrastructureReady: () => boolean;
  private readonly workerId: string;

  private dispatchTimer: NodeJS.Timeout | null = null;
  private outboxTimer: NodeJS.Timeout | null = null;
  private pushTimer: NodeJS.Timeout | null = null;
  private backupTimer: NodeJS.Timeout | null = null;
  private dispatchRunning = false;
  private outboxRunning = false;
  private pushRunning = false;
  private backupRunning = false;
  private stopped = false;

  constructor(options: RideWorkersOptions) {
    this.rideService = options.rideService;
    this.pushService = options.pushService;
    this.backupService = options.backupService;
    this.logger = options.logger;
    this.dispatchSweepIntervalMs = options.dispatchSweepIntervalMs;
    this.outboxSweepIntervalMs = options.outboxSweepIntervalMs;
    this.outboxMaxAttempts = options.outboxMaxAttempts;
    this.outboxRetryBaseDelayMs = options.outboxRetryBaseDelayMs;
    this.outboxLockTtlMs = options.outboxLockTtlMs;
    this.pushSweepIntervalMs = options.pushSweepIntervalMs ?? 5000;
    this.pushLockTtlMs = options.pushLockTtlMs ?? 30000;
    this.backupSweepIntervalMs = options.backupSweepIntervalMs ?? 60000;
    this.backupLockTtlMs = options.backupLockTtlMs ?? 120000;
    this.isInfrastructureReady = options.isInfrastructureReady ?? (() => true);
    this.workerId = options.workerId ?? `worker-${crypto.randomUUID().slice(0, 8)}`;
  }

  public start(): void {
    this.stopped = false;
    if (!this.dispatchTimer) {
      this.dispatchTimer = setInterval(() => {
        void this.runDispatchSweepOnce();
      }, this.dispatchSweepIntervalMs);
      this.dispatchTimer.unref();
    }

    if (!this.outboxTimer) {
      this.outboxTimer = setInterval(() => {
        void this.runOutboxSweepOnce();
      }, this.outboxSweepIntervalMs);
      this.outboxTimer.unref();
    }

    if (this.pushService && !this.pushTimer) {
      this.pushTimer = setInterval(() => {
        void this.runPushSweepOnce();
      }, this.pushSweepIntervalMs);
      this.pushTimer.unref();
    }

    if (this.backupService && !this.backupTimer) {
      this.backupTimer = setInterval(() => {
        void this.runBackupSweepOnce();
      }, this.backupSweepIntervalMs);
      this.backupTimer.unref();
    }

    this.logger.info('Started ride background workers', {
      workerId: this.workerId,
      dispatchSweepIntervalMs: this.dispatchSweepIntervalMs,
      outboxSweepIntervalMs: this.outboxSweepIntervalMs,
    });
  }

  public async stop(): Promise<void> {
    this.stopped = true;
    if (this.dispatchTimer) {
      clearInterval(this.dispatchTimer);
      this.dispatchTimer = null;
    }
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = null;
    }
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
    if (this.backupTimer) {
      clearInterval(this.backupTimer);
      this.backupTimer = null;
    }

    // Drain any in-flight tick cleanly before process shutdown closes Mongo connections.
    while (
      this.dispatchRunning ||
      this.outboxRunning ||
      this.pushRunning ||
      this.backupRunning
    ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    }

    this.logger.info('Stopped ride background workers', {
      workerId: this.workerId,
    });
  }

  public async runDispatchSweepOnce(limit = 25): Promise<{
    scanned: number;
    advanced: number;
  }> {
    if (this.stopped || this.dispatchRunning || !this.isInfrastructureReady()) {
      return { scanned: 0, advanced: 0 };
    }
    this.dispatchRunning = true;
    try {
      const result = await this.rideService.processExpiredDispatchBatches(limit);
      if (result.advanced > 0) {
        this.logger.info('Background worker advanced expired dispatch batches', {
          workerId: this.workerId,
          scanned: result.scanned,
          advanced: result.advanced,
        });
      }
      return result;
    } catch (error) {
      const reason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Dispatch sweep failure';
      this.logger.warn('Dispatch expiry worker sweep failed cleanly', {
        workerId: this.workerId,
        reason,
      });
      return { scanned: 0, advanced: 0 };
    } finally {
      this.dispatchRunning = false;
    }
  }

  public async runOutboxSweepOnce(limit = 20): Promise<{
    claimed: number;
    completed: number;
    failed: number;
    exhausted: number;
  }> {
    if (this.stopped || this.outboxRunning || !this.isInfrastructureReady()) {
      return { claimed: 0, completed: 0, failed: 0, exhausted: 0 };
    }
    this.outboxRunning = true;
    try {
      const result = await this.rideService.processPendingCompletionOutboxes({
        workerId: this.workerId,
        maxAttempts: this.outboxMaxAttempts,
        retryBaseDelayMs: this.outboxRetryBaseDelayMs,
        lockTtlMs: this.outboxLockTtlMs,
        limit,
      });
      if (result.claimed > 0) {
        this.logger.info('Background worker processed completion outbox batch', {
          workerId: this.workerId,
          ...result,
        });
      }
      return result;
    } catch (error) {
      const reason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Outbox sweep failure';
      this.logger.warn('Completion outbox worker sweep failed cleanly', {
        workerId: this.workerId,
        reason,
      });
      return { claimed: 0, completed: 0, failed: 0, exhausted: 0 };
    } finally {
      this.outboxRunning = false;
    }
  }

  public async runPushSweepOnce(limit = 25): Promise<{
    campaignsDispatched: number;
    claimed: number;
    sent: number;
    retrying: number;
    failedOrExhausted: number;
  }> {
    if (
      this.stopped ||
      this.pushRunning ||
      !this.pushService ||
      !this.pushService.isFcmConfigured() ||
      !this.isInfrastructureReady()
    ) {
      return {
        campaignsDispatched: 0,
        claimed: 0,
        sent: 0,
        retrying: 0,
        failedOrExhausted: 0,
      };
    }
    this.pushRunning = true;
    try {
      const campaignsDispatched =
        await this.pushService.processDueScheduledCampaigns(10);
      const retryRes = await this.pushService.processPendingRetries({
        workerId: this.workerId,
        lockTtlMs: this.pushLockTtlMs,
        limit,
      });
      return {
        campaignsDispatched,
        ...retryRes,
      };
    } catch (error) {
      const reason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Push sweep failure';
      this.logger.warn('FCM push worker sweep failed cleanly', {
        workerId: this.workerId,
        reason,
      });
      return {
        campaignsDispatched: 0,
        claimed: 0,
        sent: 0,
        retrying: 0,
        failedOrExhausted: 0,
      };
    } finally {
      this.pushRunning = false;
    }
  }

  public async runBackupSweepOnce(): Promise<{
    scheduledCreated: number;
    claimed: number;
    completed: number;
    failed: number;
    cleanedUp: number;
  }> {
    if (
      this.stopped ||
      this.backupRunning ||
      !this.backupService ||
      !this.backupService.isConfigured() ||
      !this.isInfrastructureReady()
    ) {
      return {
        scheduledCreated: 0,
        claimed: 0,
        completed: 0,
        failed: 0,
        cleanedUp: 0,
      };
    }
    this.backupRunning = true;
    try {
      return await this.backupService.runScheduledAndRetrySweep({
        workerId: this.workerId,
        lockTtlMs: this.backupLockTtlMs,
      });
    } catch (error) {
      const reason =
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Backup sweep failure';
      this.logger.warn('Backup worker sweep failed cleanly', {
        workerId: this.workerId,
        reason,
      });
      return {
        scheduledCreated: 0,
        claimed: 0,
        completed: 0,
        failed: 0,
        cleanedUp: 0,
      };
    } finally {
      this.backupRunning = false;
    }
  }
}

