import { type Connection, Types } from 'mongoose';
import { type Logger } from '../../logs/logger';
import { AppError } from '../../utils/appError';
import { getProfileAuthModels } from '../auth/auth.models';
import { getProfileDriverModels } from '../drivers/driver.models';
import {
  type DispatchDriverSnapshot,
  type RideRepository,
} from './ride.repository';
import { type SuspiciousCancellationAlert } from './ride.types';

/**
 * Cross-cluster boundary between Ride DB operations and Profile DB driver/user
 * metadata. Strictly separates database connections while preserving lifetime
 * stats in Profile DB.
 */
export interface ProfileRideBridge {
  filterEligibleOnlineApprovedDrivers(
    driverIds: string[],
  ): Promise<DispatchDriverSnapshot[]>;
  incrementLifetimeCounters(params: {
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void>;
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
    return {
      ...getProfileAuthModels(conn),
      ...getProfileDriverModels(conn),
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

  public async incrementLifetimeCounters(params: {
    customerUserId: string;
    driverId: string;
    driverUserId: string;
    finalFare: number;
  }): Promise<void> {
    const { User, DriverProfile } = this.getModels();
    const ops: Promise<unknown>[] = [];

    if (Types.ObjectId.isValid(params.customerUserId)) {
      ops.push(
        User.updateOne(
          { _id: new Types.ObjectId(params.customerUserId) },
          { $inc: { totalRides: 1 } },
        ).exec(),
      );
    }
    if (Types.ObjectId.isValid(params.driverUserId)) {
      ops.push(
        User.updateOne(
          { _id: new Types.ObjectId(params.driverUserId) },
          { $inc: { totalRides: 1 } },
        ).exec(),
      );
    }
    if (Types.ObjectId.isValid(params.driverId)) {
      ops.push(
        DriverProfile.updateOne(
          { _id: new Types.ObjectId(params.driverId) },
          {
            $inc: {
              totalRides: 1,
              totalEarnings: Math.max(0, params.finalFare),
            },
          },
        ).exec(),
      );
    }

    await Promise.all(ops);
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

