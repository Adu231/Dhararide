import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import {
  getProfileAdminModels,
  getRideComplaintModels,
  type SupportComplaintDocument,
} from '../admin/admin.models';
import { type UserRole } from '../auth/auth.types';
import { getRideDbModels } from '../rides/ride.models';
import {
  getProfileAppModels,
  type NotificationSettingsDocument,
  type UserNotificationDocument,
} from './mobileApp.models';
import {
  type AppComplaintDto,
  type AppNotificationCategory,
  type AppNotificationDto,
  type AppNotificationSettingsDto,
  type CreateAppNotificationInput,
  type PublicAppUpdateConfigDto,
} from './mobileApp.types';

export interface MobileAppRepository {
  verifyUserOwnsRide(rideRef: string, userId: string): Promise<string | null>;
  createComplaint(params: {
    userId: string;
    userName: string;
    userRole: UserRole;
    rideId?: string;
    category: string;
    description: string;
    idempotencyKey?: string;
  }): Promise<{ complaint: AppComplaintDto; idempotentReplay: boolean }>;
  listComplaintsForUser(params: {
    userId: string;
    page: number;
    limit: number;
  }): Promise<AppComplaintDto[]>;

  createNotification(input: CreateAppNotificationInput): Promise<AppNotificationDto>;
  listNotificationsForUser(params: {
    userId: string;
    category: 'all' | AppNotificationCategory;
    unreadOnly: boolean;
    page: number;
    limit: number;
  }): Promise<{ notifications: AppNotificationDto[]; unreadCount: number }>;
  getUnreadNotificationCount(userId: string): Promise<number>;
  markNotificationRead(params: {
    notificationId: string;
    userId: string;
  }): Promise<{ notification: AppNotificationDto | null; forbidden: boolean }>;
  markAllNotificationsRead(userId: string): Promise<number>;

  getNotificationSettings(userId: string): Promise<AppNotificationSettingsDto>;
  upsertNotificationSettings(
    userId: string,
    patch: Partial<Omit<AppNotificationSettingsDto, 'updatedAt'>>,
  ): Promise<AppNotificationSettingsDto>;

  getPublicAppUpdateConfig(): Promise<PublicAppUpdateConfigDto | null>;
}

function mapComplaintDoc(doc: SupportComplaintDocument): AppComplaintDto {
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
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapNotificationDoc(doc: UserNotificationDocument): AppNotificationDto {
  const createdIso = doc.createdAt.toISOString();
  return {
    id: doc._id.toString(),
    type: doc.type,
    category: doc.category,
    titleEn: doc.titleEn,
    titleMr: doc.titleMr,
    bodyEn: doc.bodyEn,
    bodyMr: doc.bodyMr,
    timestamp: createdIso,
    createdAt: createdIso,
    isRead: doc.isRead,
    ...(doc.rideId ? { rideId: doc.rideId } : {}),
    targetRole: doc.targetRole,
    targetUserId: doc.userId,
    ...(doc.deepLink ? { deepLink: doc.deepLink } : {}),
  };
}

function mapSettingsDoc(
  doc: NotificationSettingsDocument | null,
): AppNotificationSettingsDto {
  if (!doc) {
    return {
      rideUpdates: true,
      bookingAlerts: true,
      notificationSounds: true,
      vibration: true,
      promotionalAlerts: true,
    };
  }
  return {
    rideUpdates: doc.rideUpdates,
    bookingAlerts: doc.bookingAlerts,
    notificationSounds: doc.notificationSounds,
    vibration: doc.vibration,
    promotionalAlerts: doc.promotionalAlerts,
    updatedAt: doc.updatedAt.toISOString(),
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

export class MongooseMobileAppRepository implements MobileAppRepository {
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
      ...getProfileAppModels(conn),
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
      ...getRideComplaintModels(conn),
      ...getRideDbModels(conn),
    };
  }

  public async verifyUserOwnsRide(
    rideRef: string,
    userId: string,
  ): Promise<string | null> {
    const { Ride } = this.getRideModels();
    const clean = rideRef.trim();
    if (!clean) {
      return null;
    }

    const filter = Types.ObjectId.isValid(clean)
      ? { $or: [{ _id: new Types.ObjectId(clean) }, { rideCode: clean }] }
      : { rideCode: clean };

    const doc = await Ride.findOne(filter).exec();
    if (!doc) {
      return null;
    }
    if (doc.customerUserId !== userId && doc.driverUserId !== userId) {
      throw new AppError(
        'You can only attach complaints to your own rides.',
        403,
        'FORBIDDEN',
      );
    }
    return doc._id.toString();
  }

  public async createComplaint(params: {
    userId: string;
    userName: string;
    userRole: UserRole;
    rideId?: string;
    category: string;
    description: string;
    idempotencyKey?: string;
  }): Promise<{ complaint: AppComplaintDto; idempotentReplay: boolean }> {
    const { SupportComplaint } = this.getRideModels();

    if (params.idempotencyKey) {
      const existing = await SupportComplaint.findOne({
        userId: params.userId,
        idempotencyKey: params.idempotencyKey,
      }).exec();
      if (existing) {
        return { complaint: mapComplaintDoc(existing), idempotentReplay: true };
      }
    }

    try {
      const created = await SupportComplaint.create({
        userId: params.userId,
        userName: params.userName,
        userRole: params.userRole,
        ...(params.rideId ? { rideId: params.rideId } : {}),
        category: params.category.trim(),
        description: params.description.trim(),
        status: 'open',
        ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
      });
      return { complaint: mapComplaintDoc(created), idempotentReplay: false };
    } catch (error) {
      if (params.idempotencyKey && isDuplicateKeyError(error)) {
        const existing = await SupportComplaint.findOne({
          userId: params.userId,
          idempotencyKey: params.idempotencyKey,
        }).exec();
        if (existing) {
          return { complaint: mapComplaintDoc(existing), idempotentReplay: true };
        }
      }
      throw error;
    }
  }

  public async listComplaintsForUser(params: {
    userId: string;
    page: number;
    limit: number;
  }): Promise<AppComplaintDto[]> {
    const { SupportComplaint } = this.getRideModels();
    const skip = (params.page - 1) * params.limit;
    const docs = await SupportComplaint.find({ userId: params.userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .exec();
    return docs.map(mapComplaintDoc);
  }

  public async createNotification(
    input: CreateAppNotificationInput,
  ): Promise<AppNotificationDto> {
    const { UserNotification } = this.getProfileModels();
    const doc = await UserNotification.create({
      userId: input.userId,
      targetRole: input.targetRole,
      type: input.type,
      category: input.category,
      titleEn: input.titleEn,
      titleMr: input.titleMr,
      bodyEn: input.bodyEn,
      bodyMr: input.bodyMr,
      ...(input.rideId ? { rideId: input.rideId } : {}),
      ...(input.deepLink ? { deepLink: input.deepLink } : {}),
      isRead: false,
    });
    return mapNotificationDoc(doc);
  }

  public async listNotificationsForUser(params: {
    userId: string;
    category: 'all' | AppNotificationCategory;
    unreadOnly: boolean;
    page: number;
    limit: number;
  }): Promise<{ notifications: AppNotificationDto[]; unreadCount: number }> {
    const { UserNotification } = this.getProfileModels();
    const query: Record<string, unknown> = { userId: params.userId };
    if (params.category !== 'all') {
      query.category = params.category;
    }
    if (params.unreadOnly) {
      query.isRead = false;
    }

    const skip = (params.page - 1) * params.limit;
    const [docs, unreadCount] = await Promise.all([
      UserNotification.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(params.limit)
        .exec(),
      UserNotification.countDocuments({
        userId: params.userId,
        isRead: false,
      }).exec(),
    ]);

    return {
      notifications: docs.map(mapNotificationDoc),
      unreadCount,
    };
  }

  public async getUnreadNotificationCount(userId: string): Promise<number> {
    const { UserNotification } = this.getProfileModels();
    return UserNotification.countDocuments({
      userId,
      isRead: false,
    }).exec();
  }

  public async markNotificationRead(params: {
    notificationId: string;
    userId: string;
  }): Promise<{ notification: AppNotificationDto | null; forbidden: boolean }> {
    if (!Types.ObjectId.isValid(params.notificationId)) {
      return { notification: null, forbidden: false };
    }
    const { UserNotification } = this.getProfileModels();
    const updated = await UserNotification.findOneAndUpdate(
      { _id: new Types.ObjectId(params.notificationId), userId: params.userId },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: 'after' },
    ).exec();

    if (updated) {
      return { notification: mapNotificationDoc(updated), forbidden: false };
    }

    const existsOther = await UserNotification.exists({
      _id: new Types.ObjectId(params.notificationId),
    }).exec();
    return {
      notification: null,
      forbidden: Boolean(existsOther),
    };
  }

  public async markAllNotificationsRead(userId: string): Promise<number> {
    const { UserNotification } = this.getProfileModels();
    const res = await UserNotification.updateMany(
      { userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } },
    ).exec();
    return res.modifiedCount;
  }

  public async getNotificationSettings(
    userId: string,
  ): Promise<AppNotificationSettingsDto> {
    const { NotificationSettings } = this.getProfileModels();
    const doc = await NotificationSettings.findOne({ userId }).exec();
    return mapSettingsDoc(doc);
  }

  public async upsertNotificationSettings(
    userId: string,
    patch: Partial<Omit<AppNotificationSettingsDto, 'updatedAt'>>,
  ): Promise<AppNotificationSettingsDto> {
    const { NotificationSettings } = this.getProfileModels();
    const doc = await NotificationSettings.findOneAndUpdate(
      { userId },
      {
        $set: patch,
        $setOnInsert: { userId },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();
    return mapSettingsDoc(doc);
  }

  public async getPublicAppUpdateConfig(): Promise<PublicAppUpdateConfigDto | null> {
    const { AdminAppUpdateConfig } = this.getProfileModels();
    const doc = await AdminAppUpdateConfig.findOne({
      configKey: 'global',
    }).exec();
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
    };
  }
}

