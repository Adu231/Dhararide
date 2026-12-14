import { type Router } from 'express';
import { type Logger } from '../../logs/logger';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { type BackupService } from '../backup/backup.service';
import { type DriverService } from '../drivers/driver.service';
import { type PushNotificationService } from '../notifications/pushNotification.service';
import { AdminController } from './admin.controller';
import { type AdminRepository } from './admin.repository';
import { createAdminPanelRouter } from './admin.routes';
import {
  AdminService,
  type AdminUserNotificationRecorder,
  type SessionRevocationHook,
} from './admin.service';

export interface AdminPanelModule {
  adminService: AdminService;
  adminRouter: Router;
}

export function createAdminPanelModule(options: {
  adminRepo: AdminRepository;
  driverService: DriverService;
  authMiddleware: AuthMiddlewareHandlers;
  logger: Logger;
  onSessionRevoked?: SessionRevocationHook;
  pushService?: PushNotificationService;
  userNotificationRecorder?: AdminUserNotificationRecorder;
  backupService?: BackupService;
}): AdminPanelModule {
  const adminService = new AdminService({
    adminRepo: options.adminRepo,
    driverService: options.driverService,
    logger: options.logger,
    onSessionRevoked: options.onSessionRevoked,
    pushService: options.pushService,
    userNotificationRecorder: options.userNotificationRecorder,
    backupService: options.backupService,
  });

  const controller = new AdminController(adminService);

  return {
    adminService,
    adminRouter: createAdminPanelRouter(controller, options.authMiddleware),
  };
}

