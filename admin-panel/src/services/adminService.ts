import {
  AdminNotification,
  AdminPushNotificationRecord,
  AppUpdateConfig,
  BackupAuditLog,
  BackupRecord,
  BackupScheduleConfig,
  ComplaintModel,
  ComplaintStatus,
  DashboardStats,
  DriverModel,
  ReportEntityType,
  ReviewModerationStatus,
  RideModel,
  UserModel,
} from '../types/dharride';
import {
  ApiError,
  apiRequest,
  isDevelopmentMode,
  isLiveBackendConfigured,
  isProductionBuild,
  resetUnauthorizedGuard,
  setInMemoryToken,
} from './apiClient';
import {
  DEFAULT_APP_UPDATE_PREVIEW,
  loadLocalAppUpdateConfig,
  resetLocalAppUpdateConfig,
  saveLocalAppUpdateConfig,
} from './appUpdateStorage';
import { mockStore } from './mockAdapter';
import {
  addLocalPushNotification,
  deleteLocalPushNotification,
  loadLocalPushNotifications,
} from './pushNotificationStorage';
import { sanitizeSpreadsheetRows } from '../utils/excelExport';

export interface AdminLoginResponse {
  admin: UserModel;
  token?: string;
}

export interface TwoFactorChallengeResponse {
  challengeToken: string;
  maskedPhone: string;
  otpExpiresInSeconds: number;
  maxAttempts: number;
  mode: 'live_backend' | 'development_demo';
}

function assertDevFallbackAllowed(operation: string): void {
  if (isProductionBuild()) {
    throw new ApiError(
      `${operation} requires a live backend API in production (VITE_API_BASE_URL is not configured).`,
      503,
      'BACKEND_UNCONFIGURED'
    );
  }
}

export const adminService = {
  async login(phoneOrEmail: string, credential: string): Promise<AdminLoginResponse> {
    if (isLiveBackendConfigured()) {
      const res = await apiRequest<AdminLoginResponse>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: phoneOrEmail, credential }),
      });
      if (!res.admin || res.admin.role !== 'admin' || res.admin.isSuspended) {
        setInMemoryToken(null);
        throw new Error('Access denied: Admin privileges required.');
      }
      resetUnauthorizedGuard();
      if (res.token) setInMemoryToken(res.token);
      return res;
    }

    if (!isDevelopmentMode()) {
      throw new Error(
        'Live backend API is required for Admin authentication in production.'
      );
    }

    // Transparent Dev-Only Mode verification against local MockAdapterStore
    await new Promise((r) => setTimeout(r, 350));
    const clean = phoneOrEmail.trim().toLowerCase();
    const admin = mockStore.users.find(
      (u) => u.role === 'admin' && (u.phone === clean || u.email?.toLowerCase() === clean)
    );
    if (!admin || credential.trim().length < 4) {
      throw new Error('Invalid Admin credentials.');
    }
    const token = `demo_admin_session_${Date.now()}`;
    setInMemoryToken(token);
    return { admin, token };
  },

  /**
   * Step 1 of mandatory 2FA Admin login: verify identifier & password and
   * request an SMS OTP challenge from the backend.
   */
  async requestLoginChallenge(
    phoneOrEmail: string,
    password: string
  ): Promise<TwoFactorChallengeResponse> {
    if (isLiveBackendConfigured()) {
      return apiRequest<TwoFactorChallengeResponse>('/api/admin/auth/login-step1', {
        method: 'POST',
        body: JSON.stringify({ identifier: phoneOrEmail, password }),
      });
    }

    if (!isDevelopmentMode()) {
      throw new Error(
        'Live backend API is required for Admin 2FA login in production.'
      );
    }

    await new Promise((r) => setTimeout(r, 300));
    const clean = phoneOrEmail.trim().toLowerCase();
    const admin = mockStore.users.find(
      (u) => u.role === 'admin' && (u.phone === clean || u.email?.toLowerCase() === clean)
    );
    if (!admin || password.trim().length < 4) {
      throw new Error('Invalid Admin credentials.');
    }
    const maskedPhone = `+91 ${admin.phone.slice(0, 2)}••••${admin.phone.slice(-4)}`;
    return {
      challengeToken: `dev_challenge_${Date.now()}`,
      maskedPhone,
      otpExpiresInSeconds: 300,
      maxAttempts: 3,
      mode: 'development_demo',
    };
  },

  /**
   * Step 2 of mandatory 2FA Admin login: verify SMS OTP on the backend.
   * Never generates or validates fake OTPs in frontend code.
   */
  async verifyLoginOtp(
    challengeToken: string,
    otp: string
  ): Promise<AdminLoginResponse> {
    if (!isLiveBackendConfigured()) {
      throw new Error(
        'SMS OTP verification requires a live backend and SMS gateway. No fake OTP verification is performed in frontend mode.'
      );
    }
    const res = await apiRequest<AdminLoginResponse>('/api/admin/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, otp }),
    });
    if (!res.admin || res.admin.role !== 'admin' || res.admin.isSuspended) {
      setInMemoryToken(null);
      throw new Error('Access denied: Admin privileges required.');
    }
    resetUnauthorizedGuard();
    if (res.token) setInMemoryToken(res.token);
    return res;
  },

  /**
   * Resend SMS OTP for an active 2FA login challenge.
   */
  async resendLoginOtp(challengeToken: string): Promise<void> {
    if (!isLiveBackendConfigured()) {
      throw new Error(
        'Resending SMS OTP requires backend and SMS gateway integration.'
      );
    }
    await apiRequest('/api/admin/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeToken }),
    });
  },

  /**
   * Development-only preview helper when no backend is configured.
   */
  async completeDevelopmentDemoLogin(
    phoneOrEmail: string
  ): Promise<AdminLoginResponse> {
    if (!isDevelopmentMode() || isLiveBackendConfigured()) {
      throw new Error(
        'Development demo login is strictly disabled in production or when live backend is active.'
      );
    }
    const clean = phoneOrEmail.trim().toLowerCase();
    const admin = mockStore.users.find(
      (u) => u.role === 'admin' && (u.phone === clean || u.email?.toLowerCase() === clean)
    );
    if (!admin) {
      throw new Error('Admin account not found in development store.');
    }
    const token = `demo_admin_session_${Date.now()}`;
    resetUnauthorizedGuard();
    setInMemoryToken(token);
    return { admin, token };
  },

  async verifySession(signal?: AbortSignal): Promise<UserModel | null> {
    if (isLiveBackendConfigured()) {
      try {
        const res = await apiRequest<{ admin: UserModel }>('/api/admin/auth/me', {
          skipUnauthorizedRedirect: true,
          signal,
        });
        if (!res.admin || res.admin.role !== 'admin' || res.admin.isSuspended) {
          setInMemoryToken(null);
          return null;
        }
        resetUnauthorizedGuard();
        return res.admin;
      } catch {
        // Keep in-memory token untouched on intentional abort/timeout/network failure;
        // 401 on protected /me already clears inMemoryToken centrally in apiClient.
        return null;
      }
    }
    return null;
  },

  async logout(): Promise<void> {
    try {
      if (isLiveBackendConfigured()) {
        await apiRequest('/api/admin/auth/logout', {
          method: 'POST',
          skipUnauthorizedRedirect: true,
        });
      }
    } catch {
      // proceed to clear local memory state
    } finally {
      setInMemoryToken(null);
    }
  },

  async getDashboardStats(): Promise<DashboardStats> {
    if (isLiveBackendConfigured()) {
      return apiRequest<DashboardStats>('/api/admin/dashboard/stats');
    }
    assertDevFallbackAllowed('Dashboard statistics');

    const customers = mockStore.users.filter((u) => u.role === 'customer');
    const drivers = mockStore.drivers;
    const rides = mockStore.rides;

    const completed = rides.filter((r) => r.status === 'rideCompleted');
    const active = rides.filter((r) =>
      ['searching', 'driverAccepted', 'driverArriving', 'driverArrived', 'rideStarted'].includes(r.status)
    );
    const cancelled = rides.filter((r) => r.status === 'cancelled');

    return {
      totalCustomers: customers.length,
      totalDrivers: drivers.length,
      pendingDrivers: drivers.filter((d) => d.verificationStatus === 'pending').length,
      approvedDrivers: drivers.filter((d) => d.verificationStatus === 'approved').length,
      rejectedDrivers: drivers.filter((d) => d.verificationStatus === 'rejected').length,
      totalRides: rides.length,
      activeRides: active.length,
      completedRides: completed.length,
      cancelledRides: cancelled.length,
      totalDriverFareVolume: completed.reduce((acc, r) => acc + (r.finalFare ?? r.suggestedFare), 0),
    };
  },

  async getCustomers(): Promise<UserModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<UserModel[]>('/api/admin/customers');
    }
    assertDevFallbackAllowed('Customer listing');
    return mockStore.users.filter((u) => u.role === 'customer');
  },

  async toggleCustomerSuspension(userId: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/customers/${userId}/toggle-suspension`, { method: 'PATCH' });
      return;
    }
    assertDevFallbackAllowed('Customer suspension');
    mockStore.toggleCustomerSuspension(userId);
  },

  async getDrivers(): Promise<DriverModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<DriverModel[]>('/api/admin/drivers');
    }
    assertDevFallbackAllowed('Driver listing');
    return [...mockStore.drivers];
  },

  async getDriverDocumentUrl(driverId: string, docKey: string): Promise<string> {
    if (isLiveBackendConfigured()) {
      const res = await apiRequest<{ signedUrl: string }>(
        `/api/admin/drivers/${driverId}/documents/sign?key=${encodeURIComponent(docKey)}`
      );
      return res.signedUrl;
    }
    assertDevFallbackAllowed('Driver KYC document signing');
    const driver = mockStore.drivers.find((d) => d.id === driverId);
    const docs = driver?.documents;
    if (docs) {
      for (const item of Object.values(docs)) {
        if (item && typeof item === 'object' && 'secureStorageKey' in item && item.secureStorageKey === docKey) {
          return item.signedPreviewUrl || '';
        }
      }
    }
    return '';
  },

  async approveDriver(driverId: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/drivers/${driverId}/approve`, { method: 'POST' });
      return;
    }
    assertDevFallbackAllowed('Driver approval');
    mockStore.approveDriver(driverId);
  },

  async rejectDriver(driverId: string, reason: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/drivers/${driverId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      return;
    }
    assertDevFallbackAllowed('Driver rejection');
    mockStore.rejectDriver(driverId, reason);
  },

  async setDriverSuspension(driverId: string, suspend: boolean): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/drivers/${driverId}/${suspend ? 'suspend' : 'reactivate'}`, {
        method: 'PATCH',
      });
      return;
    }
    assertDevFallbackAllowed('Driver suspension');
    mockStore.setDriverSuspension(driverId, suspend);
  },

  async getRides(): Promise<RideModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<RideModel[]>('/api/admin/rides');
    }
    assertDevFallbackAllowed('Ride listing');
    return [...mockStore.rides];
  },

  async moderateRideReview(
    rideId: string,
    status: ReviewModerationStatus,
    note?: string
  ): Promise<RideModel> {
    if (isLiveBackendConfigured()) {
      return apiRequest<RideModel>(`/api/admin/rides/${rideId}/review-moderation`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      });
    }
    assertDevFallbackAllowed('Review moderation');
    return mockStore.moderateRideReview(rideId, status, note);
  },

  async getComplaints(): Promise<ComplaintModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<ComplaintModel[]>('/api/admin/complaints');
    }
    assertDevFallbackAllowed('Complaint listing');
    return [...mockStore.complaints];
  },

  async updateComplaint(id: string, status: ComplaintStatus, adminNotes?: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/complaints/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNotes }),
      });
      return;
    }
    assertDevFallbackAllowed('Complaint update');
    mockStore.updateComplaint(id, status, adminNotes);
  },

  async getNotifications(signal?: AbortSignal): Promise<AdminNotification[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AdminNotification[]>('/api/admin/notifications', { signal });
    }
    assertDevFallbackAllowed('Admin notifications');
    return [...mockStore.notifications];
  },

  async markNotificationRead(id: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/notifications/${id}/read`, { method: 'PATCH' });
      return;
    }
    assertDevFallbackAllowed('Mark notification read');
    mockStore.markNotificationRead(id);
  },

  async markAllNotificationsRead(): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest('/api/admin/notifications/read-all', { method: 'PATCH' });
      return;
    }
    assertDevFallbackAllowed('Mark all notifications read');
    mockStore.markAllNotificationsRead();
  },

  // --- Excel Reports Export (Sanitized, No Sensitive PII/Tokens) ---
  async getReportRows(
    type: ReportEntityType,
    startDate?: string,
    endDate?: string
  ): Promise<Record<string, unknown>[]> {
    if (isLiveBackendConfigured()) {
      const params = new URLSearchParams({ type });
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const remoteRows = await apiRequest<Record<string, unknown>[]>(
        `/api/admin/reports/export?${params.toString()}`
      );
      return sanitizeSpreadsheetRows(remoteRows);
    }

    assertDevFallbackAllowed('Report export');

    const inDateRange = (dateStr?: string) => {
      if (!dateStr) return true;
      const d = dateStr.slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    let rows: Record<string, unknown>[];
    switch (type) {
      case 'customers':
        rows = mockStore.users
          .filter((u) => u.role === 'customer' && inDateRange(u.createdAt))
          .map((u) => ({
            'Customer ID': u.id,
            'Full Name': u.name,
            'Mobile Number': `+91 ${u.phone}`,
            'Preferred Language': u.language === 'mr' ? 'Marathi' : 'English',
            'Account Status': u.isSuspended ? 'Suspended' : 'Active',
            'Registered Date': u.createdAt,
          }));
        break;

      case 'drivers':
        rows = mockStore.drivers
          .filter((d) => inDateRange(d.createdAt))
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
            'Document Consent Signed': d.documents?.documentConsentGiven ? 'Yes' : 'No',
            'Registered Date': d.createdAt,
          }));
        break;

      case 'rides':
        rows = mockStore.rides
          .filter((r) => inDateRange(r.createdAt))
          .map((r) => ({
            'Ride ID': r.id,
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

      case 'payments':
        rows = mockStore.rides
          .filter((r) => inDateRange(r.createdAt))
          .map((r) => ({
            'Payment ID': `PAY-${r.id.replace('RIDE-', '')}`,
            'Ride ID': r.id,
            'Customer': r.customerName,
            'Driver': r.driverName || 'Unassigned',
            'Method': r.paymentMethod === 'cash' ? 'Cash (Direct)' : 'Online UPI',
            'Transaction ID': r.transactionId || '-',
            'Fare Amount (INR)': r.finalFare ?? r.suggestedFare,
            'Platform Fee (INR)': 0,
            'Status': r.paymentStatus,
            'Date': r.createdAt,
          }));
        break;

      case 'complaints':
        rows = mockStore.complaints
          .filter((c) => inDateRange(c.createdAt))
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

      case 'notifications':
        rows = mockStore.notifications.map((n) => ({
          'Notification ID': n.id,
          'Category': n.type,
          'Title': n.title,
          'Message': n.message,
          'Timestamp': n.timestamp,
          'Read Status': n.isRead ? 'Read' : 'Unread',
        }));
        break;

      case 'settings':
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
          {
            'Setting Key': 'daily_backup_schedule',
            'Value': '02:00 AM IST (0 2 * * * Asia/Kolkata)',
            'Scope': 'Backend Cron',
          },
        ];
        break;
    }

    return sanitizeSpreadsheetRows(rows);
  },

  // --- Full Database Backups & Controlled Restore (Requires Live Backend) ---
  async getBackups(): Promise<BackupRecord[]> {
    if (!isLiveBackendConfigured()) {
      return [];
    }
    return apiRequest<BackupRecord[]>('/api/admin/backups');
  },

  async getBackupSchedule(): Promise<BackupScheduleConfig | null> {
    if (!isLiveBackendConfigured()) {
      return null;
    }
    return apiRequest<BackupScheduleConfig>('/api/admin/backups/schedule');
  },

  async triggerManualBackup(): Promise<BackupRecord> {
    if (!isLiveBackendConfigured()) {
      throw new Error(
        'Cannot create database backup: No live backend server or MongoDB Atlas / external storage is configured (VITE_API_BASE_URL is empty).'
      );
    }
    return apiRequest<BackupRecord>('/api/admin/backups/manual', { method: 'POST' });
  },

  async getBackupDownloadUrl(backupId: string): Promise<string> {
    if (!isLiveBackendConfigured()) {
      throw new Error('Secure backup downloads require a live backend generating temporary signed URLs.');
    }
    const res = await apiRequest<{ signedUrl: string }>(`/api/admin/backups/${backupId}/download`);
    return res.signedUrl;
  },

  async restoreBackup(backupId: string, confirmationPhrase: string): Promise<{ safetyBackupId: string }> {
    if (!isLiveBackendConfigured()) {
      throw new Error('Database restore cannot run without a live backend server.');
    }
    return apiRequest<{ safetyBackupId: string }>(`/api/admin/backups/${backupId}/restore`, {
      method: 'POST',
      body: JSON.stringify({ confirmationPhrase }),
    });
  },

  async getBackupAuditLogs(): Promise<BackupAuditLog[]> {
    if (!isLiveBackendConfigured()) {
      return [];
    }
    return apiRequest<BackupAuditLog[]>('/api/admin/backups/audit-logs');
  },

  // --- Admin Push Notification Management ---
  async getPushNotifications(): Promise<AdminPushNotificationRecord[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AdminPushNotificationRecord[]>('/api/admin/push-notifications');
    }
    assertDevFallbackAllowed('Push notifications listing');
    return loadLocalPushNotifications();
  },

  async createPushNotification(
    record: AdminPushNotificationRecord
  ): Promise<AdminPushNotificationRecord[]> {
    if (isLiveBackendConfigured()) {
      await apiRequest<AdminPushNotificationRecord>('/api/admin/push-notifications', {
        method: 'POST',
        body: JSON.stringify(record),
      });
      return apiRequest<AdminPushNotificationRecord[]>('/api/admin/push-notifications');
    }
    assertDevFallbackAllowed('Create push notification');
    return addLocalPushNotification(record);
  },

  async deletePushNotification(id: string): Promise<AdminPushNotificationRecord[]> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/push-notifications/${id}`, { method: 'DELETE' });
      return apiRequest<AdminPushNotificationRecord[]>('/api/admin/push-notifications');
    }
    assertDevFallbackAllowed('Delete push notification');
    return deleteLocalPushNotification(id);
  },

  // --- App Update Management ---
  async getAppUpdateConfig(): Promise<AppUpdateConfig | null> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AppUpdateConfig | null>('/api/admin/app-update');
    }
    assertDevFallbackAllowed('App update config fetch');
    return loadLocalAppUpdateConfig();
  },

  async saveAppUpdateConfig(
    config: Omit<AppUpdateConfig, 'updatedAt' | 'source'>
  ): Promise<AppUpdateConfig> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AppUpdateConfig>('/api/admin/app-update', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
    }
    assertDevFallbackAllowed('Save app update config');
    return saveLocalAppUpdateConfig(config);
  },

  async resetAppUpdateConfig(): Promise<AppUpdateConfig> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AppUpdateConfig>('/api/admin/app-update', {
        method: 'PUT',
        body: JSON.stringify({
          latestVersionName: DEFAULT_APP_UPDATE_PREVIEW.latestVersionName,
          latestVersionCode: DEFAULT_APP_UPDATE_PREVIEW.latestVersionCode,
          minSupportedVersionCode: DEFAULT_APP_UPDATE_PREVIEW.minSupportedVersionCode,
          updateType: DEFAULT_APP_UPDATE_PREVIEW.updateType,
          title: DEFAULT_APP_UPDATE_PREVIEW.title,
          description: DEFAULT_APP_UPDATE_PREVIEW.description,
          releaseNotes: DEFAULT_APP_UPDATE_PREVIEW.releaseNotes,
          enabled: DEFAULT_APP_UPDATE_PREVIEW.enabled,
        }),
      });
    }
    assertDevFallbackAllowed('Reset app update config');
    return resetLocalAppUpdateConfig();
  },
};

