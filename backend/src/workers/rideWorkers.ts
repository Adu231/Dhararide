import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../logs/logger';
import { type RideService } from '../modules/rides/ride.service';

export interface RideWorkersOptions {
  rideService: RideService;
  logger: Logger;
  dispatchSweepIntervalMs: number;
  outboxSweepIntervalMs: number;
  outboxMaxAttempts: number;
  outboxRetryBaseDelayMs: number;
  outboxLockTtlMs: number;
  isInfrastructureReady?: () => boolean;
  workerId?: string;
}

export class RideBackgroundWorkers {
  private readonly rideService: RideService;
  private readonly logger: Logger;
  private readonly dispatchSweepIntervalMs: number;
  private readonly outboxSweepIntervalMs: number;
  private readonly outboxMaxAttempts: number;
  private readonly outboxRetryBaseDelayMs: number;
  private readonly outboxLockTtlMs: number;
  private readonly isInfrastructureReady: () => boolean;
  private readonly workerId: string;

  private dispatchTimer: NodeJS.Timeout | null = null;
  private outboxTimer: NodeJS.Timeout | null = null;
  private dispatchRunning = false;
  private outboxRunning = false;
  private stopped = false;

  constructor(options: RideWorkersOptions) {
    this.rideService = options.rideService;
    this.logger = options.logger;
    this.dispatchSweepIntervalMs = options.dispatchSweepIntervalMs;
    this.outboxSweepIntervalMs = options.outboxSweepIntervalMs;
    this.outboxMaxAttempts = options.outboxMaxAttempts;
    this.outboxRetryBaseDelayMs = options.outboxRetryBaseDelayMs;
    this.outboxLockTtlMs = options.outboxLockTtlMs;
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

    // Drain any in-flight tick cleanly before process shutdown closes Mongo connections.
    while (this.dispatchRunning || this.outboxRunning) {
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
}

