import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  Info,
  KeyRound,
  Lock,
  LogOut,
  MonitorSmartphone,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { ErrorState, TableSkeleton } from '../components/ui/CommonUI';
import { useAuth } from '../context/AuthContext';

interface PasswordStrength {
  score: number; // 0-4
  label: string;
  barClass: string;
}

function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return { score: 0, label: 'Enter a password', barClass: 'bg-gray-200 w-0' };
  }
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 1) {
    return { score: 1, label: 'Weak', barClass: 'bg-red-500 w-1/4' };
  }
  if (score === 2) {
    return { score: 2, label: 'Fair', barClass: 'bg-amber-500 w-2/4' };
  }
  if (score === 3) {
    return { score: 3, label: 'Good', barClass: 'bg-blue-600 w-3/4' };
  }
  return { score: 4, label: 'Strong', barClass: 'bg-emerald-600 w-full' };
}

export const AccountSettingsPage: React.FC = () => {
  const { admin, isCheckingSession, isLiveBackend, updateAdminProfilePreview } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleRetryAccountLoad = () => {
    setLoadError(null);
    setIsRefreshing(true);
    window.setTimeout(() => {
      if (!admin) {
        setLoadError('Unable to load administrator account details. Please try again.');
      }
      setIsRefreshing(false);
    }, 250);
  };

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [name, setName] = useState(admin?.name ?? '');
  const [email, setEmail] = useState(admin?.email ?? '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  // Change Password State (never persisted to localStorage)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordPendingNotice, setPasswordPendingNotice] = useState<string | null>(null);

  // Mobile Number Change Modal State
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [newMobile, setNewMobile] = useState('');
  const [mobileModalPassword, setMobileModalPassword] = useState('');
  const [mobileModalError, setMobileModalError] = useState<string | null>(null);
  const [mobileModalNotice, setMobileModalNotice] = useState<string | null>(null);

  // Security Placeholder Notice
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);

  const strength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword]
  );

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileNotice(null);

    if (!name.trim()) {
      setProfileError('Admin Name cannot be empty.');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileError('Enter a valid email address.');
      return;
    }

    updateAdminProfilePreview({
      name: name.trim(),
      email: email.trim() || undefined,
    });
    setIsEditingProfile(false);
    setProfileNotice(
      isLiveBackend
        ? 'Profile updated.'
        : 'Profile updated in active session preview. Backend persistence (PATCH /api/admin/profile) is pending.'
    );
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordPendingNotice(null);

    if (!currentPassword.trim()) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (strength.score < 3) {
      setPasswordError(
        'Use a stronger password with uppercase, lowercase, numbers, or symbols.'
      );
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Confirm New Password does not match New Password.');
      return;
    }

    // Never simulate a fake password change or store passwords in localStorage.
    setPasswordPendingNotice(
      'Client-side validation passed. Password hashing and update require the POST /api/admin/auth/change-password backend endpoint (pending integration).'
    );
  };

  const handleRequestMobileChange = (e: React.FormEvent) => {
    e.preventDefault();
    setMobileModalError(null);
    setMobileModalNotice(null);

    const cleaned = newMobile.replace(/\D/g, '');
    if (cleaned.length !== 10) {
      setMobileModalError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!mobileModalPassword.trim()) {
      setMobileModalError('Current password is required to initiate a mobile change.');
      return;
    }

    // Never replace the registered mobile number without backend + SMS OTP verification.
    setMobileModalNotice(
      'Mobile number verification requires backend SMS OTP delivery (POST /api/admin/auth/change-mobile/request-otp). Your existing registered number has not been modified.'
    );
  };

  const maskedPhone = admin?.phone
    ? `+91 ${admin.phone.slice(0, 2)}••••${admin.phone.slice(-4)}`
    : 'Not registered';

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#111111]">
            Account Settings &amp; Security
          </h1>
          <p className="text-xs text-gray-500">
            Manage your Admin profile, password requirements, and mandatory Two-Factor Authentication
          </p>
        </div>
        <button
          type="button"
          onClick={handleRetryAccountLoad}
          disabled={isCheckingSession || isRefreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {isCheckingSession || isRefreshing ? (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <TableSkeleton rows={4} />
        </div>
      ) : loadError || !admin ? (
        <ErrorState
          message={
            loadError ||
            'Unable to load administrator account details. Please check your session and retry.'
          }
          onRetry={handleRetryAccountLoad}
        />
      ) : (
        <>

      {/* Backend Integration Honest Notice */}
      {!isLiveBackend && (
        <div className="bg-amber-50 border border-[#FFC107]/60 rounded-2xl p-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-[#111111] shrink-0 mt-0.5" />
          <div className="text-xs text-[#111111] leading-relaxed">
            <span className="font-black">Frontend Security UI Mode:</span> No backend or SMS gateway is connected. Password updates, SMS OTP verification, active sessions, and audit logs are prepared for backend integration and are never faked in frontend storage.
          </div>
        </div>
      )}

      {/* A. Profile Information */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-gray-100 pb-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-xl shrink-0">
              {admin?.profileImage ? (
                <img
                  src={admin.profileImage}
                  alt={admin.name}
                  className="w-full h-full object-cover rounded-2xl"
                />
              ) : (
                <User className="w-7 h-7" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-black text-[#111111]">
                Profile Information
              </h2>
              <p className="text-xs text-gray-500">
                Administrator identity and contact details
              </p>
            </div>
          </div>

          {!isEditingProfile && (
            <button
              type="button"
              onClick={() => {
                setName(admin?.name ?? '');
                setEmail(admin?.email ?? '');
                setProfileError(null);
                setProfileNotice(null);
                setIsEditingProfile(true);
              }}
              className="self-start px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-[#111111] hover:bg-gray-50"
            >
              Edit Profile
            </button>
          )}
        </div>

        {profileError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {profileError}
          </div>
        )}
        {profileNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {profileNotice}
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Admin Name
            </label>
            <input
              type="text"
              disabled={!isEditingProfile}
              value={isEditingProfile ? name : (admin?.name ?? '')}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] disabled:bg-gray-50 disabled:text-gray-700 focus:outline-none focus:border-[#FFC107]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Admin Email
            </label>
            <input
              type="email"
              disabled={!isEditingProfile}
              value={isEditingProfile ? email : (admin?.email ?? '')}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@dharride.in"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] disabled:bg-gray-50 disabled:text-gray-700 focus:outline-none focus:border-[#FFC107]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Registered Mobile Number
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                disabled
                value={admin?.phone ? `+91 ${admin.phone}` : ''}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-xs font-semibold text-gray-700"
              />
              <button
                type="button"
                onClick={() => {
                  setNewMobile('');
                  setMobileModalPassword('');
                  setMobileModalError(null);
                  setMobileModalNotice(null);
                  setMobileModalOpen(true);
                }}
                className="shrink-0 px-3 py-2.5 rounded-xl bg-[#111111] text-[#FFC107] text-[11px] font-bold hover:bg-black/90"
              >
                Change
              </button>
            </div>
          </div>

          {isEditingProfile && (
            <div className="md:col-span-3 flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditingProfile(false);
                  setProfileError(null);
                }}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-[#111111] hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FFC107] text-xs font-black text-[#111111] hover:bg-[#FFB300]"
              >
                Save Changes
              </button>
            </div>
          )}
        </form>
      </div>

      {/* B. Change Password + C. Mandatory 2FA */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Change Password */}
        <form
          onSubmit={handleChangePassword}
          className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4"
        >
          <div className="flex items-center gap-2.5 border-b border-gray-100 pb-3">
            <KeyRound className="w-4.5 h-4.5 text-[#111111]" />
            <div>
              <h2 className="text-sm font-black text-[#111111]">Change Password</h2>
              <p className="text-[11px] text-gray-500">
                Passwords are validated here and hashed server-side
              </p>
            </div>
          </div>

          {passwordError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordPendingNotice && (
            <div className="p-3 rounded-xl bg-amber-50 border border-[#FFC107] text-xs font-semibold text-[#111111] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{passwordPendingNotice}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Current Password
            </label>
            <div className="relative">
              <input
                type={showCurrentPw ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#111111]"
                aria-label="Toggle current password visibility"
              >
                {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              New Password
            </label>
            <div className="relative">
              <input
                type={showNewPw ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#111111]"
                aria-label="Toggle new password visibility"
              >
                {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {/* Strength Indicator */}
            <div className="mt-2 space-y-1">
              <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                <div className={`h-full transition-all ${strength.barClass}`} />
              </div>
              <div className="text-[11px] font-semibold text-gray-500">
                Strength: <span className="text-[#111111]">{strength.label}</span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                type={showConfirmPw ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#111111]"
                aria-label="Toggle confirm password visibility"
              >
                {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-[#FFC107] text-[#111111] text-xs font-black hover:bg-[#FFB300]"
          >
            Update Password
          </button>
        </form>

        {/* Mandatory Two-Factor Authentication */}
        <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <div>
                  <h2 className="text-sm font-black text-[#111111]">
                    Two-Factor Authentication (2FA)
                  </h2>
                  <p className="text-[11px] text-gray-500">
                    Mandatory security policy for all Admin logins
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                Enabled (Mandatory)
              </span>
            </div>

            <div className="bg-[#F8F9FA] rounded-xl p-4 border border-gray-200 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-gray-500">2FA Status:</span>
                <span className="font-bold text-emerald-700">
                  Enabled — Required on Every Login
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Registered Mobile:</span>
                <span className="font-bold text-[#111111]">{maskedPhone}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">OTP Method:</span>
                <span className="font-bold text-[#111111]">SMS OTP</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Last Security Verification:</span>
                <span className="font-semibold text-gray-600">
                  Pending backend integration
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 border border-[#FFC107]/60 text-[11px] text-[#111111] leading-relaxed flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Mandatory 2FA cannot be disabled. Every new Admin login requires valid Password authentication followed by a fresh SMS OTP sent to your registered mobile number (no Remember Device or Skip OTP).
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setNewMobile('');
              setMobileModalPassword('');
              setMobileModalError(null);
              setMobileModalNotice(null);
              setMobileModalOpen(true);
            }}
            className="w-full py-2.5 rounded-xl border border-gray-300 bg-white text-[#111111] text-xs font-bold hover:bg-gray-50"
          >
            Update Registered Mobile Number (OTP Verified)
          </button>
        </div>
      </div>

      {/* Security Settings: Sessions & Login Activity (Future Backend Placeholders) */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-gray-100 pb-3">
          <div>
            <h2 className="text-sm font-black text-[#111111]">
              Sessions &amp; Login Activity
            </h2>
            <p className="text-[11px] text-gray-500">
              Audit trail and multi-device session controls (requires backend integration)
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setSecurityNotice(
                'Global session revocation requires POST /api/admin/auth/logout-all on the backend (pending integration).'
              )
            }
            className="inline-flex items-center gap-1.5 self-start px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout From All Devices
          </button>
        </div>

        {securityNotice && (
          <div className="p-3 rounded-xl bg-amber-50 border border-[#FFC107] text-xs font-semibold text-[#111111] flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" />
            {securityNotice}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl border border-dashed border-gray-300 bg-[#F8F9FA] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-black text-[#111111]">
              <MonitorSmartphone className="w-4 h-4" />
              Active Sessions
            </div>
            <p className="text-[11px] text-gray-500 leading-relaxed">
              No live session store connected. In production, active browser/device sessions with IP and expiry timestamps will appear here.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-dashed border-gray-300 bg-[#F8F9FA] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-black text-[#111111]">
              <History className="w-4 h-4" />
              Recent Login Activity
            </div>
            <p className="text-[11px] text-gray-500 leading-relaxed">
              Admin login audit logs require backend persistence. Successful and failed 2FA login attempts will be listed here once connected.
            </p>
          </div>
        </div>
      </div>

      {/* Secure Mobile Number Change Modal */}
      {mobileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-gray-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFC107]/25 text-[#111111] flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-[#111111]">
                    Change Registered 2FA Mobile
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    New number must be verified via SMS OTP before replacing old number
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-[#111111]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mobileModalError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                {mobileModalError}
              </div>
            )}
            {mobileModalNotice && (
              <div className="p-3 rounded-xl bg-amber-50 border border-[#FFC107] text-xs font-semibold text-[#111111]">
                {mobileModalNotice}
              </div>
            )}

            <form onSubmit={handleRequestMobileChange} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#111111] mb-1">
                  New 10-Digit Mobile Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    maxLength={10}
                    value={newMobile}
                    onChange={(e) => setNewMobile(e.target.value)}
                    placeholder="9876543210"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#111111] mb-1">
                  Confirm Current Password
                </label>
                <input
                  type="password"
                  value={mobileModalPassword}
                  onChange={(e) => setMobileModalPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMobileModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-[#111111]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#FFC107] text-xs font-black text-[#111111] hover:bg-[#FFB300]"
                >
                  Request Verification OTP
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

