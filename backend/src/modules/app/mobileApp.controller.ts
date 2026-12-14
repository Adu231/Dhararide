import { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../utils/appError';
import { type DevicePlatform } from '../notifications/push.types';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import { type MobileAppService } from './mobileApp.service';
import {
  listComplaintsQuerySchema,
  listNotificationsQuerySchema,
} from './mobileApp.validators';

function getIdempotencyKey(req: Request, bodyKey?: string): string | undefined {
  const raw = req.header('idempotency-key')?.trim() || bodyKey?.trim();
  if (!raw) return undefined;
  if (raw.length < 8 || raw.length > 128) {
    throw new AppError(
      'Idempotency-Key must be between 8 and 128 characters.',
      400,
      'INVALID_IDEMPOTENCY_KEY',
    );
  }
  return raw;
}

export class MobileAppController {
  private readonly service: MobileAppService;
  private readonly pushService?: PushNotificationService;

  constructor(
    service: MobileAppService,
    pushService?: PushNotificationService,
  ) {
    this.service = service;
    this.pushService = pushService;
  }

  private requireConfiguredPushService(): PushNotificationService {
    if (!this.pushService || !this.pushService.isFcmConfigured()) {
      throw new AppError(
        'Push notification gateway is not yet configured.',
        503,
        'FCM_NOT_CONFIGURED',
      );
    }
    return this.pushService;
  }

  public readonly submitComplaint = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        category: string;
        description: string;
        rideId?: string;
        idempotencyKey?: string;
      };
      const idempotencyKey = getIdempotencyKey(req, body.idempotencyKey);
      const { complaint, idempotentReplay } = await this.service.submitComplaint({
        auth: req.auth,
        category: body.category,
        description: body.description,
        rideId: body.rideId,
        idempotencyKey,
      });

      res.status(idempotentReplay ? 200 : 201).json({
        ...complaint,
        complaint,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listMyComplaints = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const parsed = listComplaintsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid complaint listing query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const complaints = await this.service.listMyComplaints({
        auth: req.auth,
        page: parsed.data.page,
        limit: parsed.data.limit,
      });
      if (parsed.data.format === 'array') {
        res.status(200).json(complaints);
        return;
      }
      res.status(200).json({
        success: true,
        complaints,
        count: complaints.length,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listMyNotifications = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const parsed = listNotificationsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid notification query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const { notifications, unreadCount } =
        await this.service.listMyNotifications({
          auth: req.auth,
          category: parsed.data.category,
          unreadOnly: parsed.data.unreadOnly,
          page: parsed.data.page,
          limit: parsed.data.limit,
        });
      if (parsed.data.format === 'array') {
        res.status(200).json(notifications);
        return;
      }
      res.status(200).json({
        success: true,
        notifications,
        count: notifications.length,
        unreadCount,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getUnreadCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const unreadCount = await this.service.getUnreadCount(req.auth);
      res.status(200).json({
        success: true,
        unreadCount,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly markNotificationRead = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const notification = await this.service.markNotificationRead({
        auth: req.auth,
        notificationId: req.params.notificationId?.trim() ?? '',
      });
      res.status(200).json({
        ...notification,
        notification,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly markAllNotificationsRead = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const updatedCount = await this.service.markAllNotificationsRead(req.auth);
      res.status(200).json({
        success: true,
        updatedCount,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getNotificationSettings = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const settings = await this.service.getNotificationSettings(req.auth);
      res.status(200).json({
        ...settings,
        settings,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly updateNotificationSettings = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const patch = req.body as Partial<{
        rideUpdates: boolean;
        bookingAlerts: boolean;
        notificationSounds: boolean;
        vibration: boolean;
        promotionalAlerts: boolean;
      }>;
      const settings = await this.service.updateNotificationSettings({
        auth: req.auth,
        patch,
      });
      res.status(200).json({
        ...settings,
        settings,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly registerFcmToken = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const pushService = this.requireConfiguredPushService();
      const body = req.body as {
        fcmToken?: string;
        token?: string;
        platform?: DevicePlatform;
        deviceId?: string;
        appVersion?: string;
      };
      const rawToken = (body.fcmToken ?? body.token ?? '').trim();
      const device = await pushService.registerDeviceToken({
        auth: req.auth,
        token: rawToken,
        platform: body.platform ?? 'android',
        deviceId: body.deviceId,
        appVersion: body.appVersion,
      });
      res.status(200).json({
        success: true,
        registered: true,
        device,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly refreshFcmToken = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const pushService = this.requireConfiguredPushService();
      const body = req.body as {
        fcmToken?: string;
        token?: string;
        previousToken?: string;
        platform?: DevicePlatform;
        deviceId?: string;
        appVersion?: string;
      };
      const rawToken = (body.fcmToken ?? body.token ?? '').trim();
      const device = await pushService.refreshDeviceToken({
        auth: req.auth,
        token: rawToken,
        previousToken: body.previousToken,
        platform: body.platform ?? 'android',
        deviceId: body.deviceId,
        appVersion: body.appVersion,
      });
      res.status(200).json({
        success: true,
        refreshed: true,
        device,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly unregisterFcmToken = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const pushService = this.requireConfiguredPushService();
      const body = (req.body ?? {}) as {
        fcmToken?: string;
        token?: string;
        deviceId?: string;
      };
      const result = await pushService.unregisterDeviceToken({
        auth: req.auth,
        token: body.fcmToken ?? body.token,
        deviceId: body.deviceId,
      });
      res.status(200).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listMyFcmDevices = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const pushService = this.requireConfiguredPushService();
      const devices = await pushService.listMyDevices(req.auth);
      res.status(200).json({
        success: true,
        devices,
        count: devices.length,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getPublicAppUpdateConfig = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const config = await this.service.getPublicAppUpdateConfig();
      res.status(200).json({
        ...config,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };
}

