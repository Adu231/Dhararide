import React, { createContext, useContext, useEffect, useState } from 'react';
import { UserModel } from '../types/dharride';
import { adminService } from '../services/adminService';
import { isLiveBackendConfigured } from '../services/apiClient';

interface AuthContextValue {
  admin: UserModel | null;
  isCheckingSession: boolean;
  isLiveBackend: boolean;
  login: (identifier: string, credential: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<UserModel | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);
  const isLiveBackend = isLiveBackendConfigured();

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

  const logout = async () => {
    await adminService.logout();
    setAdmin(null);
  };

  return (
    <AuthContext.Provider value={{ admin, isCheckingSession, isLiveBackend, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

