import { type Router } from 'express';
import { type Logger } from '../../logs/logger';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { type DriverService } from '../drivers/driver.service';
import { AdminController } from './admin.controller';
import { type AdminRepository } from './admin.repository';
import { createAdminPanelRouter } from './admin.routes';
import { AdminService, type SessionRevocationHook } from './admin.service';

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
}): AdminPanelModule {
  const adminService = new AdminService({
    adminRepo: options.adminRepo,
    driverService: options.driverService,
    logger: options.logger,
    onSessionRevoked: options.onSessionRevoked,
  });

  const controller = new AdminController(adminService);

  return {
    adminService,
    adminRouter: createAdminPanelRouter(controller, options.authMiddleware),
  };
}

