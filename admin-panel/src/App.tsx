import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, isValidAdminUser, useAuth } from './context/AuthContext';
import { AdminLayout } from './components/layout/AdminLayout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { CustomersPage } from './pages/CustomersPage';
import { DriversPage } from './pages/DriversPage';
import { RidesPage } from './pages/RidesPage';
import { RatingsReviewsPage } from './pages/RatingsReviewsPage';
import { SupportPage } from './pages/SupportPage';
import { BackupReportsPage } from './pages/BackupReportsPage';
import { AppUpdateManagementPage } from './pages/AppUpdateManagementPage';
import { NotificationManagementPage } from './pages/NotificationManagementPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AccountSettingsPage } from './pages/AccountSettingsPage';
import { SettingsPage } from './pages/SettingsPage';

export const ProtectedAdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { admin, isCheckingSession } = useAuth();
  const location = useLocation();

  if (isCheckingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA]">
        <div className="text-xs font-bold text-gray-500 animate-pulse">
          Verifying DharRide Admin session...
        </div>
      </div>
    );
  }

  if (!isValidAdminUser(admin)) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedAdminRoute>
                <AdminLayout />
              </ProtectedAdminRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="drivers" element={<DriversPage />} />
            <Route path="rides" element={<RidesPage />} />
            <Route path="ratings-reviews" element={<RatingsReviewsPage />} />
            <Route path="support" element={<SupportPage />} />
            <Route path="backup-reports" element={<BackupReportsPage />} />
            <Route path="app-updates" element={<AppUpdateManagementPage />} />
            <Route path="notification-management" element={<NotificationManagementPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="account-settings" element={<AccountSettingsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;

