import React, { createContext, useContext, useEffect, useState } from 'react';
import { UserModel } from '../types/dharride';
import { adminService, TwoFactorChallengeResponse } from '../services/adminService';
import {
  isDevelopmentMode,
  isLiveBackendConfigured,
} from '../services/apiClient';

interface AuthContextValue {
  admin: UserModel | null;
  isCheckingSession: boolean;
  isLiveBackend: boolean;
  isDemoAuthAllowed: boolean;
  login: (identifier: string, credential: string) => Promise<void>;
  requestLoginChallenge: (
    identifier: string,
    password: string
  ) => Promise<TwoFactorChallengeResponse>;
  verifyLoginOtp: (challengeToken: string, otp: string) => Promise<void>;
  completeDevelopmentDemoLogin: (identifier: string) => Promise<void>;
  updateAdminProfilePreview: (updates: { name: string; email?: string }) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<UserModel | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);
  const isLiveBackend = isLiveBackendConfigured();
  const isDemoAuthAllowed = !isLiveBackend && isDevelopmentMode();

  useEffect(() => {
    let active = true;
    (async () => {
      if (isLiveBackend) {
        const verified = await adminService.verifySession();
        if (active) setAdmin(verified);
      }
      if (active) setIsCheckingSession(false);
    })();
    return () => {
      active = false;
    };
  }, [isLiveBackend]);

  const login = async (identifier: string, credential: string) => {
    const res = await adminService.login(identifier, credential);
    setAdmin(res.admin);
  };

  const requestLoginChallenge = async (identifier: string, password: string) => {
    return adminService.requestLoginChallenge(identifier, password);
  };

  const verifyLoginOtp = async (challengeToken: string, otp: string) => {
    const res = await adminService.verifyLoginOtp(challengeToken, otp);
    setAdmin(res.admin);
  };

  const completeDevelopmentDemoLogin = async (identifier: string) => {
    if (!isDemoAuthAllowed) {
      throw new Error('Development demo bypass is disabled in production builds.');
    }
    const res = await adminService.completeDevelopmentDemoLogin(identifier);
    setAdmin(res.admin);
  };

  const updateAdminProfilePreview = (updates: { name: string; email?: string }) => {
    setAdmin((prev) => (prev ? { ...prev, ...updates } : prev));
  };

  const logout = async () => {
    await adminService.logout();
    setAdmin(null);
  };

  return (
    <AuthContext.Provider
      value={{
        admin,
        isCheckingSession,
        isLiveBackend,
        isDemoAuthAllowed,
        login,
        requestLoginChallenge,
        verifyLoginOtp,
        completeDevelopmentDemoLogin,
        updateAdminProfilePreview,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

