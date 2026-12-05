import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { useAuth } from '../context/AuthContext';
import { adminService, TwoFactorChallengeResponse } from '../services/adminService';

export const LoginPage: React.FC = () => {
  const {
    requestLoginChallenge,
    verifyLoginOtp,
    completeDevelopmentDemoLogin,
    isLiveBackend,
  } = useAuth();
  const navigate = useNavigate();

  // Step 1: Password authentication
  const [identifier, setIdentifier] = useState(isLiveBackend ? '' : '9999900000');
  const [password, setPassword] = useState(isLiveBackend ? '' : '1234');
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

  useEffect(() => {
    if (!challenge) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      setResendCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (!identifier.trim() || !password.trim()) {
      setError('Please enter your Admin email/mobile and password.');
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
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setError(null);
    setInfoMessage(null);

    if (otp.trim().length < 6) {
      setError('Enter the 6-digit SMS OTP sent to your registered mobile number.');
      return;
    }

    setLoading(true);
    try {
      await verifyLoginOtp(challenge.challengeToken, otp.trim());
      navigate('/', { replace: true });
    } catch (err) {
      setAttemptsUsed((a) => a + 1);
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!challenge || resendCooldown > 0) return;
    setError(null);
    setInfoMessage(null);
    try {
      await adminService.resendLoginOtp(challenge.challengeToken);
      setResendCooldown(30);
      setSecondsLeft(challenge.otpExpiresInSeconds);
      setInfoMessage('A fresh SMS OTP has been requested.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend OTP');
    }
  };

  const handleDevDemoContinue = async () => {
    setError(null);
    setLoading(true);
    try {
      await completeDevelopmentDemoLogin(identifier);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-gray-200 shadow-sm p-8">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-2xl shadow-sm mb-3">
            D
          </div>
          <h1 className="text-2xl font-black text-[#111111] tracking-tight">DharRide Admin</h1>
          <p className="text-xs font-medium text-gray-500 mt-1">
            {challenge
              ? 'Step 2 of 2 • Mandatory Two-Factor Verification'
              : 'Step 1 of 2 • Password Authentication'}
          </p>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 mb-6">
          <div className="flex-1 h-1.5 rounded-full bg-[#FFC107]" />
          <div
            className={`flex-1 h-1.5 rounded-full transition-colors ${
              challenge ? 'bg-[#FFC107]' : 'bg-gray-200'
            }`}
          />
        </div>

        {!isLiveBackend && (
          <div className="mb-5 p-3.5 rounded-2xl bg-[#FFF8E1] border border-[#FFC107]/60 text-xs text-[#111111]">
            <div className="font-bold flex items-center gap-1.5 mb-1">
              <ShieldCheck className="w-4 h-4 text-[#111111]" />
              Development-Only Auth Flow (Not Production-Secure)
            </div>
            <p className="text-gray-700 leading-relaxed">
              No backend or SMS gateway is connected. Demo Admin: <strong>9999900000</strong> • Demo Password/PIN: <strong>1234</strong>.
            </p>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {infoMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {infoMessage}
          </div>
        )}

        {!challenge ? (
          /* STEP 1: PASSWORD FORM */
          <form onSubmit={handleStep1Submit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Admin Email or Mobile Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin@dharride.in or 9999900000"
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Admin Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#111111]"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#FFC107] hover:bg-[#E0A800] text-[#111111] font-black text-sm transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Verifying Password...' : 'Continue to SMS OTP Verification'}
            </button>
          </form>
        ) : (
          /* STEP 2: MANDATORY SMS OTP VERIFICATION */
          <form onSubmit={handleOtpSubmit} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-[#F8F9FA] border border-gray-200 text-xs space-y-1">
              <div className="font-bold text-[#111111]">
                SMS OTP Verification Required
              </div>
              <div className="text-gray-600">
                Registered Mobile: <strong className="text-[#111111]">{challenge.maskedPhone}</strong>
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1">
                <span>Expires in: {formatTimer(secondsLeft)}</span>
                <span>
                  Attempts: {attemptsUsed}/{challenge.maxAttempts}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                6-Digit SMS OTP
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6-digit OTP"
                  className="w-full pl-10 pr-4 py-2.5 text-sm tracking-widest font-bold rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
                />
              </div>
              <p className="text-[11px] text-gray-500 mt-1.5">
                Mandatory 2FA: Fresh OTP is required on every login. Device trust/skip is disabled.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#FFC107] hover:bg-[#E0A800] text-[#111111] font-black text-sm transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Verifying OTP...' : 'Verify OTP & Access Admin Panel'}
            </button>

            {!isLiveBackend && (
              <button
                type="button"
                onClick={handleDevDemoContinue}
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#111111] text-[#FFC107] font-bold text-xs hover:bg-black/90 transition cursor-pointer"
              >
                Development Demo: Enter Portal (SMS OTP Pending Backend)
              </button>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setChallenge(null);
                  setError(null);
                  setInfoMessage(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-gray-600 hover:text-[#111111]"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>

              <button
                type="button"
                disabled={resendCooldown > 0}
                onClick={handleResendOtp}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#111111] disabled:text-gray-400"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        <p className="mt-6 text-[11px] text-center text-gray-400">
          Mandatory 2FA (Password + SMS OTP). Auth secrets are never stored in browser storage.
        </p>
      </div>
    </div>
  );
};
