import { Router } from 'express';
import { type AuthMiddlewareHandlers } from '../../middleware/authMiddleware';
import { validateBody } from '../../middleware/validateRequest';
import { adminRejectDriverBodySchema } from '../drivers/driver.validators';
import { type AdminController } from './admin.controller';
import {
  adminAppUpdatePutBodySchema,
  adminCreatePushNotificationBodySchema,
  adminCustomerSuspensionBodySchema,
  adminDriverAvailabilityBodySchema,
  adminDriverReactivateBodySchema,
  adminDriverSuspendCompatBodySchema,
  adminManualBackupBodySchema,
  adminModerateReviewBodySchema,
  adminRestoreBackupBodySchema,
  adminUpdateComplaintBodySchema,
} from './admin.validators';

export function createAdminPanelRouter(
  controller: AdminController,
  middleware: AuthMiddlewareHandlers,
): Router {
  const router = Router();

  router.use(
    middleware.requireAuth,
    middleware.requireRole('admin'),
    middleware.requireAdminTwoFactor,
  );

  // Dashboard
  router.get('/dashboard/stats', controller.getDashboardStats);
  router.get('/dashboard/alerts', controller.getOperationalAlerts);

  // Customers
  router.get('/customers', controller.listCustomers);
  router.get('/customers/:userId', controller.getCustomerDetails);
  router.get('/customers/:userId/rides', controller.getCustomerRides);
  router.patch(
    '/customers/:userId/toggle-suspension',
    middleware.requireRecentStepUp,
    validateBody(adminCustomerSuspensionBodySchema),
    controller.toggleCustomerSuspension,
  );

  // Drivers & KYC compatibility routes
  router.get('/drivers', controller.listDrivers);
  router.get('/drivers/:driverId', controller.getDriverDetails);
  router.get(
    '/drivers/:driverId/documents/sign',
    middleware.requireRecentStepUp,
    controller.signDriverDocumentByKey,
  );
  router.get(
    '/drivers/:driverId/kyc/documents/:documentType',
    middleware.requireRecentStepUp,
    controller.signDriverDocumentByType,
  );
  router.post(
    '/drivers/:driverId/approve',
    middleware.requireRecentStepUp,
    controller.approveDriver,
  );
  router.post(
    '/drivers/:driverId/reject',
    middleware.requireRecentStepUp,
    validateBody(adminRejectDriverBodySchema),
    controller.rejectDriver,
  );
  router.patch(
    '/drivers/:driverId/suspend',
    middleware.requireRecentStepUp,
    validateBody(adminDriverSuspendCompatBodySchema),
    controller.suspendDriver,
  );
  router.post(
    '/drivers/:driverId/suspend',
    middleware.requireRecentStepUp,
    validateBody(adminDriverSuspendCompatBodySchema),
    controller.suspendDriver,
  );
  router.patch(
    '/drivers/:driverId/reactivate',
    middleware.requireRecentStepUp,
    validateBody(adminDriverReactivateBodySchema),
    controller.reactivateDriver,
  );
  router.post(
    '/drivers/:driverId/reactivate',
    middleware.requireRecentStepUp,
    validateBody(adminDriverReactivateBodySchema),
    controller.reactivateDriver,
  );
  router.patch(
    '/drivers/:driverId/availability',
    middleware.requireRecentStepUp,
    validateBody(adminDriverAvailabilityBodySchema),
    controller.updateDriverAvailability,
  );

  // Rides & Review Moderation
  router.get('/rides', controller.listRides);
  router.get('/rides/:rideId', controller.getRideDetails);
  router.patch(
    '/rides/:rideId/review-moderation',
    validateBody(adminModerateReviewBodySchema),
    controller.moderateRideReview,
  );

  // Support & Complaints
  router.get('/complaints', controller.listComplaints);
  router.get('/complaints/:complaintId', controller.getComplaintDetails);
  router.patch(
    '/complaints/:complaintId',
    validateBody(adminUpdateComplaintBodySchema),
    controller.updateComplaint,
  );

  // Operational Alerts / Notifications
  router.get('/notifications', controller.listNotifications);
  router.patch(
    '/notifications/read-all',
    controller.markAllNotificationsRead,
  );
  router.patch(
    '/notifications/:notificationId/read',
    controller.markNotificationRead,
  );

  // App Update Management
  router.get('/app-update', controller.getAppUpdateConfig);
  router.put(
    '/app-update',
    middleware.requireRecentStepUp,
    validateBody(adminAppUpdatePutBodySchema),
    controller.saveAppUpdateConfig,
  );

  // Push Notification Campaigns (Draft / Scheduled persistence; live send fail-closed)
  router.get('/push-notifications', controller.listPushNotifications);
  router.post(
    '/push-notifications',
    validateBody(adminCreatePushNotificationBodySchema),
    controller.createPushNotification,
  );
  router.delete('/push-notifications/:id', controller.deletePushNotification);

  // Reports Export & Encrypted Backup / Safe Restore
  router.get('/reports/export', controller.exportReports);
  router.get('/backups', controller.listBackups);
  router.get('/backups/schedule', controller.getBackupSchedule);
  router.get('/backups/audit-logs', controller.listBackupAuditLogs);
  router.get('/backups/:backupId', controller.getBackupDetails);
  router.post(
    '/backups/manual',
    middleware.requireRecentStepUp,
    validateBody(adminManualBackupBodySchema),
    controller.triggerManualBackup,
  );
  router.post(
    '/backups/:backupId/verify',
    middleware.requireRecentStepUp,
    controller.verifyBackup,
  );
  router.get(
    '/backups/:backupId/download',
    middleware.requireRecentStepUp,
    controller.downloadBackup,
  );
  router.post(
    '/backups/:backupId/restore',
    middleware.requireRecentStepUp,
    validateBody(adminRestoreBackupBodySchema),
    controller.restoreBackup,
  );

  return router;
}

