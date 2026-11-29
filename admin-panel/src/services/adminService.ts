import {
  AdminNotification,
  ComplaintModel,
  ComplaintStatus,
  DashboardStats,
  DriverModel,
  PaymentTransaction,
  RideModel,
  UserModel,
} from '../types/dharride';
import { apiRequest, isLiveBackendConfigured, setInMemoryToken } from './apiClient';
import { mockStore } from './mockAdapter';

export interface AdminLoginResponse {
  admin: UserModel;
  token?: string;
}

export const adminService = {
  async login(phoneOrEmail: string, credential: string): Promise<AdminLoginResponse> {
    if (isLiveBackendConfigured()) {
      const res = await apiRequest<AdminLoginResponse>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: phoneOrEmail, credential }),
      });
      if (res.admin.role !== 'admin') {
        throw new Error('Access denied: Admin privileges required.');
      }
      if (res.token) setInMemoryToken(res.token);
      return res;
    }

    // Transparent Demo/Offline Mode verification against DharRide DemoData schema
    await new Promise((r) => setTimeout(r, 350));
    const clean = phoneOrEmail.trim().toLowerCase();
    const admin = mockStore.users.find(
      (u) => u.role === 'admin' && (u.phone === clean || u.email?.toLowerCase() === clean)
    );
    if (!admin || credential.trim().length < 4) {
      throw new Error('Invalid Admin credentials. Demo: phone 9999900000 or admin@dharride.in with OTP/PIN 1234.');
    }
    const token = `demo_admin_session_${Date.now()}`;
    setInMemoryToken(token);
    return { admin, token };
  },

  async verifySession(): Promise<UserModel | null> {
    if (isLiveBackendConfigured()) {
      try {
        const res = await apiRequest<{ admin: UserModel }>('/api/admin/auth/me');
        return res.admin?.role === 'admin' ? res.admin : null;
      } catch {
        return null;
      }
    }
    return null;
  },

  async logout(): Promise<void> {
    if (isLiveBackendConfigured()) {
      try {
        await apiRequest('/api/admin/auth/logout', { method: 'POST' });
      } catch {
        // proceed to clear local memory state
      }
    }
    setInMemoryToken(null);
  },

  async getDashboardStats(): Promise<DashboardStats> {
    if (isLiveBackendConfigured()) {
      return apiRequest<DashboardStats>('/api/admin/dashboard/stats');
    }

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
    return mockStore.users.filter((u) => u.role === 'customer');
  },

  async toggleCustomerSuspension(userId: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/customers/${userId}/toggle-suspension`, { method: 'PATCH' });
      return;
    }
    mockStore.toggleCustomerSuspension(userId);
  },

  async getDrivers(): Promise<DriverModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<DriverModel[]>('/api/admin/drivers');
    }
    return [...mockStore.drivers];
  },

  async getDriverDocumentUrl(driverId: string, docKey: string): Promise<string> {
    if (isLiveBackendConfigured()) {
      const res = await apiRequest<{ signedUrl: string }>(
        `/api/admin/drivers/${driverId}/documents/sign?key=${encodeURIComponent(docKey)}`
      );
      return res.signedUrl;
    }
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
    mockStore.rejectDriver(driverId, reason);
  },

  async setDriverSuspension(driverId: string, suspend: boolean): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/drivers/${driverId}/${suspend ? 'suspend' : 'reactivate'}`, {
        method: 'PATCH',
      });
      return;
    }
    mockStore.setDriverSuspension(driverId, suspend);
  },

  async getRides(): Promise<RideModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<RideModel[]>('/api/admin/rides');
    }
    return [...mockStore.rides];
  },

  async getPayments(): Promise<PaymentTransaction[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<PaymentTransaction[]>('/api/admin/payments');
    }
    return mockStore.rides.map((r) => ({
      id: `PAY-${r.id.replace('RIDE-', '')}`,
      rideId: r.id,
      customerId: r.customerId,
      customerName: r.customerName,
      driverId: r.driverId,
      driverName: r.driverName,
      amount: r.finalFare ?? r.suggestedFare,
      platformFee: 0, // Zero-platform-commission model
      paymentMethod: r.paymentMethod,
      paymentStatus: r.paymentStatus,
      transactionId: r.transactionId,
      createdAt: r.createdAt,
    }));
  },

  async getComplaints(): Promise<ComplaintModel[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<ComplaintModel[]>('/api/admin/complaints');
    }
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
    mockStore.updateComplaint(id, status, adminNotes);
  },

  async getNotifications(): Promise<AdminNotification[]> {
    if (isLiveBackendConfigured()) {
      return apiRequest<AdminNotification[]>('/api/admin/notifications');
    }
    return [...mockStore.notifications];
  },

  async markNotificationRead(id: string): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest(`/api/admin/notifications/${id}/read`, { method: 'PATCH' });
      return;
    }
    mockStore.markNotificationRead(id);
  },

  async markAllNotificationsRead(): Promise<void> {
    if (isLiveBackendConfigured()) {
      await apiRequest('/api/admin/notifications/read-all', { method: 'PATCH' });
      return;
    }
    mockStore.markAllNotificationsRead();
  },
};

