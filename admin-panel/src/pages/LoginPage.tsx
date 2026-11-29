import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Phone, ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginPage: React.FC = () => {
  const { login, isLiveBackend } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState(isLiveBackend ? '' : '9999900000');
  const [credential, setCredential] = useState(isLiveBackend ? '' : '1234');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !credential.trim()) {
      setError('Please enter your Admin identifier and OTP/PIN.');
      return;
    }
    setLoading(true);
    try {
      await login(identifier, credential);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-gray-200 shadow-sm p-8">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-2xl shadow-sm mb-3">
            D
          </div>
          <h1 className="text-2xl font-black text-[#111111] tracking-tight">DharRide Admin</h1>
          <p className="text-xs font-medium text-gray-500 mt-1">
            Authorized Operations & Fleet Control Portal
          </p>
        </div>

        {!isLiveBackend && (
          <div className="mb-5 p-3.5 rounded-2xl bg-[#FFF8E1] border border-[#FFC107]/60 text-xs text-[#111111]">
            <div className="font-bold flex items-center gap-1.5 mb-1">
              <ShieldCheck className="w-4 h-4 text-[#111111]" />
              Standalone Demo Mode Active
            </div>
            <p className="text-gray-700 leading-relaxed">
              No <code className="font-mono bg-white/70 px-1 rounded">VITE_API_BASE_URL</code> is configured.
              Demo Admin: <strong>9999900000</strong> • OTP/PIN: <strong>1234</strong>
            </p>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Admin Mobile or Email
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="9999900000 or admin@dharride.in"
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Admin OTP / Security PIN
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={credential}
                onChange={(e) => setCredential(e.target.value)}
                placeholder="Enter OTP or PIN"
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#FFC107] hover:bg-[#E0A800] text-[#111111] font-black text-sm transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Verifying Admin Session...' : 'Sign In to Admin Panel'}
          </button>
        </form>

        <p className="mt-6 text-[11px] text-center text-gray-400">
          Sessions are verified server-side. Auth tokens are never stored in localStorage.
        </p>
      </div>
    </div>
  );
};

