import { type Logger } from '../../logs/logger';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import { type RideRedisStore } from '../rides/rideRedisStore';
import { type MobileAppRepository } from './mobileApp.repository';
import {
  type AppComplaintDto,
  type AppNotificationCategory,
  type AppNotificationDto,
  type AppNotificationSettingsDto,
  type PublicAppUpdateConfigDto,
} from './mobileApp.types';

export class MobileAppService {
  private readonly repo: MobileAppRepository;
  private readonly rideRedisStore?: RideRedisStore;
  private readonly logger: Logger;

  constructor(options: {
    repo: MobileAppRepository;
    rideRedisStore?: RideRedisStore;
    logger: Logger;
  }) {
    this.repo = options.repo;
    this.rideRedisStore = options.rideRedisStore;
    this.logger = options.logger;
  }

  public async submitComplaint(params: {
    auth: AuthenticatedRequestContext;
    category: string;
    description: string;
    rideId?: string;
    idempotencyKey?: string;
  }): Promise<{ complaint: AppComplaintDto; idempotentReplay: boolean }> {
    if (this.rideRedisStore) {
      const rate = await this.rideRedisStore.consumeRateLimit(
        'complaint_submit_user',
        params.auth.userId,
        15,
        3600,
      );
      if (!rate.allowed) {
        throw new AppError(
          'Too many complaint submissions. Please wait before submitting another.',
          429,
          'RATE_LIMIT_EXCEEDED',
        );
      }
    }

    let verifiedRideId: string | undefined;
    if (params.rideId && params.rideId.trim().length > 0) {
      const resolved = await this.repo.verifyUserOwnsRide(
        params.rideId.trim(),
        params.auth.userId,
      );
      if (!resolved) {
        throw new AppError(
          'Referenced ride was not found.',
          404,
          'RIDE_NOT_FOUND',
        );
      }
      verifiedRideId = resolved;
    }

    const result = await this.repo.createComplaint({
      userId: params.auth.userId,
      userName: params.auth.user.name,
      userRole: params.auth.role,
      rideId: verifiedRideId,
      category: params.category,
      description: params.description,
      idempotencyKey: params.idempotencyKey,
    });

    this.logger.info('Support complaint submitted from app', {
      complaintId: result.complaint.id,
      userId: params.auth.userId,
      userRole: params.auth.role,
      hasRideId: Boolean(verifiedRideId),
      idempotentReplay: result.idempotentReplay,
    });

    return result;
  }

  public async listMyComplaints(params: {
    auth: AuthenticatedRequestContext;
    page: number;
    limit: number;
  }): Promise<AppComplaintDto[]> {
    return this.repo.listComplaintsForUser({
      userId: params.auth.userId,
      page: params.page,
      limit: params.limit,
    });
  }

  public async listMyNotifications(params: {
    auth: AuthenticatedRequestContext;
    category: 'all' | AppNotificationCategory;
    unreadOnly: boolean;
    page: number;
    limit: number;
  }): Promise<{ notifications: AppNotificationDto[]; unreadCount: number }> {
    return this.repo.listNotificationsForUser({
      userId: params.auth.userId,
      category: params.category,
      unreadOnly: params.unreadOnly,
      page: params.page,
      limit: params.limit,
    });
  }

  public async getUnreadCount(
    auth: AuthenticatedRequestContext,
  ): Promise<number> {
    return this.repo.getUnreadNotificationCount(auth.userId);
  }

  public async markNotificationRead(params: {
    auth: AuthenticatedRequestContext;
    notificationId: string;
  }): Promise<AppNotificationDto> {
    const result = await this.repo.markNotificationRead({
      notificationId: params.notificationId,
      userId: params.auth.userId,
    });
    if (result.forbidden) {
      throw new AppError(
        'You do not have permission to update this notification.',
        403,
        'FORBIDDEN',
      );
    }
    if (!result.notification) {
      throw new AppError(
        'Notification not found.',
        404,
        'NOTIFICATION_NOT_FOUND',
      );
    }
    return result.notification;
  }

  public async markAllNotificationsRead(
    auth: AuthenticatedRequestContext,
  ): Promise<number> {
    return this.repo.markAllNotificationsRead(auth.userId);
  }

  public async getNotificationSettings(
    auth: AuthenticatedRequestContext,
  ): Promise<AppNotificationSettingsDto> {
    return this.repo.getNotificationSettings(auth.userId);
  }

  public async updateNotificationSettings(params: {
    auth: AuthenticatedRequestContext;
    patch: Partial<Omit<AppNotificationSettingsDto, 'updatedAt'>>;
  }): Promise<AppNotificationSettingsDto> {
    return this.repo.upsertNotificationSettings(params.auth.userId, params.patch);
  }

  public async getPublicAppUpdateConfig(): Promise<PublicAppUpdateConfigDto> {
    const config = await this.repo.getPublicAppUpdateConfig();
    if (!config) {
      return {
        latestVersionName: '1.0.0',
        latestVersionCode: 1,
        minSupportedVersionCode: 1,
        updateType: 'optional',
        title: 'No Update Available',
        description: '',
        releaseNotes: '',
        enabled: false,
      };
    }
    return config;
  }
}
