import { type Connection, type Model, Schema, Types } from 'mongoose';
import { type Logger } from '../../logs/logger';
import { AppError } from '../../utils/appError';
import { getProfileAuthModels } from '../auth/auth.models';
import { getProfileDriverModels } from '../drivers/driver.models';
import {
  type DispatchDriverSnapshot,
  type RideRepository,
} from './ride.repository';
import { type SuspiciousCancellationAlert } from './ride.types';

export type StatsLedgerTargetType =
  | 'customer_user'
  | 'driver_user'
  | 'driver_profile';

interface ProfileStatsLedgerDocument {
  _id: Types.ObjectId;
  rideId: string;
  targetType: StatsLedgerTargetType;
  targetId: string;
  appliedAt: Date;
}

const profileStatsLedgerSchema = new Schema<ProfileStatsLedgerDocument>(
  {
    rideId: { type: String, required: true },
    targetType: {
      type: String,
      enum: ['customer_user', 'driver_user', 'driver_profile'],
      required: true,
    },
    targetId: { type: String, required: true },
    appliedAt: { type: Date, required: true },
  },
  {
    collection: 'profile_stats_ledger',
  },
);

profileStatsLedgerSchema.index(
  { rideId: 1, targetType: 1, targetId: 1 },
  { unique: true },
);

/**
 * Cross-cluster boundary between Ride DB operations and Profile DB driver/user
 * metadata. Strictly separates database connections while preserving idempotent
 * lifetime stats in Profile DB via a per-target ledger collection.
 */
export interface ProfileRideBridge {
  filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]>;
  incrementLifetimeCounters(params: {
    rideId: string;
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void>;
  updateDriverAverageRating?(
    driverId: string,
    averageRating: number,
  ): Promise<void>;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

export class MongooseProfileRideBridge implements ProfileRideBridge {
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
    const ProfileStatsLedger =
      (conn.models['ProfileStatsLedger'] as
        | Model<ProfileStatsLedgerDocument>
        | undefined) ??
      conn.model<ProfileStatsLedgerDocument>(
        'ProfileStatsLedger',
        profileStatsLedgerSchema,
      );

    return {
      ...getProfileAuthModels(conn),
      ...getProfileDriverModels(conn),
      ProfileStatsLedger,
    };
  }

  public async filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]> {
    const validIds = driverIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (validIds.length === 0) {
      return [];
    }

    const { DriverProfile } = this.getModels();
    const docs = await DriverProfile.find({
      _id: { $in: validIds },
      verificationStatus: 'approved',
      isSuspended: false,
      availability: 'online',
    }).exec();

    return docs.map((d) => ({
      driverId: d._id.toString(),
      userId: d.userId.toString(),
      name: d.name,
      phone: d.phone,
      autoNumber: d.autoNumber,
      rating: d.rating,
      upiId: d.upiId,
    }));
  }

  private async applyOnce(
    rideId: string,
    targetType: StatsLedgerTargetType,
    targetId: string,
    applyFn: () => Promise<void>,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(targetId)) {
      return;
    }
    const { ProfileStatsLedger } = this.getModels();

    try {
      await ProfileStatsLedger.create({
        rideId,
        targetType,
        targetId,
        appliedAt: new Date(),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        // Counter increment for this target and ride was already applied cleanly.
        return;
      }
      throw error;
    }

    try {
      await applyFn();
    } catch (error) {
      // Remove ledger lock so a subsequent outbox retry applies this increment.
      await ProfileStatsLedger.deleteOne({
        rideId,
        targetType,
        targetId,
      }).exec();
      throw error;
    }
  }

  public async incrementLifetimeCounters(params: {
    rideId: string;
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void> {
    const { User, DriverProfile } = this.getModels();

    await this.applyOnce(
      params.rideId,
      'customer_user',
      params.customerUserId,
      async () => {
        await User.updateOne(
          { _id: new Types.ObjectId(params.customerUserId) },
          { $inc: { totalRides: 1 } },
        ).exec();
      },
    );

    await this.applyOnce(
      params.rideId,
      'driver_user',
      params.driverUserId,
      async () => {
        await User.updateOne(
          { _id: new Types.ObjectId(params.driverUserId) },
          { $inc: { totalRides: 1 } },
        ).exec();
      },
    );

    await this.applyOnce(
      params.rideId,
      'driver_profile',
      params.driverId,
      async () => {
        await DriverProfile.updateOne(
          { _id: new Types.ObjectId(params.driverId) },
          {
            $inc: {
              totalRides: 1,
              totalEarnings: Math.max(0, params.finalFare),
            },
          },
        ).exec();
      },
    );
  }

  public async updateDriverAverageRating(
    driverId: string,
    averageRating: number,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(driverId)) {
      return;
    }
    const clamped = Math.min(5, Math.max(1, Math.round(averageRating * 100) / 100));
    const { DriverProfile } = this.getModels();
    await DriverProfile.updateOne(
      { _id: new Types.ObjectId(driverId) },
      { $set: { rating: clamped } },
    ).exec();
  }
}

export interface AdminAlertNotifier {
  notifySuspiciousCancellations(
    alert: SuspiciousCancellationAlert,
  ): Promise<void>;
}

export class RideAdminAlertNotifier implements AdminAlertNotifier {
  private readonly rideRepo: RideRepository;
  private readonly logger: Logger;

  constructor(options: { rideRepo: RideRepository; logger: Logger }) {
    this.rideRepo = options.rideRepo;
    this.logger = options.logger;
  }

  public async notifySuspiciousCancellations(
    alert: SuspiciousCancellationAlert,
  ): Promise<void> {
    await this.rideRepo.saveAdminAlert(alert);
    this.logger.warn('Suspicious cancellation pattern alert triggered for Admin review', {
      alertType: alert.type,
      actorUserId: alert.actorUserId,
      actorRole: alert.actorRole,
      rideId: alert.rideId,
      cancellationsInWindow: alert.cancellationsInWindow,
      windowHours: alert.windowHours,
    });
  }
}
