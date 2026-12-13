import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { UserModel } from '../types/dharride';
import { adminService, TwoFactorChallengeResponse } from '../services/adminService';
import {
  isDevelopmentMode,
  isLiveBackendConfigured,
  registerAuthHandlers,
  resetUnauthorizedGuard,
  setInMemoryToken,
} from '../services/apiClient';

export function isValidAdminUser(
  user: UserModel | null | undefined
): user is UserModel {
  return Boolean(user && user.role === 'admin' && !user.isSuspended);
}

export interface AuthContextValue {
  admin: UserModel | null;
  isCheckingSession: boolean;
  isLiveBackend: boolean;
  isDemoAuthAllowed: boolean;
  sessionNotice: string | null;
  forbiddenNotice: string | null;
  clearSessionNotice: () => void;
  clearForbiddenNotice: () => void;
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

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<UserModel | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [forbiddenNotice, setForbiddenNotice] = useState<string | null>(null);
  const isLiveBackend = isLiveBackendConfigured();
  const isDemoAuthAllowed = !isLiveBackend && isDevelopmentMode();

  const adminRef = useRef<UserModel | null>(admin);
  adminRef.current = admin;

  const logoutPromiseRef = useRef<Promise<void> | null>(null);
  const manualLogoutActiveRef = useRef<boolean>(false);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);
  const clearForbiddenNotice = useCallback(() => setForbiddenNotice(null), []);

  useEffect(() => {
    const unregister = registerAuthHandlers({
      onUnauthorized: ({ message }) => {
        const hadActiveSession =
          isValidAdminUser(adminRef.current) && !manualLogoutActiveRef.current;
        setInMemoryToken(null);
        setAdmin(null);
        setForbiddenNotice(null);
        if (hadActiveSession) {
          setSessionNotice((prev) => prev || message);
        }
      },
      onForbidden: ({ message }) => {
        // Keep active authenticated session intact on 403 Forbidden.
        setForbiddenNotice(message);
      },
    });
    return unregister;
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    (async () => {
      if (isLiveBackend) {
        const verified = await adminService.verifySession(controller.signal);
        if (active) {
          setAdmin(isValidAdminUser(verified) ? verified : null);
        }
      }
      if (active) setIsCheckingSession(false);
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [isLiveBackend]);

  const applyAuthenticatedAdmin = (user: UserModel) => {
    if (!isValidAdminUser(user)) {
      setInMemoryToken(null);
      setAdmin(null);
      throw new Error('Access denied: Active Admin privileges required.');
    }
    resetUnauthorizedGuard();
    manualLogoutActiveRef.current = false;
    setSessionNotice(null);
    setForbiddenNotice(null);
    setAdmin(user);
  };

  const login = async (identifier: string, credential: string) => {
    const res = await adminService.login(identifier, credential);
    applyAuthenticatedAdmin(res.admin);
  };

  const requestLoginChallenge = async (identifier: string, password: string) => {
    return adminService.requestLoginChallenge(identifier, password);
  };

  const verifyLoginOtp = async (challengeToken: string, otp: string) => {
    const res = await adminService.verifyLoginOtp(challengeToken, otp);
    applyAuthenticatedAdmin(res.admin);
  };

  const completeDevelopmentDemoLogin = async (identifier: string) => {
    if (!isDemoAuthAllowed) {
      throw new Error('Development demo bypass is disabled in production builds.');
    }
    const res = await adminService.completeDevelopmentDemoLogin(identifier);
    applyAuthenticatedAdmin(res.admin);
  };

  const updateAdminProfilePreview = (updates: { name: string; email?: string }) => {
    setAdmin((prev) => (prev ? { ...prev, ...updates } : prev));
  };

  const logout = async () => {
    if (logoutPromiseRef.current) {
      return logoutPromiseRef.current;
    }

    manualLogoutActiveRef.current = true;
    // Clear UI session immediately so stale protected screens unmount at once.
    setAdmin(null);
    setForbiddenNotice(null);
    setSessionNotice(null);

    const pending = adminService.logout().finally(() => {
      logoutPromiseRef.current = null;
      manualLogoutActiveRef.current = false;
    });
    logoutPromiseRef.current = pending;
    return pending;
  };

  return (
    <AuthContext.Provider
      value={{
        admin,
        isCheckingSession,
        isLiveBackend,
        isDemoAuthAllowed,
        sessionNotice,
        forbiddenNotice,
        clearSessionNotice,
        clearForbiddenNotice,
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

