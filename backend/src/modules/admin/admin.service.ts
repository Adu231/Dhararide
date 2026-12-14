import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import { type CreateAppNotificationInput } from '../app/mobileApp.types';
import { type BackupService } from '../backup/backup.service';
import { type BackupSource } from '../backup/backup.types';
import { type DriverService } from '../drivers/driver.service';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import {
  type DriverAvailability,
  type DriverVerificationStatus,
} from '../drivers/driver.types';
import { type ReviewModerationStatus } from '../rides/ride.types';
import { type AdminRepository } from './admin.repository';
import {
  type AdminAppUpdateConfigDto,
  type AdminComplaintDto,
  type AdminCustomerDetailsDto,
  type AdminNotificationDto,
  type AdminPanelRideDto,
  type AdminPushNotificationDto,
  type AdminRideDetailsDto,
  type BackupAuditLogDto,
  type BackupRecordDto,
  type BackupScheduleConfigDto,
  type ComplaintStatus,
  type DashboardStatsDto,
} from './admin.types';
import { sanitizeExportRows } from './admin.validators';

export type SessionRevocationHook = (params: {
  userId?: string;
  sessionId?: string;
  reason: string;
}) => Promise<void> | void;

export type AdminUserNotificationRecorder = (
  input: CreateAppNotificationInput,
) => Promise<{ id?: string } | unknown>;

export class AdminService {
  private readonly adminRepo: AdminRepository;
  private readonly driverService: DriverService;
  private readonly logger: Logger;
  private onSessionRevoked?: SessionRevocationHook;
  private readonly pushService?: PushNotificationService;
  private readonly userNotificationRecorder?: AdminUserNotificationRecorder;
  private readonly backupService?: BackupService;

  constructor(options: {
    adminRepo: AdminRepository;
    driverService: DriverService;
    logger: Logger;
    onSessionRevoked?: SessionRevocationHook;
    pushService?: PushNotificationService;
    userNotificationRecorder?: AdminUserNotificationRecorder;
    backupService?: BackupService;
  }) {
    this.adminRepo = options.adminRepo;
    this.driverService = options.driverService;
    this.logger = options.logger;
    this.onSessionRevoked = options.onSessionRevoked;
    this.pushService = options.pushService;
    this.userNotificationRecorder = options.userNotificationRecorder;
    this.backupService = options.backupService;
  }

  private async notifyUserNonFatal(
    input: CreateAppNotificationInput,
    dedupKey: string,
  ): Promise<void> {
    let persistedId: string | undefined;
    if (this.userNotificationRecorder) {
      try {
        const res = await this.userNotificationRecorder(input);
        if (
          typeof res === 'object' &&
          res !== null &&
          'id' in res &&
          typeof (res as { id?: unknown }).id === 'string'
        ) {
          persistedId = (res as { id: string }).id;
        }
      } catch (error) {
        this.logger.warn('Non-fatal admin user notification persistence failure', {
          type: input.type,
          userId: input.userId,
          reason:
            error instanceof Error
              ? sanitizeLogString(error.message)
              : 'Persistence error',
        });
      }
    }

    if (
      this.pushService?.isFcmConfigured() &&
      (input.targetRole === 'customer' || input.targetRole === 'driver')
    ) {
      try {
        await this.pushService.enqueueAndDispatchPush({
          sourceType: 'user_notification',
          sourceId: persistedId ?? dedupKey,
          dedupKey,
          targetUserId: input.userId,
          targetRole: input.targetRole,
          notificationType: input.type,
          category: input.category,
          preferenceKey: 'always',
          titleEn: input.titleEn,
          titleMr: input.titleMr,
          bodyEn: input.bodyEn,
          bodyMr: input.bodyMr,
          rideId: input.rideId,
          deepLink: input.deepLink,
        });
      } catch (error) {
        this.logger.warn('Non-fatal admin alert FCM push dispatch failure', {
          type: input.type,
          userId: input.userId,
          reason:
            error instanceof Error
              ? sanitizeLogString(error.message)
              : 'FCM dispatch error',
        });
      }
    }
  }

  public setSessionRevokedHook(hook: SessionRevocationHook): void {
    this.onSessionRevoked = hook;
  }

  public async getDashboardStats(): Promise<DashboardStatsDto> {
    return this.adminRepo.getDashboardStats();
  }

  public async getOperationalAlerts() {
    return this.adminRepo.listOperationalAlerts();
  }

  public async listCustomers(params: {
    page: number;
    limit: number;
    search?: string;
    status: 'all' | 'active' | 'suspended';
  }) {
    return this.adminRepo.listCustomers(params);
  }

  public async getCustomerDetails(
    userId: string,
  ): Promise<AdminCustomerDetailsDto> {
    const customer = await this.adminRepo.findCustomerById(userId);
    if (!customer) {
      throw new AppError('Customer account not found.', 404, 'CUSTOMER_NOT_FOUND');
    }
    const recentRides = await this.adminRepo.listRidesForCustomer(userId, 50);
    return { customer, recentRides };
  }

  public async getCustomerRides(userId: string): Promise<AdminPanelRideDto[]> {
    const customer = await this.adminRepo.findCustomerById(userId);
    if (!customer) {
      throw new AppError('Customer account not found.', 404, 'CUSTOMER_NOT_FOUND');
    }
    return this.adminRepo.listRidesForCustomer(userId, 100);
  }

  public async toggleCustomerSuspension(params: {
    adminAuth: AuthenticatedRequestContext;
    userId: string;
    reason?: string;
    requestId?: string;
  }) {
    const result = await this.adminRepo.toggleCustomerSuspension({
      userId: params.userId,
      adminUserId: params.adminAuth.userId,
      reason: params.reason,
    });

    if (result.suspendedNow && this.onSessionRevoked) {
      await this.onSessionRevoked({
        userId: result.customer.id,
        reason: 'customer_suspended',
      });
    }

    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: result.suspendedNow ? 'customer_suspended' : 'customer_reactivated',
      targetType: 'customer',
      targetId: result.customer.id,
      details: params.reason?.trim() || undefined,
      requestId: params.requestId,
    });

    this.logger.info('Admin updated Customer suspension status', {
      adminUserId: params.adminAuth.userId,
      customerId: result.customer.id,
      suspended: result.suspendedNow,
    });

    return result.customer;
  }

  public async listDrivers(params: {
    status?: DriverVerificationStatus;
    page: number;
    limit: number;
  }) {
    const all = await this.driverService.listDriversForAdminPanel(params.status);
    const start = (params.page - 1) * params.limit;
    return all.slice(start, start + params.limit);
  }

  public async getDriverDetails(driverId: string) {
    return this.driverService.getDriverDetailsForAdmin(driverId);
  }

  public async signDriverDocumentByKey(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    key: string;
    requestId?: string;
  }) {
    return this.driverService.getAdminSignedKycDocumentUrlByKey({
      adminAuth: params.adminAuth,
      driverId: params.driverId,
      keyOrType: params.key,
      requestId: params.requestId,
    });
  }

  public async signDriverDocumentByType(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    documentType: string;
    requestId?: string;
  }) {
    return this.driverService.getAdminSignedKycDocumentUrl({
      adminAuth: params.adminAuth,
      driverId: params.driverId,
      documentTypeRaw: params.documentType,
      requestId: params.requestId,
    });
  }

  public async approveDriver(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    requestId?: string;
  }) {
    const driver = await this.driverService.approveDriverByAdmin(params);
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'driver_approved',
      targetType: 'driver',
      targetId: driver.id,
      requestId: params.requestId,
    });
    await this.notifyUserNonFatal(
      {
        userId: driver.userId,
        targetRole: 'driver',
        type: 'kycApproved',
        category: 'alerts',
        titleEn: 'KYC Approved — You Can Go Online!',
        titleMr: 'केवायसी मंजूर — आता तुम्ही ऑनलाइन येऊ शकता!',
        bodyEn: 'Your DharRide driver profile and KYC documents are approved.',
        bodyMr: 'तुमची धारराइड चालक नोंदणी व केवायसी कागदपत्रे मंजूर झाली आहेत.',
      },
      `kyc_approved:${driver.id}`,
    );
    return driver;
  }

  public async rejectDriver(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason: string;
    requestId?: string;
  }) {
    const driver = await this.driverService.rejectDriverByAdmin(params);
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'driver_rejected',
      targetType: 'driver',
      targetId: driver.id,
      details: params.reason,
      requestId: params.requestId,
    });
    await this.notifyUserNonFatal(
      {
        userId: driver.userId,
        targetRole: 'driver',
        type: 'kycRejected',
        category: 'alerts',
        titleEn: 'KYC Verification Needs Attention',
        titleMr: 'केवायसी पडताळणी नाकारली आहे',
        bodyEn: `Your driver KYC verification was rejected: ${params.reason}`,
        bodyMr: `तुमची चालक केवायसी पडताळणी नाकारली आहे: ${params.reason}`,
      },
      `kyc_rejected:${driver.id}:${driver.rejectionReason ?? 'none'}`,
    );
    return driver;
  }

  public async suspendDriver(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason?: string;
    requestId?: string;
  }) {
    const cleanReason =
      params.reason?.trim() || 'Suspended by Administrator';
    const driver = await this.driverService.suspendDriverByAdmin({
      adminAuth: params.adminAuth,
      driverId: params.driverId,
      reason: cleanReason,
      requestId: params.requestId,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'driver_suspended',
      targetType: 'driver',
      targetId: driver.id,
      details: cleanReason,
      requestId: params.requestId,
    });
    await this.notifyUserNonFatal(
      {
        userId: driver.userId,
        targetRole: 'driver',
        type: 'systemAlert',
        category: 'alerts',
        titleEn: 'Driver Account Suspended',
        titleMr: 'चालक खाते निलंबित केले आहे',
        bodyEn: `Your driver account has been suspended: ${cleanReason}`,
        bodyMr: `तुमचे चालक खाते निलंबित केले आहे: ${cleanReason}`,
      },
      `driver_suspended:${driver.id}:${Date.now()}`,
    );
    return driver;
  }

  public async reactivateDriver(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason?: string;
    requestId?: string;
  }) {
    const driver = await this.driverService.reactivateDriverByAdmin(params);
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'driver_reactivated',
      targetType: 'driver',
      targetId: driver.id,
      details: params.reason?.trim() || undefined,
      requestId: params.requestId,
    });
    return driver;
  }

  public async updateDriverAvailability(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    availability: DriverAvailability;
    requestId?: string;
  }) {
    const driver = await this.driverService.updateDriverAvailabilityByAdmin({
      adminAuth: params.adminAuth,
      driverId: params.driverId,
      availability: params.availability,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'driver_availability_updated',
      targetType: 'driver',
      targetId: driver.id,
      details: `availability=${params.availability}`,
      requestId: params.requestId,
    });
    return driver;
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
    return this.adminRepo.listRides(params);
  }

  public async getRideDetails(rideId: string): Promise<AdminRideDetailsDto> {
    const details = await this.adminRepo.getRideDetails(rideId);
    if (!details) {
      throw new AppError('Ride not found.', 404, 'RIDE_NOT_FOUND');
    }
    return details;
  }

  public async moderateRideReview(params: {
    adminAuth: AuthenticatedRequestContext;
    rideId: string;
    status: ReviewModerationStatus;
    note?: string;
    requestId?: string;
  }): Promise<AdminPanelRideDto> {
    const updated = await this.adminRepo.moderateRideReview({
      rideId: params.rideId,
      status: params.status,
      note: params.note,
      adminUserId: params.adminAuth.userId,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'ride_review_moderated',
      targetType: 'ride',
      targetId: updated.id,
      details: `moderation=${params.status}`,
      requestId: params.requestId,
    });
    return updated;
  }

  public async listComplaints(params: {
    page: number;
    limit: number;
    status: 'all' | ComplaintStatus;
    userRole: 'all' | 'customer' | 'driver' | 'admin';
    search?: string;
  }): Promise<AdminComplaintDto[]> {
    return this.adminRepo.listComplaints(params);
  }

  public async getComplaintById(complaintId: string): Promise<AdminComplaintDto> {
    const c = await this.adminRepo.findComplaintById(complaintId);
    if (!c) {
      throw new AppError('Support complaint not found.', 404, 'COMPLAINT_NOT_FOUND');
    }
    return c;
  }

  public async updateComplaint(params: {
    adminAuth: AuthenticatedRequestContext;
    complaintId: string;
    status: ComplaintStatus;
    adminNotes?: string;
    requestId?: string;
  }): Promise<AdminComplaintDto> {
    const updated = await this.adminRepo.updateComplaint({
      complaintId: params.complaintId,
      status: params.status,
      adminNotes: params.adminNotes,
      adminUserId: params.adminAuth.userId,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'complaint_updated',
      targetType: 'complaint',
      targetId: updated.id,
      details: `status=${params.status}`,
      requestId: params.requestId,
    });
    if (updated.userRole === 'customer' || updated.userRole === 'driver') {
      await this.notifyUserNonFatal(
        {
          userId: updated.userId,
          targetRole: updated.userRole,
          type: 'supportUpdate',
          category: 'alerts',
          titleEn: 'Support Ticket Updated',
          titleMr: 'तक्रार स्थिती अद्यतनित केली',
          bodyEn: `Your complaint (${updated.category}) status is now ${updated.status}.`,
          bodyMr: `तुमच्या तक्रारीची (${updated.category}) स्थिती आता ${updated.status} आहे.`,
          rideId: updated.rideId,
        },
        `complaint_upd:${updated.id}:${updated.status}`,
      );
    }
    return updated;
  }

  public async listNotifications(): Promise<AdminNotificationDto[]> {
    return this.adminRepo.listNotifications();
  }

  public async markNotificationRead(params: {
    adminAuth: AuthenticatedRequestContext;
    notificationId: string;
    requestId?: string;
  }): Promise<void> {
    await this.adminRepo.markNotificationRead(
      params.notificationId,
      params.adminAuth.userId,
    );
  }

  public async markAllNotificationsRead(params: {
    adminAuth: AuthenticatedRequestContext;
  }): Promise<void> {
    await this.adminRepo.markAllNotificationsRead(params.adminAuth.userId);
  }

  public async getAppUpdateConfig(): Promise<AdminAppUpdateConfigDto | null> {
    return this.adminRepo.getAppUpdateConfig();
  }

  public async saveAppUpdateConfig(params: {
    adminAuth: AuthenticatedRequestContext;
    latestVersionName: string;
    latestVersionCode: number;
    minSupportedVersionCode: number;
    updateType: 'mandatory' | 'optional';
    title: string;
    description: string;
    releaseNotes: string;
    enabled: boolean;
    requestId?: string;
  }): Promise<AdminAppUpdateConfigDto> {
    const saved = await this.adminRepo.saveAppUpdateConfig({
      latestVersionName: params.latestVersionName,
      latestVersionCode: params.latestVersionCode,
      minSupportedVersionCode: params.minSupportedVersionCode,
      updateType: params.updateType,
      title: params.title,
      description: params.description,
      releaseNotes: params.releaseNotes,
      enabled: params.enabled,
      adminUserId: params.adminAuth.userId,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'app_update_config_saved',
      targetType: 'app_update',
      targetId: 'global',
      details: `version=${saved.latestVersionName} (${saved.latestVersionCode}), type=${saved.updateType}, enabled=${saved.enabled}`,
      requestId: params.requestId,
    });
    return saved;
  }

  public async listPushNotifications(): Promise<AdminPushNotificationDto[]> {
    return this.adminRepo.listPushNotifications();
  }

  public async createPushNotification(params: {
    adminAuth: AuthenticatedRequestContext;
    title: string;
    message: string;
    notificationType: AdminPushNotificationDto['notificationType'];
    targetAudience: AdminPushNotificationDto['targetAudience'];
    specificUserQuery?: string;
    deepLink?: string;
    scheduleMode: 'send_now' | 'schedule';
    scheduledFor?: string;
    status: 'draft' | 'scheduled' | 'sending' | 'published_preview';
    requestId?: string;
  }): Promise<AdminPushNotificationDto> {
    if (params.scheduleMode === 'send_now' || params.status === 'published_preview') {
      if (!this.pushService || !this.pushService.isFcmConfigured()) {
        throw new AppError(
          'Live push notification delivery (Firebase Cloud Messaging Admin SDK) is not configured yet. Save as draft or schedule after FCM integration.',
          503,
          'PUSH_GATEWAY_NOT_CONFIGURED',
        );
      }

      if (
        params.targetAudience === 'specific_user' &&
        (!params.specificUserQuery || params.specificUserQuery.trim().length === 0)
      ) {
        throw new AppError(
          'specificUserQuery is required when targetAudience is specific_user.',
          400,
          'VALIDATION_ERROR',
        );
      }

      const saved = await this.adminRepo.savePushNotification({
        title: params.title,
        message: params.message,
        notificationType: params.notificationType,
        targetAudience: params.targetAudience,
        specificUserQuery: params.specificUserQuery,
        deepLink: params.deepLink,
        scheduleMode: 'send_now',
        scheduledFor: params.scheduledFor,
        status: 'draft',
        adminUserId: params.adminAuth.userId,
      });

      const outcome = await this.pushService.dispatchAdminCampaign({
        campaignId: saved.id,
        title: params.title,
        message: params.message,
        notificationType: params.notificationType,
        targetAudience: params.targetAudience,
        specificUserQuery: params.specificUserQuery,
        deepLink: params.deepLink,
      });

      await this.adminRepo.recordAuditLog({
        adminUserId: params.adminAuth.userId,
        action: 'push_notification_dispatched',
        targetType: 'notification',
        targetId: saved.id,
        details: `status=${outcome.status}, audience=${params.targetAudience}, success=${outcome.deliverySummary.successCount}, failures=${outcome.deliverySummary.failureCount}`,
        requestId: params.requestId,
      });

      return {
        ...saved,
        status: outcome.status,
        deliverySummary: outcome.deliverySummary,
        ...(outcome.sentAt ? { sentAt: outcome.sentAt } : {}),
        ...(outcome.lastError ? { lastError: outcome.lastError } : {}),
      };
    }

    const persistedStatus: 'draft' | 'scheduled' =
      params.status === 'scheduled' ? 'scheduled' : 'draft';
    const created = await this.adminRepo.savePushNotification({
      title: params.title,
      message: params.message,
      notificationType: params.notificationType,
      targetAudience: params.targetAudience,
      specificUserQuery: params.specificUserQuery,
      deepLink: params.deepLink,
      scheduleMode: params.scheduleMode,
      scheduledFor: params.scheduledFor,
      status: persistedStatus,
      adminUserId: params.adminAuth.userId,
    });
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'push_notification_saved',
      targetType: 'notification',
      targetId: created.id,
      details: `status=${created.status}, audience=${created.targetAudience}`,
      requestId: params.requestId,
    });
    return created;
  }

  public async deletePushNotification(params: {
    adminAuth: AuthenticatedRequestContext;
    id: string;
    requestId?: string;
  }): Promise<void> {
    const deleted = await this.adminRepo.deletePushNotification(params.id);
    if (!deleted) {
      throw new AppError(
        'Push notification record not found.',
        404,
        'NOTIFICATION_NOT_FOUND',
      );
    }
    await this.adminRepo.recordAuditLog({
      adminUserId: params.adminAuth.userId,
      action: 'push_notification_deleted',
      targetType: 'notification',
      targetId: params.id,
      requestId: params.requestId,
    });
  }

  public async listBackups(): Promise<BackupRecordDto[]> {
    if (this.backupService?.isConfigured()) {
      return this.backupService.listBackups();
    }
    return this.adminRepo.listBackups();
  }

  public async getBackupDetails(backupId: string): Promise<BackupRecordDto> {
    if (this.backupService?.isConfigured()) {
      return this.backupService.getBackupDetails(backupId);
    }
    const all = await this.adminRepo.listBackups();
    const match = all.find((b) => b.id === backupId);
    if (!match) {
      throw new AppError('Backup record not found.', 404, 'BACKUP_NOT_FOUND');
    }
    return match;
  }

  public async getBackupSchedule(): Promise<BackupScheduleConfigDto> {
    if (this.backupService) {
      return this.backupService.getBackupSchedule();
    }
    return {
      enabled: false,
      cronExpression: '0 2 * * *',
      timezone: 'Asia/Kolkata',
    };
  }

  public async listBackupAuditLogs(): Promise<BackupAuditLogDto[]> {
    if (this.backupService?.isConfigured()) {
      return this.backupService.listBackupAuditLogs();
    }
    return this.adminRepo.listBackupAuditLogs();
  }

  public async triggerManualBackup(params: {
    adminAuth: AuthenticatedRequestContext;
    source?: BackupSource;
    idempotencyKey?: string;
  }): Promise<BackupRecordDto> {
    if (!this.backupService?.isConfigured()) {
      this.failUnsupportedBackupExecution('create');
    }
    return this.backupService.triggerManualBackup(params);
  }

  public async verifyBackup(params: {
    adminAuth: AuthenticatedRequestContext;
    backupId: string;
  }): Promise<BackupRecordDto> {
    if (!this.backupService?.isConfigured()) {
      this.failUnsupportedBackupExecution('create');
    }
    const { job } = await this.backupService.verifyBackupIntegrity(params);
    return this.backupService.getBackupDetails(job.id);
  }

  public async downloadBackup(params: {
    adminAuth: AuthenticatedRequestContext;
    backupId: string;
  }): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    if (!this.backupService?.isConfigured()) {
      this.failUnsupportedBackupExecution('download');
    }
    return this.backupService.getAuthorizedDownloadUrl(params);
  }

  public async restoreBackup(params: {
    adminAuth: AuthenticatedRequestContext;
    backupId: string;
    confirmationPhrase: string;
    dryRun?: boolean;
    confirmDestructive?: boolean;
  }) {
    if (!this.backupService?.isConfigured()) {
      this.failUnsupportedBackupExecution('restore');
    }
    return this.backupService.restoreBackup(params);
  }

  public failUnsupportedBackupExecution(operation: 'create' | 'download' | 'restore'): never {
    throw new AppError(
      `Automated backup ${operation} is unavailable because encrypted backup snapshot tooling (R2 backup bucket + BACKUP_ENCRYPTION_KEY + BACKUP_ENABLED=true) is not configured in this environment.`,
      503,
      'BACKUP_SYSTEM_NOT_CONFIGURED',
    );
  }

  public async exportReports(params: {
    type:
      | 'customers'
      | 'drivers'
      | 'rides'
      | 'payments'
      | 'complaints'
      | 'notifications'
      | 'settings';
    startDate?: string;
    endDate?: string;
  }): Promise<Array<Record<string, unknown>>> {
    const inRange = (iso?: string): boolean => {
      if (!iso) return true;
      const d = iso.slice(0, 10);
      if (params.startDate && d < params.startDate) return false;
      if (params.endDate && d > params.endDate) return false;
      return true;
    };

    let rows: Array<Record<string, unknown>> = [];
    switch (params.type) {
      case 'customers': {
        const customers = await this.adminRepo.listCustomers({
          page: 1,
          limit: 200,
          status: 'all',
        });
        rows = customers
          .filter((c) => inRange(c.createdAt))
          .map((c) => ({
            'Customer ID': c.id,
            'Full Name': c.name,
            'Mobile Number': `+91 ${c.phone}`,
            'Preferred Language': c.language === 'mr' ? 'Marathi' : 'English',
            'Account Status': c.isSuspended ? 'Suspended' : 'Active',
            'Total Rides': c.totalRides,
            'Registered Date': c.createdAt,
          }));
        break;
      }
      case 'drivers': {
        const drivers = await this.driverService.listDriversForAdminPanel();
        rows = drivers
          .filter((d) => inRange(d.createdAt))
          .map((d) => ({
            'Driver ID': d.id,
            'Full Name': d.name,
            'Mobile Number': `+91 ${d.phone}`,
            'Vehicle Number': d.autoNumber,
            'UPI ID': d.upiId || 'Not Provided',
            'Verification Status': d.verificationStatus.toUpperCase(),
            'Availability': d.availability.toUpperCase(),
            'Rating': d.rating,
            'Total Rides': d.totalRides,
            'Direct Earnings (INR)': d.totalEarnings,
            'Document Consent Signed': d.documents.documentConsentGiven ? 'Yes' : 'No',
            'Registered Date': d.createdAt,
          }));
        break;
      }
      case 'rides': {
        const rides = await this.adminRepo.listRides({
          page: 1,
          limit: 200,
          rated: 'all',
          fromDate: params.startDate,
          toDate: params.endDate,
        });
        rows = rides.map((r) => ({
          'Ride ID': r.rideCode || r.id,
          'Customer Name': r.customerName,
          'Driver Name': r.driverName || 'Unassigned',
          'Vehicle Number': r.autoNumber || '-',
          'Pickup Location': r.pickup.placeName,
          'Destination': r.destination.placeName,
          'Passengers': r.passengerCount,
          'Agreed Fare (INR)': r.finalFare ?? r.suggestedFare,
          'Payment Method': r.paymentMethod === 'cash' ? 'Cash' : 'Online UPI',
          'Payment Status': r.paymentStatus,
          'Ride Status': r.status,
          'Created At': r.createdAt,
          'Completed At': r.completedAt || '-',
          'Cancellation Reason': r.cancellationReason || r.cancelReason || '-',
        }));
        break;
      }
      case 'payments': {
        const rides = await this.adminRepo.listRides({
          page: 1,
          limit: 200,
          rated: 'all',
          fromDate: params.startDate,
          toDate: params.endDate,
        });
        rows = rides.map((r) => ({
          'Payment ID': `PAY-${r.rideCode || r.id}`,
          'Ride ID': r.rideCode || r.id,
          'Customer': r.customerName,
          'Driver': r.driverName || 'Unassigned',
          'Method': r.paymentMethod === 'cash' ? 'Cash (Direct)' : 'Online UPI',
          'Fare Amount (INR)': r.finalFare ?? r.suggestedFare,
          'Platform Fee (INR)': 0,
          'Status': r.paymentStatus,
          'Date': r.createdAt,
        }));
        break;
      }
      case 'complaints': {
        const complaints = await this.adminRepo.listComplaints({
          page: 1,
          limit: 200,
          status: 'all',
          userRole: 'all',
        });
        rows = complaints
          .filter((c) => inRange(c.createdAt))
          .map((c) => ({
            'Ticket ID': c.id,
            'User Name': c.userName,
            'User Role': c.userRole,
            'Ride ID': c.rideId || '-',
            'Category': c.category,
            'Description': c.description,
            'Status': c.status,
            'Admin Notes': c.adminNotes || '-',
            'Created At': c.createdAt,
          }));
        break;
      }
      case 'notifications': {
        const notifications = await this.adminRepo.listNotifications();
        rows = notifications
          .filter((n) => inRange(n.timestamp))
          .map((n) => ({
            'Notification ID': n.id,
            'Category': n.type,
            'Title': n.title,
            'Message': n.message,
            'Timestamp': n.timestamp,
            'Read Status': n.isRead ? 'Read' : 'Unread',
          }));
        break;
      }
      case 'settings': {
        const updateConfig = await this.adminRepo.getAppUpdateConfig();
        rows = [
          {
            'Setting Key': 'commission_model',
            'Value': '0% Platform Commission (Direct Customer-to-Driver Fare)',
            'Scope': 'Platform Global',
          },
          {
            'Setting Key': 'supported_languages',
            'Value': 'English (en), Marathi (mr)',
            'Scope': 'Mobile & Web',
          },
          {
            'Setting Key': 'service_region',
            'Value': 'Dharashiv (Osmanabad), Maharashtra',
            'Scope': 'Geofence / H3',
          },
          ...(updateConfig
            ? [
                {
                  'Setting Key': 'app_update_policy',
                  'Value': `${updateConfig.latestVersionName} (code ${updateConfig.latestVersionCode}, min ${updateConfig.minSupportedVersionCode}, ${updateConfig.updateType})`,
                  'Scope': 'Mobile Release',
                },
              ]
            : []),
        ];
        break;
      }
    }

    return sanitizeExportRows(rows);
  }
}

