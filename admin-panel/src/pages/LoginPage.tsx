import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { isValidAdminUser, useAuth } from '../context/AuthContext';
import { adminService, TwoFactorChallengeResponse } from '../services/adminService';

export type LoginLanguage = 'en' | 'mr';

interface LoginStrings {
  brandTitle: string;
  step2Subtitle: string;
  step1Subtitle: string;
  devBannerTitle: string;
  devBannerBody: string;
  identifierLabel: string;
  identifierPlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  togglePasswordLabel: string;
  missingStep1Error: string;
  authFailedFallback: string;
  verifyingPassword: string;
  continueToOtp: string;
  otpBoxTitle: string;
  registeredMobileLabel: string;
  expiresInLabel: string;
  expiredBadge: string;
  attemptsLabel: string;
  otpInputLabel: string;
  otpPlaceholder: string;
  otpHelpNote: string;
  invalidOtpLengthError: string;
  otpExpiredError: string;
  otpRetryExhaustedError: string;
  otpVerificationFailedFallback: string;
  otpResentNotice: string;
  otpResendFailedFallback: string;
  verifyingOtp: string;
  verifyOtpSubmit: string;
  devDemoContinueBtn: string;
  backBtn: string;
  resendOtp: string;
  footerNote: string;
}

const LOGIN_COPY: Record<LoginLanguage, LoginStrings> = {
  en: {
    brandTitle: 'DharRide Admin',
    step2Subtitle: 'Step 2 of 2 • Mandatory Two-Factor Verification',
    step1Subtitle: 'Step 1 of 2 • Password Authentication',
    devBannerTitle: 'Development Mode (Not Production-Secure)',
    devBannerBody:
      'Running without VITE_API_BASE_URL in development mode. SMS OTP delivery and backend password hashing are disabled until connected.',
    identifierLabel: 'Admin Email or Mobile Number',
    identifierPlaceholder: 'Enter registered email or mobile number',
    passwordLabel: 'Admin Password',
    passwordPlaceholder: 'Enter your password',
    togglePasswordLabel: 'Toggle password visibility',
    missingStep1Error: 'Please enter your Admin email/mobile and password.',
    authFailedFallback: 'Authentication failed. Please check your credentials and try again.',
    verifyingPassword: 'Verifying Password...',
    continueToOtp: 'Continue to SMS OTP Verification',
    otpBoxTitle: 'SMS OTP Verification Required',
    registeredMobileLabel: 'Registered Mobile:',
    expiresInLabel: 'Expires in:',
    expiredBadge: 'OTP Expired',
    attemptsLabel: 'Attempts:',
    otpInputLabel: '6-Letter SMS OTP',
    otpPlaceholder: 'Enter 6-letter OTP (A-Z)',
    otpHelpNote:
      'Mandatory 2FA: Fresh OTP is required on every login. Device trust/skip is disabled.',
    invalidOtpLengthError:
      'Enter the 6-letter uppercase SMS OTP sent to your registered mobile number.',
    otpExpiredError: 'This OTP has expired. Please request a fresh SMS OTP.',
    otpRetryExhaustedError:
      'Maximum verification attempts reached. Please go back or request a new OTP.',
    otpVerificationFailedFallback: 'OTP verification failed',
    otpResentNotice: 'A fresh SMS OTP has been requested.',
    otpResendFailedFallback: 'Unable to resend OTP',
    verifyingOtp: 'Verifying OTP...',
    verifyOtpSubmit: 'Verify OTP & Access Admin Panel',
    devDemoContinueBtn: 'Development Mode: Enter Portal (No Backend Connected)',
    backBtn: 'Back',
    resendOtp: 'Resend OTP',
    footerNote:
      'Mandatory 2FA (Password + SMS OTP). Auth secrets are never stored in browser storage.',
  },
  mr: {
    brandTitle: 'DharRide ॲडमिन',
    step2Subtitle: 'पायरी २ पैकी २ • अनिवार्य द्वि-स्तरीय पडताळणी (2FA)',
    step1Subtitle: 'पायरी १ पैकी २ • पासवर्ड पडताळणी',
    devBannerTitle: 'डेव्हलपमेंट मोड (प्रॉडक्शन-सुरक्षित नाही)',
    devBannerBody:
      'VITE_API_BASE_URL शिवाय डेव्हलपमेंट मोड सुरू आहे. बॅकएंड जोडल्याशिवाय SMS OTP व पासवर्ड पडताळणी उपलब्ध नाही.',
    identifierLabel: 'ॲडमिन ईमेल किंवा मोबाईल नंबर',
    identifierPlaceholder: 'नोंदणीकृत ईमेल किंवा मोबाईल प्रविष्ट करा',
    passwordLabel: 'ॲडमिन पासवर्ड',
    passwordPlaceholder: 'तुमचा पासवर्ड प्रविष्ट करा',
    togglePasswordLabel: 'पासवर्ड दृश्यमानता बदला',
    missingStep1Error: 'कृपया ॲडमिन ईमेल/मोबाईल आणि पासवर्ड प्रविष्ट करा.',
    authFailedFallback: 'पडताळणी अयशस्वी झाली. कृपया तपशील तपासून पुन्हा प्रयत्न करा.',
    verifyingPassword: 'पासवर्ड तपासत आहे...',
    continueToOtp: 'SMS OTP पडताळणीकडे पुढे जा',
    otpBoxTitle: 'SMS OTP पडताळणी आवश्यक',
    registeredMobileLabel: 'नोंदणीकृत मोबाईल:',
    expiresInLabel: 'मुदत शिल्लक:',
    expiredBadge: 'OTP मुदत संपली',
    attemptsLabel: 'प्रयत्न:',
    otpInputLabel: '६-अक्षरी SMS OTP',
    otpPlaceholder: '६-अक्षरी OTP (A-Z) प्रविष्ट करा',
    otpHelpNote:
      'अनिवार्य 2FA: प्रत्येक लॉगिनसाठी नवीन OTP आवश्यक आहे. डिव्हाइस सेव्ह पर्याय बंद आहे.',
    invalidOtpLengthError:
      'तुमच्या नोंदणीकृत मोबाईलवर पाठवलेला ६-अक्षरी SMS OTP प्रविष्ट करा.',
    otpExpiredError: 'OTP ची मुदत संपली आहे. कृपया नवीन SMS OTP मागवा.',
    otpRetryExhaustedError:
      'OTP प्रयत्नांची कमाल मर्यादा संपली आहे. कृपया मागे जा किंवा नवीन OTP पाठवा.',
    otpVerificationFailedFallback: 'OTP पडताळणी अयशस्वी झाली',
    otpResentNotice: 'नवीन SMS OTP ची विनंती पाठवली आहे.',
    otpResendFailedFallback: 'OTP पुन्हा पाठवता आला नाही',
    verifyingOtp: 'OTP तपासत आहे...',
    verifyOtpSubmit: 'OTP सत्यापित करा आणि पॅनेल उघडा',
    devDemoContinueBtn: 'डेव्हलपमेंट मोड: पोर्टल उघडा (बॅकएंड जोडलेला नाही)',
    backBtn: 'मागे',
    resendOtp: 'OTP पुन्हा पाठवा',
    footerNote:
      'अनिवार्य 2FA (पासवर्ड + SMS OTP). सुरक्षा की ब्राउझर स्टोरेजमध्ये जतन केल्या जात नाहीत.',
  },
};

export interface LoginPageProps {
  language?: LoginLanguage;
}

export const LoginPage: React.FC<LoginPageProps> = ({ language = 'en' }) => {
  const {
    admin,
    isCheckingSession,
    sessionNotice,
    clearSessionNotice,
    requestLoginChallenge,
    verifyLoginOtp,
    completeDevelopmentDemoLogin,
    isDemoAuthAllowed,
  } = useAuth();
  const navigate = useNavigate();
  const t = LOGIN_COPY[language];

  // Step 1: Password authentication (always empty initial state; never prefilled)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Step 2: Mandatory SMS OTP verification
  const [challenge, setChallenge] = useState<TwoFactorChallengeResponse | null>(null);
  const [otp, setOtp] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [attemptsUsed, setAttemptsUsed] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!challenge) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      setResendCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const isOtpExpired = Boolean(challenge) && secondsLeft <= 0;
  const isMaxAttemptsReached =
    Boolean(challenge) && attemptsUsed >= (challenge?.maxAttempts ?? 3);

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    clearSessionNotice();
    if (!identifier.trim() || !password.trim()) {
      setError(t.missingStep1Error);
      return;
    }
    setLoading(true);
    try {
      const res = await requestLoginChallenge(identifier, password);
      setChallenge(res);
      setSecondsLeft(res.otpExpiresInSeconds);
      setResendCooldown(30);
      setAttemptsUsed(0);
      setOtp('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t.authFailedFallback);
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || loading) return;
    setError(null);
    setInfoMessage(null);

    if (isOtpExpired) {
      setError(t.otpExpiredError);
      return;
    }
    if (isMaxAttemptsReached) {
      setError(t.otpRetryExhaustedError);
      return;
    }
    const normalizedOtp = otp.trim().toUpperCase();
    if (!/^[A-Z]{6}$/.test(normalizedOtp)) {
      setError(t.invalidOtpLengthError);
      return;
    }

    setLoading(true);
    try {
      await verifyLoginOtp(challenge.challengeToken, normalizedOtp);
      navigate('/', { replace: true });
    } catch (err) {
      const nextAttempts = attemptsUsed + 1;
      setAttemptsUsed(nextAttempts);
      if (nextAttempts >= challenge.maxAttempts) {
        setError(t.otpRetryExhaustedError);
      } else {
        setError(
          err instanceof Error ? err.message : t.otpVerificationFailedFallback
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!challenge || resendCooldown > 0 || resending || loading) return;
    setError(null);
    setInfoMessage(null);
    setResending(true);
    try {
      await adminService.resendLoginOtp(challenge.challengeToken);
      setResendCooldown(30);
      setSecondsLeft(challenge.otpExpiresInSeconds);
      setAttemptsUsed(0);
      setOtp('');
      setInfoMessage(t.otpResentNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.otpResendFailedFallback);
    } finally {
      setResending(false);
    }
  };

  const handleDevDemoContinue = async () => {
    if (!isDemoAuthAllowed || loading) return;
    setError(null);
    clearSessionNotice();
    setLoading(true);
    try {
      await completeDevelopmentDemoLogin(identifier);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.authFailedFallback);
    } finally {
      setLoading(false);
    }
  };

  if (!isCheckingSession && isValidAdminUser(admin)) {
    return <Navigate to="/" replace />;
  }

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#121212] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#1E1E1E] rounded-3xl border border-gray-200 dark:border-[#333333] shadow-sm p-8">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-2xl shadow-sm mb-3">
            D
          </div>
          <h1 className="text-2xl font-black text-[#111111] dark:text-white tracking-tight">
            {t.brandTitle}
          </h1>
          <p className="text-xs font-medium text-gray-500 dark:text-[#B8B8B8] mt-1">
            {challenge ? t.step2Subtitle : t.step1Subtitle}
          </p>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 mb-6">
          <div className="flex-1 h-1.5 rounded-full bg-[#FFC107]" />
          <div
            className={`flex-1 h-1.5 rounded-full transition-colors ${
              challenge ? 'bg-[#FFC107]' : 'bg-gray-200 dark:bg-[#333333]'
            }`}
          />
        </div>

        {isDemoAuthAllowed && (
          <div className="mb-5 p-3.5 rounded-2xl bg-[#FFF8E1] dark:bg-[#2B2410] border border-[#FFC107]/60 text-xs text-[#111111] dark:text-white">
            <div className="font-bold flex items-center gap-1.5 mb-1">
              <ShieldCheck className="w-4 h-4 text-[#111111] dark:text-[#FFC107]" />
              {t.devBannerTitle}
            </div>
            <p className="text-gray-700 dark:text-[#D1D5DB] leading-relaxed">
              {t.devBannerBody}
            </p>
          </div>
        )}

        {(error || sessionNotice) && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-[#2D1618] border border-red-200 dark:border-red-500/40 flex items-start gap-2 text-xs text-red-700 dark:text-[#FFB4AB] font-medium"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error || sessionNotice}</span>
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700 text-xs text-emerald-800 dark:text-emerald-200 font-medium">
            {infoMessage}
          </div>
        )}

        {!challenge ? (
          /* STEP 1: PASSWORD FORM */
          <form onSubmit={handleStep1Submit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1.5">
                {t.identifierLabel}
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={identifier}
                  disabled={loading}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t.identifierPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-[#333333] bg-white dark:bg-[#262626] text-[#111111] dark:text-white placeholder:text-gray-400 dark:placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#111111] dark:focus:border-[#FFC107] disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1.5">
                {t.passwordLabel}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  disabled={loading}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-[#333333] bg-white dark:bg-[#262626] text-[#111111] dark:text-white placeholder:text-gray-400 dark:placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#111111] dark:focus:border-[#FFC107] disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#111111] dark:hover:text-white disabled:opacity-50"
                  aria-label={t.togglePasswordLabel}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#FFC107] hover:bg-[#E0A800] text-[#111111] font-black text-sm transition disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? t.verifyingPassword : t.continueToOtp}
            </button>
          </form>
        ) : (
          /* STEP 2: MANDATORY SMS OTP VERIFICATION */
          <form onSubmit={handleOtpSubmit} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[#F8F9FA] dark:bg-[#262626] border border-gray-200 dark:border-[#333333] text-xs space-y-1">
              <div className="font-bold text-[#111111] dark:text-white">
                {t.otpBoxTitle}
              </div>
              <div className="text-gray-600 dark:text-[#B8B8B8]">
                {t.registeredMobileLabel}{' '}
                <strong className="text-[#111111] dark:text-white">{challenge.maskedPhone}</strong>
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-[#B8B8B8] pt-1">
                <span className={isOtpExpired ? 'text-red-600 dark:text-[#FFB4AB] font-bold' : ''}>
                  {isOtpExpired
                    ? t.expiredBadge
                    : `${t.expiresInLabel} ${formatTimer(secondsLeft)}`}
                </span>
                <span>
                  {t.attemptsLabel} {attemptsUsed}/{challenge.maxAttempts}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1.5">
                {t.otpInputLabel}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  maxLength={6}
                  value={otp}
                  disabled={loading || isOtpExpired || isMaxAttemptsReached}
                  onChange={(e) =>
                    setOtp(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z]/g, '')
                        .slice(0, 6)
                    )
                  }
                  placeholder={t.otpPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 text-sm tracking-widest font-bold rounded-xl border border-gray-200 dark:border-[#333333] bg-white dark:bg-[#262626] text-[#111111] dark:text-white placeholder:text-gray-400 dark:placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#111111] dark:focus:border-[#FFC107] disabled:opacity-60"
                />
              </div>
              <p className="text-[11px] text-gray-500 dark:text-[#B8B8B8] mt-1.5">
                {t.otpHelpNote}
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || isOtpExpired || isMaxAttemptsReached}
              className="w-full py-3 rounded-xl bg-[#FFC107] hover:bg-[#E0A800] text-[#111111] font-black text-sm transition disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
            >
              {loading ? t.verifyingOtp : t.verifyOtpSubmit}
            </button>

            {isDemoAuthAllowed && (
              <button
                type="button"
                onClick={handleDevDemoContinue}
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#111111] dark:bg-[#262626] border border-transparent dark:border-[#FFC107]/40 text-[#FFC107] font-bold text-xs hover:bg-black/90 transition cursor-pointer disabled:opacity-60"
              >
                {t.devDemoContinueBtn}
              </button>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={loading || resending}
                onClick={() => {
                  setChallenge(null);
                  setError(null);
                  setInfoMessage(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-gray-600 dark:text-[#B8B8B8] hover:text-[#111111] dark:hover:text-white disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> {t.backBtn}
              </button>

              <button
                type="button"
                disabled={resendCooldown > 0 || loading || resending}
                onClick={handleResendOtp}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#111111] dark:text-[#FFC107] disabled:text-gray-400 dark:disabled:text-[#8E8E8E]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                {resendCooldown > 0 ? `${t.resendOtp} (${resendCooldown}s)` : t.resendOtp}
              </button>
            </div>
          </form>
        )}

        <p className="mt-6 text-[11px] text-center text-gray-400 dark:text-[#8E8E8E]">
          {t.footerNote}
        </p>
      </div>
    </div>
  );
};
