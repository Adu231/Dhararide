import React from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Server, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const SettingsPage: React.FC = () => {
  const { admin, isLiveBackend, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Admin Settings</h1>
        <p className="text-xs text-gray-500">
          Manage administrator profile, authentication configuration, and backend integration
        </p>
      </div>

      {/* Admin Profile */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#FFC107] text-[#111111] flex items-center justify-center">
            <User className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-black text-[#111111]">{admin?.name}</h2>
            <p className="text-xs text-gray-500">
              +91 {admin?.phone} {admin?.email ? `• ${admin.email}` : ''} • Role: ADMIN
            </p>
          </div>
        </div>
      </div>

      {/* Authentication & Security Status */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[#111111]">
          <ShieldCheck className="w-4.5 h-4.5 text-emerald-600" />
          Authentication & Session Security
        </div>
        <p className="text-xs text-gray-600 leading-relaxed">
          DharRide Admin Panel uses in-memory tokens and HTTP-only secure cookies (<code className="bg-gray-100 px-1 rounded">credentials: &apos;include&apos;</code>).
          Sensitive tokens are never stored in <code className="bg-gray-100 px-1 rounded">localStorage</code>.
          Credential rotation and password/PIN updates require the <code className="bg-gray-100 px-1 rounded">POST /api/admin/auth/change-pin</code> backend endpoint.
        </p>
      </div>

      {/* Backend Connection Status */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#111111]">
          <Server className="w-4.5 h-4.5 text-[#111111]" />
          Backend API Connection
        </div>
        <p className="text-xs text-gray-600">
          Status:{' '}
          <strong className={isLiveBackend ? 'text-emerald-700' : 'text-amber-700'}>
            {isLiveBackend ? 'Connected to VITE_API_BASE_URL' : 'Standalone Demo Adapter (No live backend configured)'}
          </strong>
        </p>
        <p className="text-[11px] text-gray-500">
          See <code className="bg-gray-100 px-1 rounded">admin-panel/BACKEND_API_SPEC.md</code> for the full REST API contract required to connect the shared DharRide backend.
        </p>
      </div>

      {/* Logout */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 flex items-center justify-between">
        <div>
          <div className="text-sm font-bold text-[#111111]">Sign Out</div>
          <div className="text-xs text-gray-500">Terminate your active administrator session immediately.</div>
        </div>
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
        >
          <LogOut className="w-4 h-4" /> Log Out
        </button>
      </div>
    </div>
  );
};

