import { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../utils/appError';
import { type BackupSource } from '../backup/backup.types';
import { type DriverAvailability } from '../drivers/driver.types';
import { type ReviewModerationStatus } from '../rides/ride.types';
import { type AdminService } from './admin.service';
import {
  type AdminPushNotificationDto,
  type ComplaintStatus,
} from './admin.types';
import {
  adminComplaintListQuerySchema,
  adminCustomerListQuerySchema,
  adminDriverListQuerySchema,
  adminReportExportQuerySchema,
  adminRideListQuerySchema,
} from './admin.validators';

export class AdminController {
  private readonly adminService: AdminService;

  constructor(adminService: AdminService) {
    this.adminService = adminService;
  }

  public readonly getDashboardStats = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const stats = await this.adminService.getDashboardStats();
      res.status(200).json(stats);
    } catch (error) {
      next(error);
    }
  };

  public readonly getOperationalAlerts = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const alerts = await this.adminService.getOperationalAlerts();
      res.status(200).json({
        success: true,
        alerts,
        count: alerts.length,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listCustomers = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminCustomerListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid customer listing query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const customers = await this.adminService.listCustomers(parsed.data);
      res.status(200).json(customers);
    } catch (error) {
      next(error);
    }
  };

  public readonly getCustomerDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.params.userId?.trim() ?? '';
      const details = await this.adminService.getCustomerDetails(userId);
      res.status(200).json({
        success: true,
        ...details,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getCustomerRides = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.params.userId?.trim() ?? '';
      const rides = await this.adminService.getCustomerRides(userId);
      res.status(200).json(rides);
    } catch (error) {
      next(error);
    }
  };

  public readonly toggleCustomerSuspension = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { reason?: string };
      const customer = await this.adminService.toggleCustomerSuspension({
        adminAuth: req.auth,
        userId: req.params.userId?.trim() ?? '',
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        customer,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listDrivers = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminDriverListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid driver listing query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const drivers = await this.adminService.listDrivers(parsed.data);
      res.status(200).json(drivers);
    } catch (error) {
      next(error);
    }
  };

  public readonly getDriverDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.adminService.getDriverDetails(
        req.params.driverId?.trim() ?? '',
      );
      res.status(200).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly signDriverDocumentByKey = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const key =
        typeof req.query.key === 'string' ? req.query.key.trim() : '';
      const result = await this.adminService.signDriverDocumentByKey({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        key,
        requestId: req.requestId,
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

  public readonly signDriverDocumentByType = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const result = await this.adminService.signDriverDocumentByType({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        documentType: req.params.documentType?.trim() ?? '',
        requestId: req.requestId,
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

  public readonly approveDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driver = await this.adminService.approveDriver({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly rejectDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { reason: string };
      const driver = await this.adminService.rejectDriver({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly suspendDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { reason?: string };
      const driver = await this.adminService.suspendDriver({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly reactivateDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { reason?: string };
      const driver = await this.adminService.reactivateDriver({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly updateDriverAvailability = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { availability: DriverAvailability };
      const driver = await this.adminService.updateDriverAvailability({
        adminAuth: req.auth,
        driverId: req.params.driverId?.trim() ?? '',
        availability: body.availability,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listRides = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminRideListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid ride listing query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const rides = await this.adminService.listRides(parsed.data);
      res.status(200).json(rides);
    } catch (error) {
      next(error);
    }
  };

  public readonly getRideDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const details = await this.adminService.getRideDetails(
        req.params.rideId?.trim() ?? '',
      );
      res.status(200).json({
        success: true,
        ...details,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly moderateRideReview = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { status: ReviewModerationStatus; note?: string };
      const ride = await this.adminService.moderateRideReview({
        adminAuth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        status: body.status,
        note: body.note,
        requestId: req.requestId,
      });
      res.status(200).json(ride);
    } catch (error) {
      next(error);
    }
  };

  public readonly listComplaints = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminComplaintListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid complaint filter query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const complaints = await this.adminService.listComplaints(parsed.data);
      res.status(200).json(complaints);
    } catch (error) {
      next(error);
    }
  };

  public readonly getComplaintDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const complaint = await this.adminService.getComplaintById(
        req.params.complaintId?.trim() ?? '',
      );
      res.status(200).json({
        success: true,
        complaint,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly updateComplaint = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { status: ComplaintStatus; adminNotes?: string };
      const complaint = await this.adminService.updateComplaint({
        adminAuth: req.auth,
        complaintId: req.params.complaintId?.trim() ?? '',
        status: body.status,
        adminNotes: body.adminNotes,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        complaint,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listNotifications = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const notifications = await this.adminService.listNotifications();
      res.status(200).json(notifications);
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
      await this.adminService.markNotificationRead({
        adminAuth: req.auth,
        notificationId: req.params.notificationId?.trim() ?? '',
        requestId: req.requestId,
      });
      res.status(200).json({ success: true, requestId: req.requestId });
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
      await this.adminService.markAllNotificationsRead({ adminAuth: req.auth });
      res.status(200).json({ success: true, requestId: req.requestId });
    } catch (error) {
      next(error);
    }
  };

  public readonly getAppUpdateConfig = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const config = await this.adminService.getAppUpdateConfig();
      res.status(200).json(config);
    } catch (error) {
      next(error);
    }
  };

  public readonly saveAppUpdateConfig = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        latestVersionName: string;
        latestVersionCode: number;
        minSupportedVersionCode: number;
        updateType: 'mandatory' | 'optional';
        title: string;
        description: string;
        releaseNotes: string;
        enabled: boolean;
      };
      const saved = await this.adminService.saveAppUpdateConfig({
        adminAuth: req.auth,
        ...body,
        requestId: req.requestId,
      });
      res.status(200).json(saved);
    } catch (error) {
      next(error);
    }
  };

  public readonly listPushNotifications = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const list = await this.adminService.listPushNotifications();
      res.status(200).json(list);
    } catch (error) {
      next(error);
    }
  };

  public readonly createPushNotification = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        title: string;
        message: string;
        notificationType: AdminPushNotificationDto['notificationType'];
        targetAudience: AdminPushNotificationDto['targetAudience'];
        specificUserQuery?: string;
        deepLink?: string;
        scheduleMode: 'send_now' | 'schedule';
        scheduledFor?: string;
        status: 'draft' | 'scheduled' | 'published_preview';
      };
      const created = await this.adminService.createPushNotification({
        adminAuth: req.auth,
        ...body,
        requestId: req.requestId,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };

  public readonly deletePushNotification = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      await this.adminService.deletePushNotification({
        adminAuth: req.auth,
        id: req.params.id?.trim() ?? '',
        requestId: req.requestId,
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  };

  public readonly listBackups = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const backups = await this.adminService.listBackups();
      res.status(200).json(backups);
    } catch (error) {
      next(error);
    }
  };

  public readonly getBackupSchedule = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const schedule = await this.adminService.getBackupSchedule();
      res.status(200).json(schedule);
    } catch (error) {
      next(error);
    }
  };

  public readonly listBackupAuditLogs = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const logs = await this.adminService.listBackupAuditLogs();
      res.status(200).json(logs);
    } catch (error) {
      next(error);
    }
  };

  public readonly getBackupDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const backupId = req.params.backupId?.trim() ?? '';
      const details = await this.adminService.getBackupDetails(backupId);
      res.status(200).json(details);
    } catch (error) {
      next(error);
    }
  };

  public readonly triggerManualBackup = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as {
        source?: BackupSource;
        idempotencyKey?: string;
      };
      const idempotencyKey =
        req.header('idempotency-key')?.trim() || body.idempotencyKey;
      const created = await this.adminService.triggerManualBackup({
        adminAuth: req.auth,
        source: body.source,
        idempotencyKey,
      });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };

  public readonly verifyBackup = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const verified = await this.adminService.verifyBackup({
        adminAuth: req.auth,
        backupId: req.params.backupId?.trim() ?? '',
      });
      res.status(200).json(verified);
    } catch (error) {
      next(error);
    }
  };

  public readonly downloadBackup = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const result = await this.adminService.downloadBackup({
        adminAuth: req.auth,
        backupId: req.params.backupId?.trim() ?? '',
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  public readonly restoreBackup = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        confirmationPhrase: string;
        dryRun?: boolean;
        confirmDestructive?: boolean;
      };
      const result = await this.adminService.restoreBackup({
        adminAuth: req.auth,
        backupId: req.params.backupId?.trim() ?? '',
        confirmationPhrase: body.confirmationPhrase,
        dryRun: body.dryRun,
        confirmDestructive: body.confirmDestructive,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  public readonly exportReports = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminReportExportQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid report export query parameters.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const rows = await this.adminService.exportReports(parsed.data);
      res.status(200).json(rows);
    } catch (error) {
      next(error);
    }
  };
}

