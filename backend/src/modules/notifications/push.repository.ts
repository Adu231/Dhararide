import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import {
  getProfileAdminModels,
  type AdminPushNotificationDocument,
} from '../admin/admin.models';
import { type PushTargetAudience } from '../admin/admin.types';
import { getProfileAppModels } from '../app/mobileApp.models';
import { getProfileAuthModels } from '../auth/auth.models';
import { type UserRole } from '../auth/auth.types';
import { sha256Hex } from '../auth/cryptoService';
import {
  type DeviceTokenDocument,
  getProfilePushModels,
  type PushDeliveryJobDocument,
} from './push.models';
import {
  type DevicePlatform,
  type DeviceTokenPublicDto,
  type DeviceTokenRecord,
  type PushDeliveryJobRecord,
  type PushDeliveryJobStatus,
  type PushDeliverySourceType,
  type PushPreferenceKey,
  type RecipientPushContext,
} from './push.types';

export interface CreatePushJobInput {
  sourceType: PushDeliverySourceType;
  sourceId: string;
  dedupKey: string;
  targetUserId: string;
  targetRole: UserRole;
  notificationType: string;
  category: 'rides' | 'alerts';
  preferenceKey: PushPreferenceKey;
  titleEn: string;
  titleMr: string;
  bodyEn: string;
  bodyMr: string;
  rideId?: string;
  deepLink?: string;
  extraData?: Record<string, string>;
  maxAttempts: number;
}

export interface DueScheduledCampaignRecord {
  id: string;
  title: string;
  message: string;
  notificationType: AdminPushNotificationDocument['notificationType'];
  targetAudience: PushTargetAudience;
  specificUserQuery?: string;
  deepLink?: string;
  createdByAdminId: string;
}

export interface PushNotificationRepository {
  upsertDeviceToken(params: {
    userId: string;
    role: UserRole;
    token: string;
    platform: DevicePlatform;
    deviceId?: string;
    appVersion?: string;
    previousToken?: string;
  }): Promise<DeviceTokenPublicDto>;

  deactivateUserDeviceTokens(params: {
    userId: string;
    token?: string;
    deviceId?: string;
    reason: string;
  }): Promise<number>;

  markTokenPermanentlyInvalid(tokenHash: string, reason: string): Promise<void>;
  listUserDevices(userId: string): Promise<DeviceTokenPublicDto[]>;
  findActiveTokensForUser(userId: string): Promise<DeviceTokenRecord[]>;

  getRecipientPushContext(userId: string): Promise<RecipientPushContext | null>;
  resolveAudienceUserIds(params: {
    targetAudience: PushTargetAudience;
    specificUserQuery?: string;
    limit?: number;
  }): Promise<Array<{ userId: string; role: UserRole }>>;

  createOrGetPushJob(
    input: CreatePushJobInput,
  ): Promise<{ job: PushDeliveryJobRecord; created: boolean }>;
  claimPendingPushJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<PushDeliveryJobRecord[]>;
  updatePushJobOutcome(params: {
    jobId: string;
    status: PushDeliveryJobStatus;
    attempts: number;
    deliveredTokenHashes: string[];
    totalDevicesTargeted: number;
    successCount: number;
    failureCount: number;
    invalidTokensRemoved: number;
    nextRetryAt?: Date;
    lastError?: string;
    sentAt?: Date;
  }): Promise<PushDeliveryJobRecord | null>;

  claimDueScheduledAdminCampaigns(params: {
    now: Date;
    limit: number;
  }): Promise<DueScheduledCampaignRecord[]>;
  updateAdminCampaignDeliverySummary(params: {
    campaignId: string;
    status: 'sent' | 'partially_sent' | 'failed';
    deliverySummary: {
      totalRecipients: number;
      totalDevicesTargeted: number;
      successCount: number;
      failureCount: number;
      invalidTokensRemoved: number;
    };
    sentAt?: Date;
    lastError?: string;
  }): Promise<void>;
  recomputeAdminCampaignStatusFromJobs?(campaignId: string): Promise<void>;
}

function mapDevicePublicDto(doc: DeviceTokenDocument): DeviceTokenPublicDto {
  return {
    id: doc._id.toString(),
    platform: doc.platform,
    ...(doc.deviceId ? { deviceId: doc.deviceId } : {}),
    ...(doc.appVersion ? { appVersion: doc.appVersion } : {}),
    isActive: doc.isActive,
    lastSeenAt: doc.lastSeenAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapDeviceRecord(doc: DeviceTokenDocument): DeviceTokenRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    role: doc.role,
    tokenHash: doc.tokenHash,
    token: doc.token,
    platform: doc.platform,
    deviceId: doc.deviceId,
    appVersion: doc.appVersion,
    isActive: doc.isActive,
    lastSeenAt: doc.lastSeenAt.toISOString(),
    invalidatedAt: doc.invalidatedAt?.toISOString(),
    invalidationReason: doc.invalidationReason,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapPushJobDoc(doc: PushDeliveryJobDocument): PushDeliveryJobRecord {
  return {
    id: doc._id.toString(),
    sourceType: doc.sourceType,
    sourceId: doc.sourceId,
    dedupKey: doc.dedupKey,
    targetUserId: doc.targetUserId,
    targetRole: doc.targetRole,
    notificationType: doc.notificationType,
    category: doc.category,
    preferenceKey: doc.preferenceKey,
    titleEn: doc.titleEn,
    titleMr: doc.titleMr,
    bodyEn: doc.bodyEn,
    bodyMr: doc.bodyMr,
    rideId: doc.rideId,
    deepLink: doc.deepLink,
    extraData: doc.extraData as Record<string, string> | undefined,
    deliveredTokenHashes: [...doc.deliveredTokenHashes],
    status: doc.status,
    attempts: doc.attempts,
    maxAttempts: doc.maxAttempts,
    nextRetryAt: doc.nextRetryAt?.toISOString(),
    lockedUntil: doc.lockedUntil?.toISOString(),
    lockedBy: doc.lockedBy,
    totalDevicesTargeted: doc.totalDevicesTargeted,
    successCount: doc.successCount,
    failureCount: doc.failureCount,
    invalidTokensRemoved: doc.invalidTokensRemoved,
    lastError: doc.lastError,
    sentAt: doc.sentAt?.toISOString(),
    createdAt: doc.createdAt.toISOString(),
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

export class MongoosePushNotificationRepository implements PushNotificationRepository {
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
      ...getProfilePushModels(conn),
      ...getProfileAppModels(conn),
      ...getProfileAuthModels(conn),
      ...getProfileAdminModels(conn),
    };
  }

  public async upsertDeviceToken(params: {
    userId: string;
    role: UserRole;
    token: string;
    platform: DevicePlatform;
    deviceId?: string;
    appVersion?: string;
    previousToken?: string;
  }): Promise<DeviceTokenPublicDto> {
    const { DeviceToken } = this.getModels();
    const cleanToken = params.token.trim();
    const tokenHash = sha256Hex(cleanToken);
    const now = new Date();

    if (params.previousToken && params.previousToken.trim().length > 0) {
      const prevHash = sha256Hex(params.previousToken.trim());
      if (prevHash !== tokenHash) {
        await DeviceToken.updateOne(
          { userId: params.userId, tokenHash: prevHash, isActive: true },
          {
            $set: {
              isActive: false,
              invalidatedAt: now,
              invalidationReason: 'token_refreshed',
            },
          },
        ).exec();
      }
    }

    if (params.deviceId && params.deviceId.trim().length > 0) {
      await DeviceToken.updateMany(
        {
          userId: params.userId,
          deviceId: params.deviceId.trim(),
          tokenHash: { $ne: tokenHash },
          isActive: true,
        },
        {
          $set: {
            isActive: false,
            invalidatedAt: now,
            invalidationReason: 'device_token_replaced',
          },
        },
      ).exec();
    }

    const doc = await DeviceToken.findOneAndUpdate(
      { tokenHash },
      {
        $set: {
          userId: params.userId,
          role: params.role,
          tokenHash,
          token: cleanToken,
          platform: params.platform,
          ...(params.deviceId ? { deviceId: params.deviceId.trim() } : {}),
          ...(params.appVersion ? { appVersion: params.appVersion.trim() } : {}),
          isActive: true,
          lastSeenAt: now,
        },
        $unset: { invalidatedAt: 1, invalidationReason: 1 },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();

    return mapDevicePublicDto(doc);
  }

  public async deactivateUserDeviceTokens(params: {
    userId: string;
    token?: string;
    deviceId?: string;
    reason: string;
  }): Promise<number> {
    const { DeviceToken } = this.getModels();
    const filter: Record<string, unknown> = {
      userId: params.userId,
      isActive: true,
    };

    if (params.token && params.token.trim().length > 0) {
      filter.tokenHash = sha256Hex(params.token.trim());
    } else if (params.deviceId && params.deviceId.trim().length > 0) {
      filter.deviceId = params.deviceId.trim();
    }

    const res = await DeviceToken.updateMany(filter, {
      $set: {
        isActive: false,
        invalidatedAt: new Date(),
        invalidationReason: params.reason,
      },
    }).exec();

    return res.modifiedCount;
  }

  public async markTokenPermanentlyInvalid(
    tokenHash: string,
    reason: string,
  ): Promise<void> {
    const { DeviceToken } = this.getModels();
    await DeviceToken.updateOne(
      { tokenHash },
      {
        $set: {
          isActive: false,
          invalidatedAt: new Date(),
          invalidationReason: reason.slice(0, 200),
        },
      },
    ).exec();
  }

  public async listUserDevices(userId: string): Promise<DeviceTokenPublicDto[]> {
    const { DeviceToken } = this.getModels();
    const docs = await DeviceToken.find({ userId, isActive: true })
      .sort({ updatedAt: -1 })
      .limit(20)
      .exec();
    return docs.map(mapDevicePublicDto);
  }

  public async findActiveTokensForUser(userId: string): Promise<DeviceTokenRecord[]> {
    const { DeviceToken } = this.getModels();
    const docs = await DeviceToken.find({ userId, isActive: true })
      .sort({ lastSeenAt: -1 })
      .limit(20)
      .exec();
    return docs.map(mapDeviceRecord);
  }

  public async getRecipientPushContext(
    userId: string,
  ): Promise<RecipientPushContext | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const { User, NotificationSettings } = this.getModels();
    const [user, settings] = await Promise.all([
      User.findById(userId).exec(),
      NotificationSettings.findOne({ userId }).exec(),
    ]);
    if (!user) {
      return null;
    }
    return {
      userId: user._id.toString(),
      role: user.role,
      language: user.language,
      isSuspended: user.isSuspended,
      rideUpdatesEnabled: settings?.rideUpdates ?? true,
      bookingAlertsEnabled: settings?.bookingAlerts ?? true,
      promotionalAlertsEnabled: settings?.promotionalAlerts ?? true,
      notificationSoundsEnabled: settings?.notificationSounds ?? true,
      vibrationEnabled: settings?.vibration ?? true,
    };
  }

  public async resolveAudienceUserIds(params: {
    targetAudience: PushTargetAudience;
    specificUserQuery?: string;
    limit?: number;
  }): Promise<Array<{ userId: string; role: UserRole }>> {
    const { User } = this.getModels();
    const cap = Math.min(params.limit ?? 5000, 10000);

    if (params.targetAudience === 'specific_user') {
      const q = params.specificUserQuery?.trim() ?? '';
      if (!q) {
        return [];
      }
      if (Types.ObjectId.isValid(q)) {
        const doc = await User.findOne({
          _id: new Types.ObjectId(q),
          role: { $in: ['customer', 'driver'] },
          isSuspended: false,
        }).exec();
        return doc ? [{ userId: doc._id.toString(), role: doc.role }] : [];
      }
      const cleanPhone = q.replace(/^\+91/, '').replace(/[\s-]/g, '');
      const doc = await User.findOne({
        phone: cleanPhone,
        role: { $in: ['customer', 'driver'] },
        isSuspended: false,
      }).exec();
      return doc ? [{ userId: doc._id.toString(), role: doc.role }] : [];
    }

    const roleFilter =
      params.targetAudience === 'customers'
        ? ('customer' as const)
        : params.targetAudience === 'drivers'
          ? ('driver' as const)
          : { $in: ['customer', 'driver'] as const };

    const docs = await User.find(
      {
        role: roleFilter,
        isSuspended: false,
      },
      { _id: 1, role: 1 },
    )
      .limit(cap)
      .exec();

    return docs.map((d) => ({
      userId: d._id.toString(),
      role: d.role,
    }));
  }

  public async createOrGetPushJob(
    input: CreatePushJobInput,
  ): Promise<{ job: PushDeliveryJobRecord; created: boolean }> {
    const { PushDeliveryJob } = this.getModels();
    const existing = await PushDeliveryJob.findOne({
      dedupKey: input.dedupKey,
    }).exec();
    if (existing) {
      return { job: mapPushJobDoc(existing), created: false };
    }

    try {
      const created = await PushDeliveryJob.create({
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        dedupKey: input.dedupKey,
        targetUserId: input.targetUserId,
        targetRole: input.targetRole,
        notificationType: input.notificationType,
        category: input.category,
        preferenceKey: input.preferenceKey,
        titleEn: input.titleEn,
        titleMr: input.titleMr,
        bodyEn: input.bodyEn,
        bodyMr: input.bodyMr,
        ...(input.rideId ? { rideId: input.rideId } : {}),
        ...(input.deepLink ? { deepLink: input.deepLink } : {}),
        ...(input.extraData ? { extraData: input.extraData } : {}),
        deliveredTokenHashes: [],
        status: 'pending',
        attempts: 0,
        maxAttempts: input.maxAttempts,
        totalDevicesTargeted: 0,
        successCount: 0,
        failureCount: 0,
        invalidTokensRemoved: 0,
      });
      return { job: mapPushJobDoc(created), created: true };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const raceExisting = await PushDeliveryJob.findOne({
          dedupKey: input.dedupKey,
        }).exec();
        if (raceExisting) {
          return { job: mapPushJobDoc(raceExisting), created: false };
        }
      }
      throw error;
    }
  }

  public async claimPendingPushJobs(params: {
    now: Date;
    lockUntil: Date;
    workerId: string;
    maxAttempts: number;
    limit: number;
  }): Promise<PushDeliveryJobRecord[]> {
    const { PushDeliveryJob } = this.getModels();
    const claimed: PushDeliveryJobRecord[] = [];
    const cap = Math.max(1, params.limit);

    for (let i = 0; i < cap; i++) {
      const doc = await PushDeliveryJob.findOneAndUpdate(
        {
          status: { $in: ['pending', 'retrying'] },
          attempts: { $lt: params.maxAttempts },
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
        {
          sort: { nextRetryAt: 1, createdAt: 1 },
          returnDocument: 'after',
        },
      ).exec();
      if (!doc) break;
      claimed.push(mapPushJobDoc(doc));
    }
    return claimed;
  }

  public async updatePushJobOutcome(params: {
    jobId: string;
    status: PushDeliveryJobStatus;
    attempts: number;
    deliveredTokenHashes: string[];
    totalDevicesTargeted: number;
    successCount: number;
    failureCount: number;
    invalidTokensRemoved: number;
    nextRetryAt?: Date;
    lastError?: string;
    sentAt?: Date;
  }): Promise<PushDeliveryJobRecord | null> {
    if (!Types.ObjectId.isValid(params.jobId)) {
      return null;
    }
    const { PushDeliveryJob } = this.getModels();
    const doc = await PushDeliveryJob.findByIdAndUpdate(
      params.jobId,
      {
        $set: {
          status: params.status,
          attempts: params.attempts,
          deliveredTokenHashes: params.deliveredTokenHashes,
          totalDevicesTargeted: params.totalDevicesTargeted,
          successCount: params.successCount,
          failureCount: params.failureCount,
          invalidTokensRemoved: params.invalidTokensRemoved,
          ...(params.nextRetryAt ? { nextRetryAt: params.nextRetryAt } : {}),
          ...(params.lastError ? { lastError: params.lastError.slice(0, 500) } : {}),
          ...(params.sentAt ? { sentAt: params.sentAt } : {}),
        },
        $unset: {
          lockedUntil: 1,
          lockedBy: 1,
          ...(params.nextRetryAt ? {} : { nextRetryAt: 1 }),
          ...(params.lastError ? {} : { lastError: 1 }),
        },
      },
      { returnDocument: 'after' },
    ).exec();

    return doc ? mapPushJobDoc(doc) : null;
  }

  public async claimDueScheduledAdminCampaigns(params: {
    now: Date;
    limit: number;
  }): Promise<DueScheduledCampaignRecord[]> {
    const { AdminPushNotification } = this.getModels();
    const claimed: DueScheduledCampaignRecord[] = [];
    for (let i = 0; i < Math.max(1, params.limit); i++) {
      const doc = await AdminPushNotification.findOneAndUpdate(
        {
          status: 'scheduled',
          $or: [
            { scheduledFor: { $exists: false } },
            { scheduledFor: null },
            { scheduledFor: { $lte: params.now } },
          ],
        },
        {
          $set: { status: 'sending' },
        },
        { sort: { scheduledFor: 1, createdAt: 1 }, returnDocument: 'after' },
      ).exec();
      if (!doc) break;
      claimed.push({
        id: doc._id.toString(),
        title: doc.title,
        message: doc.message,
        notificationType: doc.notificationType,
        targetAudience: doc.targetAudience,
        specificUserQuery: doc.specificUserQuery,
        deepLink: doc.deepLink,
        createdByAdminId: doc.createdByAdminId,
      });
    }
    return claimed;
  }

  public async updateAdminCampaignDeliverySummary(params: {
    campaignId: string;
    status: 'sent' | 'partially_sent' | 'failed';
    deliverySummary: {
      totalRecipients: number;
      totalDevicesTargeted: number;
      successCount: number;
      failureCount: number;
      invalidTokensRemoved: number;
    };
    sentAt?: Date;
    lastError?: string;
  }): Promise<void> {
    if (!Types.ObjectId.isValid(params.campaignId)) {
      return;
    }
    const { AdminPushNotification } = this.getModels();
    await AdminPushNotification.updateOne(
      { _id: new Types.ObjectId(params.campaignId) },
      {
        $set: {
          status: params.status,
          deliverySummary: params.deliverySummary,
          ...(params.sentAt ? { sentAt: params.sentAt } : {}),
          ...(params.lastError ? { lastError: params.lastError.slice(0, 500) } : {}),
        },
      },
    ).exec();
  }

  public async recomputeAdminCampaignStatusFromJobs(
    campaignId: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(campaignId)) {
      return;
    }
    const { AdminPushNotification, PushDeliveryJob } = this.getModels();
    const prefix = `admin_campaign:${campaignId}:`;
    const jobs = await PushDeliveryJob.find({
      sourceType: 'admin_campaign',
      dedupKey: { $regex: `^${prefix}` },
    }).exec();

    if (jobs.length === 0) {
      return;
    }

    let totalDevicesTargeted = 0;
    let successCount = 0;
    let failureCount = 0;
    let invalidTokensRemoved = 0;
    let lastError: string | undefined;

    for (const j of jobs) {
      totalDevicesTargeted += j.totalDevicesTargeted;
      successCount += j.successCount;
      failureCount +=
        j.failureCount > 0
          ? j.failureCount
          : j.status === 'failed' || j.status === 'exhausted'
            ? 1
            : 0;
      invalidTokensRemoved += j.invalidTokensRemoved;
      if (j.lastError) lastError = j.lastError;
    }

    const status: 'sent' | 'partially_sent' | 'failed' =
      successCount > 0 && failureCount === 0
        ? 'sent'
        : successCount > 0
          ? 'partially_sent'
          : 'failed';

    await AdminPushNotification.updateOne(
      { _id: new Types.ObjectId(campaignId) },
      {
        $set: {
          status,
          deliverySummary: {
            totalRecipients: jobs.length,
            totalDevicesTargeted,
            successCount,
            failureCount,
            invalidTokensRemoved,
          },
          ...(status !== 'failed' ? { sentAt: new Date() } : {}),
          ...(status === 'sent' ? {} : lastError ? { lastError: lastError.slice(0, 500) } : {}),
        },
      },
    ).exec();
  }
}

