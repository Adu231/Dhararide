import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import { getProfileAuthModels } from '../auth/auth.models';
import { toPublicUserDto } from '../auth/auth.repository';
import { type PublicUserDto } from '../auth/auth.types';
import { getProfileDriverModels } from '../drivers/driver.models';
import {
  getRideDbModels,
  type AdminAlertDocument,
  type RideDocument,
} from '../rides/ride.models';
import {
  type ReviewModerationStatus,
  type RideCancellationRecord,
  type RideDispatchBatchRecord,
  type RideLifecycleEventRecord,
} from '../rides/ride.types';
import {
  getProfileAdminModels,
  getRideComplaintModels,
  type SupportComplaintDocument,
} from './admin.models';
import {
  type AdminAppUpdateConfigDto,
  type AdminAuditLogEntry,
  type AdminComplaintDto,
  type AdminNotificationDto,
  type AdminPanelRideDto,
  type AdminPushNotificationDto,
  type BackupAuditLogDto,
  type BackupRecordDto,
  type ComplaintStatus,
  type DashboardStatsDto,
  toAdminPanelRideStatus,
} from './admin.types';

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mapRideToAdminDto(doc: RideDocument): AdminPanelRideDto {
  const cancelledByName =
    doc.cancelledByRole === 'customer'
      ? doc.customerName
      : doc.cancelledByRole === 'driver'
        ? doc.driverName
        : undefined;

  return {
    id: doc._id.toString(),
    rideCode: doc.rideCode,
    customerId: doc.customerUserId,
    customerName: doc.customerName,
    customerPhone: doc.customerPhone,
    ...(doc.driverId ? { driverId: doc.driverId } : {}),
    ...(doc.driverName ? { driverName: doc.driverName } : {}),
    ...(doc.driverPhone ? { driverPhone: doc.driverPhone } : {}),
    ...(doc.autoNumber ? { autoNumber: doc.autoNumber } : {}),
    ...(doc.driverRating !== undefined ? { driverRating: doc.driverRating } : {}),
    ...(doc.driverUpiId ? { driverUpiId: doc.driverUpiId } : {}),
    pickup: {
      placeName: doc.pickup.placeName,
      address: doc.pickup.address,
      latitude: doc.pickup.latitude,
      longitude: doc.pickup.longitude,
    },
    destination: {
      placeName: doc.destination.placeName,
      address: doc.destination.address,
      latitude: doc.destination.latitude,
      longitude: doc.destination.longitude,
    },
    suggestedFare: doc.suggestedFare,
    ...(doc.finalFare !== undefined ? { finalFare: doc.finalFare } : {}),
    status: toAdminPanelRideStatus(doc.status),
    paymentMethod: doc.paymentMethod,
    paymentStatus: doc.paymentStatus,
    passengerCount: doc.passengerCount,
    ...(doc.cancelReason ? { cancelReason: doc.cancelReason } : {}),
    ...(doc.cancelledByUserId ? { cancelledByUserId: doc.cancelledByUserId } : {}),
    ...(doc.cancelledByRole ? { cancelledByRole: doc.cancelledByRole } : {}),
    ...(cancelledByName ? { cancelledByName } : {}),
    ...(doc.cancellationReasonCode
      ? { cancellationReasonCode: doc.cancellationReasonCode }
      : {}),
    ...(doc.cancelReason ? { cancellationReason: doc.cancelReason } : {}),
    ...(doc.cancelledAt ? { cancelledAt: doc.cancelledAt.toISOString() } : {}),
    ...(doc.previousStatusBeforeCancel
      ? { previousStatusBeforeCancel: toAdminPanelRideStatus(doc.previousStatusBeforeCancel) }
      : {}),
    ...(doc.ratingGiven !== undefined ? { ratingGiven: doc.ratingGiven } : {}),
    ...(doc.ratingComment ? { ratingComment: doc.ratingComment } : {}),
    ...(doc.ratingCreatedAt ? { ratingCreatedAt: doc.ratingCreatedAt.toISOString() } : {}),
    ...(doc.reviewModerationStatus
      ? { reviewModerationStatus: doc.reviewModerationStatus }
      : {}),
    ...(doc.reviewModerationNote
      ? { reviewModerationNote: doc.reviewModerationNote }
      : {}),
    ...(doc.reviewModeratedAt
      ? { reviewModeratedAt: doc.reviewModeratedAt.toISOString() }
      : {}),
    ...(doc.reviewModeratedBy ? { reviewModeratedBy: doc.reviewModeratedBy } : {}),
    createdAt: doc.createdAt.toISOString(),
    ...(doc.acceptedAt ? { acceptedAt: doc.acceptedAt.toISOString() } : {}),
    ...(doc.completedAt ? { completedAt: doc.completedAt.toISOString() } : {}),
    arrivalCodeVerified: doc.arrivalCodeVerified,
  };
}

function mapComplaintDoc(doc: SupportComplaintDocument): AdminComplaintDto {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    userName: doc.userName,
    userRole: doc.userRole,
    ...(doc.rideId ? { rideId: doc.rideId } : {}),
    category: doc.category,
    description: doc.description,
    status: doc.status,
    ...(doc.adminNotes ? { adminNotes: doc.adminNotes } : {}),
    ...(doc.updatedByAdminId ? { updatedByAdminId: doc.updatedByAdminId } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export interface AdminRepository {
  getDashboardStats(): Promise<DashboardStatsDto>;
  listOperationalAlerts(): Promise<
    Array<{
      id: string;
      type: AdminAlertDocument['type'];
      actorUserId: string;
      actorRole: 'customer' | 'driver';
      rideId: string;
      cancellationsInWindow: number;
      windowHours: number;
      acknowledged: boolean;
      createdAt: string;
    }>
  >;

  listCustomers(params: {
    page: number;
    limit: number;
    search?: string;
    status: 'all' | 'active' | 'suspended';
  }): Promise<PublicUserDto[]>;
  findCustomerById(userId: string): Promise<PublicUserDto | null>;
  listRidesForCustomer(userId: string, limit?: number): Promise<AdminPanelRideDto[]>;
  toggleCustomerSuspension(params: {
    userId: string;
    adminUserId: string;
    reason?: string;
  }): Promise<{ customer: PublicUserDto; suspendedNow: boolean }>;

  listRides(params: {
    page: number;
    limit: number;
    status?: string;
    rated: 'all' | 'rated' | 'unrated';
    ratingScore?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<AdminPanelRideDto[]>;
  getRideDetails(rideId: string): Promise<{
    ride: AdminPanelRideDto;
    batches: RideDispatchBatchRecord[];
    lifecycleEvents: RideLifecycleEventRecord[];
    cancellation: RideCancellationRecord | null;
    complaints: AdminComplaintDto[];
  } | null>;
  moderateRideReview(params: {
    rideId: string;
    status: ReviewModerationStatus;
    note?: string;
    adminUserId: string;
  }): Promise<AdminPanelRideDto>;

  listComplaints(params: {
    page: number;
    limit: number;
    status: 'all' | ComplaintStatus;
    userRole: 'all' | 'customer' | 'driver' | 'admin';
    search?: string;
  }): Promise<AdminComplaintDto[]>;
  findComplaintById(complaintId: string): Promise<AdminComplaintDto | null>;
  updateComplaint(params: {
    complaintId: string;
    status: ComplaintStatus;
    adminNotes?: string;
    adminUserId: string;
  }): Promise<AdminComplaintDto>;

  listNotifications(): Promise<AdminNotificationDto[]>;
  markNotificationRead(notificationId: string, adminUserId: string): Promise<void>;
  markAllNotificationsRead(adminUserId: string): Promise<void>;

  getAppUpdateConfig(): Promise<AdminAppUpdateConfigDto | null>;
  saveAppUpdateConfig(params: {
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    updateType: 'mandatory' | 'optional';
    title: string;
    description: string;
    releaseNotes: string;
    enabled: boolean;
    adminUserId: string;
  }): Promise<AdminAppUpdateConfigDto>;

  listPushNotifications(): Promise<AdminPushNotificationDto[]>;
  savePushNotification(params: {
    title: string;
    message: string;
    notificationType: AdminPushNotificationDto['notificationType'];
    targetAudience: AdminPushNotificationDto['targetAudience'];
    specificUserQuery?: string;
    deepLink?: string;
    scheduleMode: 'send_now' | 'schedule';
    scheduledFor?: string;
    status: 'draft' | 'scheduled';
    adminUserId: string;
  }): Promise<AdminPushNotificationDto>;
  deletePushNotification(id: string): Promise<boolean>;

  listBackups(): Promise<BackupRecordDto[]>;
  listBackupAuditLogs(): Promise<BackupAuditLogDto[]>;

  recordAuditLog(entry: Omit<AdminAuditLogEntry, 'id' | 'createdAt'>): Promise<void>;
}

export class MongooseAdminRepository implements AdminRepository {
  private readonly getProfileConnection: () => Connection | null;
  private readonly getRideConnection: () => Connection | null;

  constructor(options: {
    getProfileConnection: () => Connection | null;
    getRideConnection: () => Connection | null;
  }) {
    this.getProfileConnection = options.getProfileConnection;
    this.getRideConnection = options.getRideConnection;
  }

  private getProfileModels() {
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
      ...getProfileAdminModels(conn),
    };
  }

  private getRideModels() {
    const conn = this.getRideConnection();
    if (!conn || conn.readyState !== 1) {
      throw new AppError(
        'Ride database is unavailable. Please try again later.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return {
      ...getRideDbModels(conn),
      ...getRideComplaintModels(conn),
    };
  }

  public async getDashboardStats(): Promise<DashboardStatsDto> {
    const { User, DriverProfile } = this.getProfileModels();
    const { Ride, AdminAlert } = this.getRideModels();

    const [
      totalCustomers,
      totalDrivers,
      pendingDrivers,
      approvedDrivers,
      rejectedDrivers,
      suspendedDrivers,
      rideStatusAgg,
      fareAgg,
      unreadOperationalAlerts,
    ] = await Promise.all([
      User.countDocuments({ role: 'customer' }).exec(),
      DriverProfile.countDocuments({}).exec(),
      DriverProfile.countDocuments({ verificationStatus: 'pending' }).exec(),
      DriverProfile.countDocuments({
        verificationStatus: 'approved',
        isSuspended: false,
      }).exec(),
      DriverProfile.countDocuments({ verificationStatus: 'rejected' }).exec(),
      DriverProfile.countDocuments({
        $or: [{ isSuspended: true }, { verificationStatus: 'suspended' }],
      }).exec(),
      Ride.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]).exec(),
      Ride.aggregate<{ _id: null; volume: number }>([
        { $match: { status: 'completed' } },
        {
          $group: {
            _id: null,
            volume: {
              $sum: {
                $ifNull: [
                  '$finalFare',
                  { $ifNull: ['$agreedFare', '$suggestedFare'] },
                ],
              },
            },
          },
        },
      ]).exec(),
      AdminAlert.countDocuments({ acknowledged: false }).exec(),
    ]);

    const statusCounts = new Map(rideStatusAgg.map((s) => [s._id, s.count]));
    const activeStatuses = [
      'searching',
      'driver_assigned',
      'driver_arriving',
      'driver_arrived',
      'in_progress',
    ];
    let totalRides = 0;
    for (const c of statusCounts.values()) {
      totalRides += c;
    }
    const activeRides = activeStatuses.reduce(
      (sum, st) => sum + (statusCounts.get(st) ?? 0),
      0,
    );
    const completedRides = statusCounts.get('completed') ?? 0;
    const cancelledRides = statusCounts.get('cancelled') ?? 0;

    return {
      totalCustomers,
      totalDrivers,
      pendingDrivers,
      approvedDrivers,
      rejectedDrivers,
      suspendedDrivers,
      totalRides,
      activeRides,
      completedRides,
      cancelledRides,
      totalDriverFareVolume: fareAgg[0]?.volume ?? 0,
      unreadOperationalAlerts,
    };
  }

  public async listOperationalAlerts() {
    const { AdminAlert } = this.getRideModels();
    const docs = await AdminAlert.find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();
    return docs.map((d) => ({
      id: d._id.toString(),
      type: d.type,
      actorUserId: d.actorUserId,
      actorRole: d.actorRole,
      rideId: d.rideId.toString(),
      cancellationsInWindow: d.cancellationsInWindow,
      windowHours: d.windowHours,
      acknowledged: d.acknowledged,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  public async listCustomers(params: {
    page: number;
    limit: number;
    search?: string;
    status: 'all' | 'active' | 'suspended';
  }): Promise<PublicUserDto[]> {
    const { User } = this.getProfileModels();
    const filter: Record<string, unknown> = { role: 'customer' };

    if (params.status === 'active') {
      filter.isSuspended = false;
    } else if (params.status === 'suspended') {
      filter.isSuspended = true;
    }

    if (params.search && params.search.trim().length > 0) {
      const regex = new RegExp(escapeRegex(params.search.trim()), 'i');
      filter.$or = [{ name: regex }, { phone: regex }];
    }

    const skip = (params.page - 1) * params.limit;
    const docs = await User.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .exec();

    return docs.map((doc) =>
      toPublicUserDto({
        id: doc._id.toString(),
        name: doc.name,
        phone: doc.phone,
        email: doc.email,
        role: doc.role,
        language: doc.language,
        profileImage: doc.profileImage,
        isSuspended: doc.isSuspended,
        totalRides: doc.totalRides,
        knownDeviceHashes: [],
        createdAt: doc.createdAt.toISOString(),
      }),
    );
  }

  public async findCustomerById(userId: string): Promise<PublicUserDto | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const { User } = this.getProfileModels();
    const doc = await User.findOne({
      _id: new Types.ObjectId(userId),
      role: 'customer',
    }).exec();
    if (!doc) {
      return null;
    }
    return toPublicUserDto({
      id: doc._id.toString(),
      name: doc.name,
      phone: doc.phone,
      email: doc.email,
      role: doc.role,
      language: doc.language,
      profileImage: doc.profileImage,
      isSuspended: doc.isSuspended,
      totalRides: doc.totalRides,
      knownDeviceHashes: [],
      createdAt: doc.createdAt.toISOString(),
    });
  }

  public async listRidesForCustomer(
    userId: string,
    limit = 100,
  ): Promise<AdminPanelRideDto[]> {
    const { Ride } = this.getRideModels();
    const docs = await Ride.find({ customerUserId: userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs.map(mapRideToAdminDto);
  }

  public async toggleCustomerSuspension(params: {
    userId: string;
    adminUserId: string;
    reason?: string;
  }): Promise<{ customer: PublicUserDto; suspendedNow: boolean }> {
    if (!Types.ObjectId.isValid(params.userId)) {
      throw new AppError('Invalid Customer ID.', 400, 'INVALID_CUSTOMER_ID');
    }
    const { User, AuthSession } = this.getProfileModels();
    const user = await User.findOne({
      _id: new Types.ObjectId(params.userId),
      role: 'customer',
    }).exec();

    if (!user) {
      throw new AppError('Customer account not found.', 404, 'CUSTOMER_NOT_FOUND');
    }

    const nextSuspended = !user.isSuspended;
    const updated = await User.findOneAndUpdate(
      { _id: user._id, role: 'customer', isSuspended: user.isSuspended },
      nextSuspended
        ? {
            $set: {
              isSuspended: true,
              suspensionReason:
                params.reason?.trim() || 'Suspended by Administrator',
            },
          }
        : {
            $set: { isSuspended: false },
            $unset: { suspensionReason: 1 },
          },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError(
        'Customer suspension status changed concurrently; please retry.',
        409,
        'CONFLICT',
      );
    }

    if (nextSuspended) {
      await AuthSession.updateMany(
        { userId: updated._id, status: 'active' },
        {
          $set: {
            status: 'revoked',
            revokedReason: 'customer_suspended',
          },
        },
      ).exec();
    }

    return {
      suspendedNow: nextSuspended,
      customer: toPublicUserDto({
        id: updated._id.toString(),
        name: updated.name,
        phone: updated.phone,
        email: updated.email,
        role: updated.role,
        language: updated.language,
        profileImage: updated.profileImage,
        isSuspended: updated.isSuspended,
        totalRides: updated.totalRides,
        knownDeviceHashes: [],
        createdAt: updated.createdAt.toISOString(),
      }),
    };
  }

  public async listRides(params: {
    page: number;
    limit: number;
    status?: string;
    rated: 'all' | 'rated' | 'unrated';
    ratingScore?: number;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<AdminPanelRideDto[]> {
    const { Ride } = this.getRideModels();
    const filter: Record<string, unknown> = {};

    if (params.status && params.status !== 'all') {
      if (params.status === 'ongoing') {
        filter.status = {
          $in: [
            'searching',
            'driver_assigned',
            'driver_arriving',
            'driver_arrived',
            'in_progress',
          ],
        };
      } else if (params.status === 'completed' || params.status === 'rideCompleted') {
        filter.status = 'completed';
      } else if (params.status === 'cancelled') {
        filter.status = 'cancelled';
      } else if (params.status === 'driverAccepted') {
        filter.status = 'driver_assigned';
      } else if (params.status === 'driverArriving') {
        filter.status = 'driver_arriving';
      } else if (params.status === 'driverArrived') {
        filter.status = 'driver_arrived';
      } else if (params.status === 'rideStarted') {
        filter.status = 'in_progress';
      } else if (params.status === 'noDriverAvailable') {
        filter.status = 'no_driver_available';
      } else if (params.status === 'searching') {
        filter.status = 'searching';
      }
    }

    if (params.rated === 'rated') {
      filter.ratingGiven = { $gte: 1, $lte: 5 };
    } else if (params.rated === 'unrated') {
      filter.ratingGiven = { $exists: false };
    }

    if (params.ratingScore !== undefined) {
      filter.ratingGiven = params.ratingScore;
    }

    if (params.search && params.search.trim().length > 0) {
      const regex = new RegExp(escapeRegex(params.search.trim()), 'i');
      filter.$or = [
        { rideCode: regex },
        { customerName: regex },
        { driverName: regex },
        { autoNumber: regex },
      ];
    }

    if (params.fromDate || params.toDate) {
      const createdAtRange: Record<string, Date> = {};
      if (params.fromDate) {
        createdAtRange.$gte = new Date(`${params.fromDate}T00:00:00.000Z`);
      }
      if (params.toDate) {
        createdAtRange.$lte = new Date(`${params.toDate}T23:59:59.999Z`);
      }
      filter.createdAt = createdAtRange;
    }

    const skip = (params.page - 1) * params.limit;
    const docs = await Ride.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .exec();

    return docs.map(mapRideToAdminDto);
  }

  public async getRideDetails(rideId: string) {
    if (!Types.ObjectId.isValid(rideId)) {
      return null;
    }
    const {
      Ride,
      RideDispatchBatch,
      RideLifecycleEvent,
      RideCancellation,
      SupportComplaint,
    } = this.getRideModels();
    const rideObjId = new Types.ObjectId(rideId);

    const [rideDoc, batchDocs, eventDocs, cancelDoc, complaintDocs] =
      await Promise.all([
        Ride.findById(rideObjId).exec(),
        RideDispatchBatch.find({ rideId: rideObjId })
          .sort({ batchNumber: 1 })
          .exec(),
        RideLifecycleEvent.find({ rideId: rideObjId })
          .sort({ createdAt: 1 })
          .exec(),
        RideCancellation.findOne({ rideId: rideObjId })
          .sort({ createdAt: -1 })
          .exec(),
        SupportComplaint.find({ rideId: rideObjId.toString() })
          .sort({ createdAt: -1 })
          .exec(),
      ]);

    if (!rideDoc) {
      return null;
    }

    return {
      ride: mapRideToAdminDto(rideDoc),
      batches: batchDocs.map((b) => ({
        id: b._id.toString(),
        rideId: b.rideId.toString(),
        batchNumber: b.batchNumber,
        driverIds: [...b.driverIds],
        driverUserIds: [...b.driverUserIds],
        declinedDriverIds: [...b.declinedDriverIds],
        status: b.status,
        acceptedDriverId: b.acceptedDriverId,
        dispatchedAt: b.dispatchedAt.toISOString(),
        expiresAt: b.expiresAt.toISOString(),
      })),
      lifecycleEvents: eventDocs.map((e) => ({
        id: e._id.toString(),
        rideId: e.rideId.toString(),
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        actorUserId: e.actorUserId,
        actorRole: e.actorRole,
        note: e.note,
        requestId: e.requestId,
        createdAt: e.createdAt.toISOString(),
      })),
      cancellation: cancelDoc
        ? {
            id: cancelDoc._id.toString(),
            rideId: cancelDoc.rideId.toString(),
            actorUserId: cancelDoc.actorUserId,
            actorRole: cancelDoc.actorRole,
            previousStatus: cancelDoc.previousStatus,
            reasonCode: cancelDoc.reasonCode,
            reason: cancelDoc.reason,
            createdAt: cancelDoc.createdAt.toISOString(),
          }
        : null,
      complaints: complaintDocs.map(mapComplaintDoc),
    };
  }

  public async moderateRideReview(params: {
    rideId: string;
    status: ReviewModerationStatus;
    note?: string;
    adminUserId: string;
  }): Promise<AdminPanelRideDto> {
    if (!Types.ObjectId.isValid(params.rideId)) {
      throw new AppError('Invalid ride ID.', 400, 'INVALID_RIDE_ID');
    }
    const { Ride } = this.getRideModels();
    const existing = await Ride.findById(params.rideId).exec();
    if (!existing) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    if (existing.ratingGiven === undefined) {
      throw new AppError(
        'Cannot moderate review for a ride that has no customer rating.',
        409,
        'RIDE_UNRATED',
      );
    }

    const updated = await Ride.findByIdAndUpdate(
      existing._id,
      {
        $set: {
          reviewModerationStatus: params.status,
          ...(params.note?.trim()
            ? { reviewModerationNote: params.note.trim() }
            : {}),
          reviewModeratedAt: new Date(),
          reviewModeratedBy: params.adminUserId,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    return mapRideToAdminDto(updated);
  }

  public async listComplaints(params: {
    page: number;
    limit: number;
    status: 'all' | ComplaintStatus;
    userRole: 'all' | 'customer' | 'driver' | 'admin';
    search?: string;
  }): Promise<AdminComplaintDto[]> {
    const { SupportComplaint } = this.getRideModels();
    const filter: Record<string, unknown> = {};
    if (params.status !== 'all') {
      filter.status = params.status;
    }
    if (params.userRole !== 'all') {
      filter.userRole = params.userRole;
    }
    if (params.search && params.search.trim().length > 0) {
      const regex = new RegExp(escapeRegex(params.search.trim()), 'i');
      filter.$or = [
        { userName: regex },
        { category: regex },
        { description: regex },
        { rideId: regex },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const docs = await SupportComplaint.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .exec();
    return docs.map(mapComplaintDoc);
  }

  public async findComplaintById(
    complaintId: string,
  ): Promise<AdminComplaintDto | null> {
    if (!Types.ObjectId.isValid(complaintId)) {
      return null;
    }
    const { SupportComplaint } = this.getRideModels();
    const doc = await SupportComplaint.findById(complaintId).exec();
    return doc ? mapComplaintDoc(doc) : null;
  }

  public async updateComplaint(params: {
    complaintId: string;
    status: ComplaintStatus;
    adminNotes?: string;
    adminUserId: string;
  }): Promise<AdminComplaintDto> {
    if (!Types.ObjectId.isValid(params.complaintId)) {
      throw new AppError('Invalid complaint ID.', 400, 'INVALID_COMPLAINT_ID');
    }
    const { SupportComplaint } = this.getRideModels();
    const updated = await SupportComplaint.findByIdAndUpdate(
      params.complaintId,
      {
        $set: {
          status: params.status,
          ...(params.adminNotes !== undefined
            ? { adminNotes: params.adminNotes.trim() }
            : {}),
          updatedByAdminId: params.adminUserId,
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError('Support complaint not found.', 404, 'COMPLAINT_NOT_FOUND');
    }
    return mapComplaintDoc(updated);
  }

  public async listNotifications(): Promise<AdminNotificationDto[]> {
    const { DriverProfile, AdminNotificationAck } = this.getProfileModels();
    const { AdminAlert, SupportComplaint } = this.getRideModels();

    const [alerts, pendingDrivers, openComplaints, acks] = await Promise.all([
      AdminAlert.find({}).sort({ createdAt: -1 }).limit(50).exec(),
      DriverProfile.find({ verificationStatus: 'pending' })
        .sort({ createdAt: -1 })
        .limit(25)
        .exec(),
      SupportComplaint.find({ status: { $in: ['open', 'inReview'] } })
        .sort({ createdAt: -1 })
        .limit(25)
        .exec(),
      AdminNotificationAck.find({}).exec(),
    ]);

    const ackSet = new Set(acks.map((a) => a.notificationId));
    const notifications: AdminNotificationDto[] = [];

    for (const a of alerts) {
      notifications.push({
        id: `alert:${a._id.toString()}`,
        type: 'ride_alert',
        title: 'Suspicious Cancellation Pattern Detected',
        message: `${a.actorRole === 'driver' ? 'Driver' : 'Customer'} recorded ${a.cancellationsInWindow} cancellations in ${a.windowHours}h (Ride ${a.rideId.toString()})`,
        timestamp: a.createdAt.toISOString(),
        isRead: a.acknowledged || ackSet.has(`alert:${a._id.toString()}`),
        targetRoute: '/rides',
      });
    }

    for (const d of pendingDrivers) {
      const nid = `kyc:${d._id.toString()}`;
      notifications.push({
        id: nid,
        type: 'driver_verification',
        title: 'Driver KYC Pending Verification',
        message: `${d.name} (${d.autoNumber}) submitted Driver onboarding awaiting Admin review.`,
        timestamp: d.createdAt.toISOString(),
        isRead: ackSet.has(nid),
        targetRoute: '/drivers',
      });
    }

    for (const c of openComplaints) {
      const nid = `complaint:${c._id.toString()}`;
      notifications.push({
        id: nid,
        type: 'complaint',
        title: `Support Ticket (${c.category})`,
        message: `${c.userName}: ${c.description.slice(0, 120)}`,
        timestamp: c.createdAt.toISOString(),
        isRead: ackSet.has(nid),
        targetRoute: '/support',
      });
    }

    notifications.sort(
      (x, y) => new Date(y.timestamp).getTime() - new Date(x.timestamp).getTime(),
    );
    return notifications.slice(0, 100);
  }

  public async markNotificationRead(
    notificationId: string,
    adminUserId: string,
  ): Promise<void> {
    const { AdminNotificationAck } = this.getProfileModels();
    const { AdminAlert } = this.getRideModels();

    const now = new Date();
    if (notificationId.startsWith('alert:')) {
      const rawId = notificationId.slice('alert:'.length);
      if (Types.ObjectId.isValid(rawId)) {
        await AdminAlert.updateOne(
          { _id: new Types.ObjectId(rawId) },
          {
            $set: {
              acknowledged: true,
              acknowledgedAt: now,
              acknowledgedByAdminId: adminUserId,
            },
          },
        ).exec();
      }
    }

    await AdminNotificationAck.updateOne(
      { notificationId },
      {
        $set: {
          acknowledgedByAdminId: adminUserId,
          acknowledgedAt: now,
        },
      },
      { upsert: true },
    ).exec();
  }

  public async markAllNotificationsRead(adminUserId: string): Promise<void> {
    const { AdminNotificationAck } = this.getProfileModels();
    const { AdminAlert } = this.getRideModels();
    const now = new Date();

    await AdminAlert.updateMany(
      { acknowledged: false },
      {
        $set: {
          acknowledged: true,
          acknowledgedAt: now,
          acknowledgedByAdminId: adminUserId,
        },
      },
    ).exec();

    const current = await this.listNotifications();
    await Promise.all(
      current
        .filter((n) => !n.isRead)
        .map((n) =>
          AdminNotificationAck.updateOne(
            { notificationId: n.id },
            {
              $set: {
                acknowledgedByAdminId: adminUserId,
                acknowledgedAt: now,
              },
            },
            { upsert: true },
          ).exec(),
        ),
    );
  }

  public async getAppUpdateConfig(): Promise<AdminAppUpdateConfigDto | null> {
    const { AdminAppUpdateConfig } = this.getProfileModels();
    const doc = await AdminAppUpdateConfig.findOne({ configKey: 'global' }).exec();
    if (!doc) {
      return null;
    }
    return {
      latestVersionName: doc.latestVersionName,
      latestVersionCode: doc.latestVersionCode,
      minSupportedVersionCode: doc.minSupportedVersionCode,
      updateType: doc.updateType,
      title: doc.title,
      description: doc.description,
      releaseNotes: doc.releaseNotes,
      enabled: doc.enabled,
      updatedAt: doc.updatedAt.toISOString(),
      source: 'backend',
    };
  }

  public async saveAppUpdateConfig(params: {
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    updateType: 'mandatory' | 'optional';
    title: string;
    description: string;
    releaseNotes: string;
    enabled: boolean;
    adminUserId: string;
  }): Promise<AdminAppUpdateConfigDto> {
    const { AdminAppUpdateConfig } = this.getProfileModels();
    const doc = await AdminAppUpdateConfig.findOneAndUpdate(
      { configKey: 'global' },
      {
        $set: {
          configKey: 'global',
          latestVersionName: params.latestVersionName,
          latestVersionCode: params.latestVersionCode,
          minSupportedVersionCode: params.minSupportedVersionCode,
          updateType: params.updateType,
          title: params.title,
          description: params.description,
          releaseNotes: params.releaseNotes,
          enabled: params.enabled,
          updatedByAdminId: params.adminUserId,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();

    return {
      latestVersionName: doc.latestVersionName,
      latestVersionCode: doc.latestVersionCode,
      minSupportedVersionCode: doc.minSupportedVersionCode,
      updateType: doc.updateType,
      title: doc.title,
      description: doc.description,
      releaseNotes: doc.releaseNotes,
      enabled: doc.enabled,
      updatedAt: doc.updatedAt.toISOString(),
      source: 'backend',
    };
  }

  public async listPushNotifications(): Promise<AdminPushNotificationDto[]> {
    const { AdminPushNotification } = this.getProfileModels();
    const docs = await AdminPushNotification.find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();
    return docs.map((d) => ({
      id: d._id.toString(),
      title: d.title,
      message: d.message,
      notificationType: d.notificationType,
      targetAudience: d.targetAudience,
      ...(d.specificUserQuery ? { specificUserQuery: d.specificUserQuery } : {}),
      ...(d.deepLink ? { deepLink: d.deepLink } : {}),
      scheduleMode: d.scheduleMode,
      ...(d.scheduledFor ? { scheduledFor: d.scheduledFor.toISOString() } : {}),
      createdAt: d.createdAt.toISOString(),
      status: d.status,
      ...(d.deliverySummary ? { deliverySummary: d.deliverySummary } : {}),
      ...(d.sentAt ? { sentAt: d.sentAt.toISOString() } : {}),
      ...(d.lastError ? { lastError: d.lastError } : {}),
    }));
  }

  public async savePushNotification(params: {
    title: string;
    message: string;
    notificationType: AdminPushNotificationDto['notificationType'];
    targetAudience: AdminPushNotificationDto['targetAudience'];
    specificUserQuery?: string;
    deepLink?: string;
    scheduleMode: 'send_now' | 'schedule';
    scheduledFor?: string;
    status: 'draft' | 'scheduled';
    adminUserId: string;
  }): Promise<AdminPushNotificationDto> {
    const { AdminPushNotification } = this.getProfileModels();
    const doc = await AdminPushNotification.create({
      title: params.title,
      message: params.message,
      notificationType: params.notificationType,
      targetAudience: params.targetAudience,
      ...(params.specificUserQuery
        ? { specificUserQuery: params.specificUserQuery }
        : {}),
      ...(params.deepLink ? { deepLink: params.deepLink } : {}),
      scheduleMode: params.scheduleMode,
      ...(params.scheduledFor ? { scheduledFor: new Date(params.scheduledFor) } : {}),
      status: params.status,
      createdByAdminId: params.adminUserId,
    });

    return {
      id: doc._id.toString(),
      title: doc.title,
      message: doc.message,
      notificationType: doc.notificationType,
      targetAudience: doc.targetAudience,
      ...(doc.specificUserQuery ? { specificUserQuery: doc.specificUserQuery } : {}),
      ...(doc.deepLink ? { deepLink: doc.deepLink } : {}),
      scheduleMode: doc.scheduleMode,
      ...(doc.scheduledFor ? { scheduledFor: doc.scheduledFor.toISOString() } : {}),
      createdAt: doc.createdAt.toISOString(),
      status: doc.status,
      ...(doc.deliverySummary ? { deliverySummary: doc.deliverySummary } : {}),
      ...(doc.sentAt ? { sentAt: doc.sentAt.toISOString() } : {}),
      ...(doc.lastError ? { lastError: doc.lastError } : {}),
    };
  }

  public async deletePushNotification(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) {
      return false;
    }
    const { AdminPushNotification } = this.getProfileModels();
    const deleted = await AdminPushNotification.deleteOne({
      _id: new Types.ObjectId(id),
    }).exec();
    return deleted.deletedCount === 1;
  }

  public async listBackups(): Promise<BackupRecordDto[]> {
    const { AdminBackupRecord } = this.getProfileModels();
    const docs = await AdminBackupRecord.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .exec();
    return docs.map((d) => ({
      id: d._id.toString(),
      createdAt: d.createdAt.toISOString(),
      type: d.type,
      sizeBytes: d.sizeBytes,
      status: d.status,
      storageProvider: d.storageProvider,
      encrypted: d.encrypted,
      ...(d.collectionsCount !== undefined
        ? { collectionsCount: d.collectionsCount }
        : {}),
      ...(d.errorMessage ? { errorMessage: d.errorMessage } : {}),
    }));
  }

  public async listBackupAuditLogs(): Promise<BackupAuditLogDto[]> {
    const { AdminBackupAuditLog } = this.getProfileModels();
    const docs = await AdminBackupAuditLog.find({})
      .sort({ createdAt: -1 })
      .limit(100)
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

  public async recordAuditLog(
    entry: Omit<AdminAuditLogEntry, 'id' | 'createdAt'>,
  ): Promise<void> {
    const { AdminAuditLog } = this.getProfileModels();
    await AdminAuditLog.create({
      adminUserId: entry.adminUserId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      requestId: entry.requestId,
    });
  }
}

