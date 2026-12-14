import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import {
  type AppNotificationDto,
  type CreateAppNotificationInput,
} from '../app/mobileApp.types';
import { type PushNotificationType, type PushTargetAudience } from '../admin/admin.types';
import {
  type DueScheduledCampaignRecord,
  type PushNotificationRepository,
} from './push.repository';
import {
  type DevicePlatform,
  type DeviceTokenPublicDto,
  type FcmGateway,
  mapToFlutterFcmNotificationType,
  type PushDeliveryJobRecord,
  type PushDeliveryJobStatus,
  type PushDeliverySourceType,
  type PushPreferenceKey,
  type RecipientPushContext,
} from './push.types';

export type PersistentNotificationCreator = (
  input: CreateAppNotificationInput,
) => Promise<AppNotificationDto>;

function resolveSafeInternalDeepLink(
  deepLink: string | undefined,
  role: 'customer' | 'driver' | 'admin',
): string | undefined {
  if (!deepLink) return undefined;
  const clean = deepLink.trim();
  if (
    !clean.startsWith('/') ||
    clean.includes('..') ||
    clean.includes('://')
  ) {
    return undefined;
  }
  if (role === 'customer' && !clean.startsWith('/customer/')) {
    return '/customer/notifications';
  }
  if (role === 'driver' && !clean.startsWith('/driver/')) {
    return '/driver/notifications';
  }
  return clean;
}

function resolveCampaignPreferenceKey(
  type: PushNotificationType,
): PushPreferenceKey {
  switch (type) {
    case 'promotional':
      return 'promotionalAlerts';
    case 'ride_booking_reminder':
      return 'bookingAlerts';
    case 'important_notice':
    case 'maintenance_alert':
    case 'service_update':
    case 'general_announcement':
    case 'custom':
    default:
      return 'always';
  }
}

export class PushNotificationService {
  private readonly pushRepo: PushNotificationRepository;
  private readonly fcmGateway: FcmGateway;
  private readonly createPersistentNotification?: PersistentNotificationCreator;
  private readonly logger: Logger;
  private readonly maxAttempts: number;
  private readonly retryBaseDelayMs: number;
  private readonly nowProvider: () => number;

  constructor(options: {
    pushRepo: PushNotificationRepository;
    fcmGateway: FcmGateway;
    createPersistentNotification?: PersistentNotificationCreator;
    logger: Logger;
    maxAttempts?: number;
    retryBaseDelayMs?: number;
    nowProvider?: () => number;
  }) {
    this.pushRepo = options.pushRepo;
    this.fcmGateway = options.fcmGateway;
    this.createPersistentNotification = options.createPersistentNotification;
    this.logger = options.logger;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 5000;
    this.nowProvider = options.nowProvider ?? (() => Date.now());
  }

  public isFcmConfigured(): boolean {
    return this.fcmGateway.isConfigured;
  }

  private assertFcmConfigured(): void {
    if (!this.fcmGateway.isConfigured) {
      throw new AppError(
        'Firebase Cloud Messaging (FCM) is not configured.',
        503,
        'FCM_NOT_CONFIGURED',
      );
    }
  }

  public async registerDeviceToken(params: {
    auth: AuthenticatedRequestContext;
    token: string;
    platform: DevicePlatform;
    deviceId?: string;
    appVersion?: string;
  }): Promise<DeviceTokenPublicDto> {
    this.assertFcmConfigured();
    if (params.auth.role === 'admin') {
      throw new AppError(
        'Admin accounts cannot register mobile push device tokens.',
        403,
        'FORBIDDEN',
      );
    }
    const device = await this.pushRepo.upsertDeviceToken({
      userId: params.auth.userId,
      role: params.auth.role,
      token: params.token,
      platform: params.platform,
      deviceId: params.deviceId,
      appVersion: params.appVersion,
    });
    this.logger.info('Registered mobile FCM device token', {
      userId: params.auth.userId,
      role: params.auth.role,
      deviceTokenId: device.id,
      platform: device.platform,
    });
    return device;
  }

  public async refreshDeviceToken(params: {
    auth: AuthenticatedRequestContext;
    token: string;
    previousToken?: string;
    platform: DevicePlatform;
    deviceId?: string;
    appVersion?: string;
  }): Promise<DeviceTokenPublicDto> {
    this.assertFcmConfigured();
    if (params.auth.role === 'admin') {
      throw new AppError(
        'Admin accounts cannot register mobile push device tokens.',
        403,
        'FORBIDDEN',
      );
    }
    const device = await this.pushRepo.upsertDeviceToken({
      userId: params.auth.userId,
      role: params.auth.role,
      token: params.token,
      previousToken: params.previousToken,
      platform: params.platform,
      deviceId: params.deviceId,
      appVersion: params.appVersion,
    });
    this.logger.info('Refreshed mobile FCM device token', {
      userId: params.auth.userId,
      deviceTokenId: device.id,
      platform: device.platform,
    });
    return device;
  }

  public async unregisterDeviceToken(params: {
    auth: AuthenticatedRequestContext;
    token?: string;
    deviceId?: string;
    reason?: string;
  }): Promise<{ deactivatedCount: number }> {
    this.assertFcmConfigured();
    const deactivatedCount = await this.pushRepo.deactivateUserDeviceTokens({
      userId: params.auth.userId,
      token: params.token,
      deviceId: params.deviceId,
      reason: params.reason ?? 'user_unregistered',
    });
    this.logger.info('Unregistered mobile FCM device token(s)', {
      userId: params.auth.userId,
      deactivatedCount,
    });
    return { deactivatedCount };
  }

  public async deactivateAllTokensForUserOnLogout(
    userId: string,
    reason = 'user_logout_all',
  ): Promise<void> {
    try {
      await this.pushRepo.deactivateUserDeviceTokens({ userId, reason });
    } catch (error) {
      this.logger.warn('Non-fatal device token cleanup error on logout', {
        userId,
        reason:
          error instanceof Error
            ? sanitizeLogString(error.message)
            : 'Token cleanup failure',
      });
    }
  }

  public async listMyDevices(
    auth: AuthenticatedRequestContext,
  ): Promise<DeviceTokenPublicDto[]> {
    return this.pushRepo.listUserDevices(auth.userId);
  }

  private isAllowedByPreference(
    ctx: RecipientPushContext,
    preferenceKey: PushPreferenceKey,
  ): boolean {
    switch (preferenceKey) {
      case 'always':
        return true;
      case 'rideUpdates':
        return ctx.rideUpdatesEnabled;
      case 'bookingAlerts':
        return ctx.bookingAlertsEnabled;
      case 'promotionalAlerts':
        return ctx.promotionalAlertsEnabled;
    }
  }

  public async enqueueAndDispatchPush(params: {
    sourceType: PushDeliverySourceType;
    sourceId: string;
    dedupKey: string;
    targetUserId: string;
    targetRole: 'customer' | 'driver';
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
  }): Promise<PushDeliveryJobRecord | null> {
    if (!this.fcmGateway.isConfigured) {
      return null;
    }

    const { job, created } = await this.pushRepo.createOrGetPushJob({
      ...params,
      maxAttempts: this.maxAttempts,
    });

    if (
      !created &&
      (job.status === 'sent' ||
        job.status === 'partially_sent' ||
        job.status === 'skipped' ||
        job.status === 'exhausted')
    ) {
      return job;
    }

    return this.executeJob(job);
  }

  public async executeJob(
    job: PushDeliveryJobRecord,
  ): Promise<PushDeliveryJobRecord> {
    if (!this.fcmGateway.isConfigured) {
      return job;
    }

    const ctx = await this.pushRepo.getRecipientPushContext(job.targetUserId);
    if (!ctx || ctx.isSuspended) {
      return (
        (await this.pushRepo.updatePushJobOutcome({
          jobId: job.id,
          status: 'skipped',
          attempts: job.attempts + 1,
          deliveredTokenHashes: job.deliveredTokenHashes,
          totalDevicesTargeted: 0,
          successCount: job.successCount,
          failureCount: job.failureCount,
          invalidTokensRemoved: job.invalidTokensRemoved,
          lastError: 'Recipient account missing or suspended',
        })) ?? job
      );
    }

    if (!this.isAllowedByPreference(ctx, job.preferenceKey)) {
      return (
        (await this.pushRepo.updatePushJobOutcome({
          jobId: job.id,
          status: 'skipped',
          attempts: job.attempts + 1,
          deliveredTokenHashes: job.deliveredTokenHashes,
          totalDevicesTargeted: 0,
          successCount: job.successCount,
          failureCount: job.failureCount,
          invalidTokensRemoved: job.invalidTokensRemoved,
          lastError: `Skipped per user preference (${job.preferenceKey}=false)`,
        })) ?? job
      );
    }

    const activeTokens = await this.pushRepo.findActiveTokensForUser(
      job.targetUserId,
    );
    if (activeTokens.length === 0) {
      const noTokenStatus: PushDeliveryJobStatus =
        job.deliveredTokenHashes.length > 0 ? 'partially_sent' : 'failed';
      return (
        (await this.pushRepo.updatePushJobOutcome({
          jobId: job.id,
          status: noTokenStatus,
          attempts: job.attempts + 1,
          deliveredTokenHashes: job.deliveredTokenHashes,
          totalDevicesTargeted: 0,
          successCount: job.successCount,
          failureCount: job.failureCount,
          invalidTokensRemoved: job.invalidTokensRemoved,
          lastError: 'No active FCM device tokens registered for user',
        })) ?? job
      );
    }

    const alreadyDelivered = new Set(job.deliveredTokenHashes);
    const pendingTokens = activeTokens.filter(
      (t) => !alreadyDelivered.has(t.tokenHash),
    );
    if (pendingTokens.length === 0) {
      return (
        (await this.pushRepo.updatePushJobOutcome({
          jobId: job.id,
          status: 'sent',
          attempts: job.attempts,
          deliveredTokenHashes: job.deliveredTokenHashes,
          totalDevicesTargeted: Math.max(
            job.totalDevicesTargeted,
            activeTokens.length,
          ),
          successCount: job.successCount,
          failureCount: job.failureCount,
          invalidTokensRemoved: job.invalidTokensRemoved,
          sentAt: new Date(this.nowProvider()),
        })) ?? job
      );
    }

    const isMr = ctx.language === 'mr';
    const localizedTitle = isMr ? job.titleMr : job.titleEn;
    const localizedBody = isMr ? job.bodyMr : job.bodyEn;
    const safeDeepLink = resolveSafeInternalDeepLink(job.deepLink, ctx.role);
    const flutterType = mapToFlutterFcmNotificationType(job.notificationType);

    const dataPayload: Record<string, string> = {
      id: job.sourceId,
      type: flutterType,
      category: job.category,
      title: localizedTitle,
      message: localizedBody,
      titleEn: job.titleEn,
      titleMr: job.titleMr,
      bodyEn: job.bodyEn,
      bodyMr: job.bodyMr,
      targetRole: job.targetRole,
      targetUserId: job.targetUserId,
      createdAt: job.createdAt,
      ...(job.rideId ? { rideId: job.rideId } : {}),
      ...(safeDeepLink ? { deepLink: safeDeepLink } : {}),
      ...(job.extraData ?? {}),
    };

    const updatedDeliveredHashes = [...job.deliveredTokenHashes];
    let newSuccess = 0;
    let permanentInvalidCount = 0;
    let retryableFailures = 0;
    let nonRetryableFailures = 0;
    let lastError: string | undefined;

    for (const device of pendingTokens) {
      const res = await this.fcmGateway.sendToToken({
        token: device.token,
        title: localizedTitle,
        body: localizedBody,
        data: dataPayload,
        androidChannelId: 'dharride_silent_updates',
      });

      if (res.ok) {
        updatedDeliveredHashes.push(device.tokenHash);
        newSuccess += 1;
        continue;
      }

      lastError = `${res.errorCode ?? 'FCM_ERROR'}: ${res.errorMessage ?? 'Delivery failed'}`;

      if (res.permanentInvalidToken) {
        permanentInvalidCount += 1;
        await this.pushRepo.markTokenPermanentlyInvalid(
          device.tokenHash,
          res.errorCode ?? 'invalid_token',
        );
      } else if (res.retryable) {
        retryableFailures += 1;
      } else {
        nonRetryableFailures += 1;
      }
    }

    const nextAttempts = job.attempts + 1;
    const totalSuccess = job.successCount + newSuccess;
    const totalInvalidRemoved = job.invalidTokensRemoved + permanentInvalidCount;
    // Count only unresolved failures (invalid tokens removed, non-retryable, and currently retrying);
    // transient failures from earlier attempts that succeeded on retry must not inflate final failureCount.
    const unresolvedFailures =
      totalInvalidRemoved + nonRetryableFailures + retryableFailures;
    const totalTargeted = Math.max(
      job.totalDevicesTargeted,
      alreadyDelivered.size + pendingTokens.length,
    );

    let finalStatus: PushDeliveryJobStatus;
    let nextRetryAt: Date | undefined;

    if (retryableFailures > 0) {
      if (nextAttempts >= job.maxAttempts) {
        finalStatus = totalSuccess > 0 ? 'partially_sent' : 'exhausted';
      } else {
        finalStatus = 'retrying';
        const backoffMs = Math.min(
          300_000,
          this.retryBaseDelayMs * Math.pow(2, nextAttempts - 1),
        );
        nextRetryAt = new Date(this.nowProvider() + backoffMs);
      }
    } else if (totalSuccess > 0) {
      finalStatus =
        unresolvedFailures > 0 ? 'partially_sent' : 'sent';
    } else {
      finalStatus = 'failed';
    }

    return (
      (await this.pushRepo.updatePushJobOutcome({
        jobId: job.id,
        status: finalStatus,
        attempts: nextAttempts,
        deliveredTokenHashes: Array.from(new Set(updatedDeliveredHashes)),
        totalDevicesTargeted: totalTargeted,
        successCount: totalSuccess,
        failureCount: unresolvedFailures,
        invalidTokensRemoved: totalInvalidRemoved,
        nextRetryAt,
        lastError: finalStatus === 'sent' ? undefined : lastError,
        sentAt:
          finalStatus === 'sent' || finalStatus === 'partially_sent'
            ? new Date(this.nowProvider())
            : undefined,
      })) ?? job
    );
  }

  public async dispatchAdminCampaign(params: {
    campaignId: string;
    title: string;
    message: string;
    notificationType: PushNotificationType;
    targetAudience: PushTargetAudience;
    specificUserQuery?: string;
    deepLink?: string;
  }): Promise<{
    status: 'sent' | 'partially_sent' | 'failed';
    deliverySummary: {
      totalRecipients: number;
      totalDevicesTargeted: number;
      successCount: number;
      failureCount: number;
      invalidTokensRemoved: number;
    };
    sentAt?: string;
    lastError?: string;
  }> {
    this.assertFcmConfigured();

    if (
      params.targetAudience === 'specific_user' &&
      (!params.specificUserQuery || params.specificUserQuery.trim().length === 0)
    ) {
      throw new AppError(
        'Target user identifier or mobile number is required for specific_user notifications.',
        400,
        'VALIDATION_ERROR',
      );
    }

    const recipients = await this.pushRepo.resolveAudienceUserIds({
      targetAudience: params.targetAudience,
      specificUserQuery: params.specificUserQuery,
    });

    if (recipients.length === 0) {
      const failSummary = {
        totalRecipients: 0,
        totalDevicesTargeted: 0,
        successCount: 0,
        failureCount: 1,
        invalidTokensRemoved: 0,
      };
      const errorMsg =
        params.targetAudience === 'specific_user'
          ? 'Targeted Customer or Driver account was not found or is suspended.'
          : 'No eligible Customer/Driver recipients matched target audience.';
      await this.pushRepo.updateAdminCampaignDeliverySummary({
        campaignId: params.campaignId,
        status: 'failed',
        deliverySummary: failSummary,
        lastError: errorMsg,
      });
      return {
        status: 'failed',
        deliverySummary: failSummary,
        lastError: errorMsg,
      };
    }

    const preferenceKey = resolveCampaignPreferenceKey(params.notificationType);
    let totalDevicesTargeted = 0;
    let successCount = 0;
    let failureCount = 0;
    let invalidTokensRemoved = 0;
    let lastError: string | undefined;

    for (const recipient of recipients) {
      if (recipient.role !== 'customer' && recipient.role !== 'driver') {
        continue;
      }

      const dedupKey = `admin_campaign:${params.campaignId}:${recipient.userId}`;
      const safeDeepLink = resolveSafeInternalDeepLink(
        params.deepLink,
        recipient.role,
      );
      const { job: createdOrExisting, created } =
        await this.pushRepo.createOrGetPushJob({
          sourceType: 'admin_campaign',
          sourceId: `camp_${params.campaignId}_${recipient.userId}`,
          dedupKey,
          targetUserId: recipient.userId,
          targetRole: recipient.role,
          notificationType: 'announcement',
          category: 'alerts',
          preferenceKey,
          titleEn: params.title,
          titleMr: params.title,
          bodyEn: params.message,
          bodyMr: params.message,
          deepLink: safeDeepLink,
          extraData: {
            pushKind: params.notificationType,
            campaignId: params.campaignId,
          },
          maxAttempts: this.maxAttempts,
        });

      if (created && this.createPersistentNotification) {
        await this.createPersistentNotification({
          userId: recipient.userId,
          targetRole: recipient.role,
          type: 'systemAlert',
          category: 'alerts',
          titleEn: params.title,
          titleMr: params.title,
          bodyEn: params.message,
          bodyMr: params.message,
          deepLink: safeDeepLink,
        });
      }

      const job =
        !created &&
        (createdOrExisting.status === 'sent' ||
          createdOrExisting.status === 'partially_sent' ||
          createdOrExisting.status === 'skipped' ||
          createdOrExisting.status === 'exhausted')
          ? createdOrExisting
          : await this.executeJob(createdOrExisting);

      if (job) {
        totalDevicesTargeted += job.totalDevicesTargeted;
        successCount += job.successCount;
        failureCount +=
          job.failureCount > 0
            ? job.failureCount
            : job.status === 'failed' || job.status === 'exhausted'
              ? 1
              : 0;
        invalidTokensRemoved += job.invalidTokensRemoved;
        if (job.lastError) {
          lastError = job.lastError;
        }
      }
    }

    const status: 'sent' | 'partially_sent' | 'failed' =
      successCount > 0 && failureCount === 0
        ? 'sent'
        : successCount > 0
          ? 'partially_sent'
          : 'failed';

    const deliverySummary = {
      totalRecipients: recipients.length,
      totalDevicesTargeted,
      successCount,
      failureCount,
      invalidTokensRemoved,
    };
    const sentAt = status !== 'failed' ? new Date(this.nowProvider()) : undefined;

    await this.pushRepo.updateAdminCampaignDeliverySummary({
      campaignId: params.campaignId,
      status,
      deliverySummary,
      sentAt,
      lastError: status === 'sent' ? undefined : lastError,
    });

    return {
      status,
      deliverySummary,
      ...(sentAt ? { sentAt: sentAt.toISOString() } : {}),
      ...(status !== 'sent' && lastError ? { lastError } : {}),
    };
  }

  public async processPendingRetries(options: {
    workerId: string;
    lockTtlMs: number;
    limit?: number;
  }): Promise<{
    claimed: number;
    sent: number;
    retrying: number;
    failedOrExhausted: number;
  }> {
    if (!this.fcmGateway.isConfigured) {
      return { claimed: 0, sent: 0, retrying: 0, failedOrExhausted: 0 };
    }
    const nowMs = this.nowProvider();
    const claimed = await this.pushRepo.claimPendingPushJobs({
      now: new Date(nowMs),
      lockUntil: new Date(nowMs + options.lockTtlMs),
      workerId: options.workerId,
      maxAttempts: this.maxAttempts,
      limit: options.limit ?? 25,
    });

    let sent = 0;
    let retrying = 0;
    let failedOrExhausted = 0;
    const touchedCampaignIds = new Set<string>();

    for (const job of claimed) {
      const updated = await this.executeJob(job);
      if (
        updated.sourceType === 'admin_campaign' &&
        updated.extraData?.campaignId
      ) {
        touchedCampaignIds.add(updated.extraData.campaignId);
      }
      if (updated.status === 'sent' || updated.status === 'partially_sent') {
        sent += 1;
      } else if (updated.status === 'retrying' || updated.status === 'pending') {
        retrying += 1;
      } else {
        failedOrExhausted += 1;
      }
    }

    if (this.pushRepo.recomputeAdminCampaignStatusFromJobs) {
      for (const cid of touchedCampaignIds) {
        await this.pushRepo.recomputeAdminCampaignStatusFromJobs(cid);
      }
    }

    return {
      claimed: claimed.length,
      sent,
      retrying,
      failedOrExhausted,
    };
  }

  public async processDueScheduledCampaigns(limit = 10): Promise<number> {
    if (!this.fcmGateway.isConfigured) {
      return 0;
    }
    const due: DueScheduledCampaignRecord[] =
      await this.pushRepo.claimDueScheduledAdminCampaigns({
        now: new Date(this.nowProvider()),
        limit,
      });

    for (const camp of due) {
      await this.dispatchAdminCampaign({
        campaignId: camp.id,
        title: camp.title,
        message: camp.message,
        notificationType: camp.notificationType,
        targetAudience: camp.targetAudience,
        specificUserQuery: camp.specificUserQuery,
        deepLink: camp.deepLink,
      });
    }

    return due.length;
  }
}

