import { type NextFunction, type Request, type Response } from 'express';
import { type AuthRepository, toPublicUserDto } from '../modules/auth/auth.repository';
import { type UserRole } from '../modules/auth/auth.types';
import { hashDeviceFingerprint } from '../modules/auth/cryptoService';
import { type JwtService } from '../modules/auth/jwtService';
import { type AuthenticatedRequestContext } from '../types/common';
import { AppError } from '../utils/appError';

export const ADMIN_AUTH_COOKIE_NAME = 'dharride_admin_token';

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = pair.slice(0, eqIndex).trim();
    if (key === name) {
      const value = pair.slice(eqIndex + 1).trim();
      return decodeURIComponent(value);
    }
  }
  return null;
}

export function extractAuthToken(req: Request): string | null {
  const authHeader = req.header('authorization')?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    return token.length > 0 ? token : null;
  }
  const cookieToken = readCookie(req.header('cookie'), ADMIN_AUTH_COOKIE_NAME);
  return cookieToken && cookieToken.trim().length > 0 ? cookieToken.trim() : null;
}

export interface AuthMiddlewareHandlers {
  resolveAccessToken: (token: string) => Promise<AuthenticatedRequestContext>;
  requireAuth: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  optionalAuth: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  requireRole: (
    ...roles: UserRole[]
  ) => (req: Request, res: Response, next: NextFunction) => void;
  requireAdminTwoFactor: (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => void;
  requireRecentStepUp: (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => void;
}

export function createAuthMiddleware(options: {
  jwtService: JwtService;
  authRepo: AuthRepository;
  adminStepUpTtlSeconds: number;
}): AuthMiddlewareHandlers {
  const { jwtService, authRepo, adminStepUpTtlSeconds } = options;

  const resolveAccessToken = async (
    token: string,
  ): Promise<AuthenticatedRequestContext> => {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new AppError(
        'Authentication required.',
        401,
        'UNAUTHORIZED',
      );
    }

    const payload = jwtService.verifyAccessToken(cleanToken);
    const [session, user] = await Promise.all([
      authRepo.findSessionById(payload.sid),
      authRepo.findUserById(payload.sub),
    ]);

    if (
      !session ||
      session.status !== 'active' ||
      session.userId !== payload.sub ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw new AppError(
        'Session is invalid or has been revoked. Please sign in again.',
        401,
        'SESSION_REVOKED',
      );
    }

    if (!user) {
      throw new AppError('Account not found.', 401, 'UNAUTHORIZED');
    }

    if (user.isSuspended) {
      await authRepo.revokeAllUserSessions(user.id, 'account_suspended');
      throw new AppError(
        'This account has been suspended.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }

    if (user.role !== payload.role || session.role !== user.role) {
      throw new AppError(
        'Session role does not match authoritative account role.',
        403,
        'FORBIDDEN',
      );
    }

    return {
      userId: user.id,
      role: user.role,
      sessionId: session.id,
      familyId: session.familyId,
      deviceHash: session.deviceHash,
      amr: session.amr,
      stepUpAt: session.stepUpAt
        ? Math.floor(session.stepUpAt.getTime() / 1000)
        : undefined,
      user: toPublicUserDto(user),
    };
  };

  const resolveContextFromRequest = async (req: Request): Promise<void> => {
    const token = extractAuthToken(req);
    if (!token) {
      throw new AppError(
        'Authentication required.',
        401,
        'UNAUTHORIZED',
      );
    }

    req.auth = await resolveAccessToken(token);
  };

  const requireAuth = async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await resolveContextFromRequest(req);
      next();
    } catch (error) {
      next(error);
    }
  };

  const optionalAuth = async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const token = extractAuthToken(req);
    if (!token) {
      next();
      return;
    }
    try {
      await resolveContextFromRequest(req);
    } catch {
      // Ignore stale/expired tokens on optional endpoints such as logout.
    }
    next();
  };

  const requireRole = (...roles: UserRole[]) => {
    return function roleGuard(
      req: Request,
      _res: Response,
      next: NextFunction,
    ): void {
      if (!req.auth) {
        next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
        return;
      }
      if (!roles.includes(req.auth.role)) {
        next(
          new AppError(
            'Access denied: insufficient permissions for this resource.',
            403,
            'FORBIDDEN',
          ),
        );
        return;
      }
      next();
    };
  };

  const requireAdminTwoFactor = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!req.auth) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }
    if (
      req.auth.role !== 'admin' ||
      !req.auth.amr.includes('pwd') ||
      !req.auth.amr.includes('otp')
    ) {
      next(
        new AppError(
          'Mandatory Admin two-factor verification is required.',
          403,
          'ADMIN_2FA_REQUIRED',
        ),
      );
      return;
    }
    next();
  };

  const requireRecentStepUp = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!req.auth) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }
    const headerFingerprint = req.header('x-device-fingerprint');
    const requestDeviceHash = hashDeviceFingerprint(headerFingerprint);
    if (req.auth.deviceHash && requestDeviceHash !== req.auth.deviceHash) {
      next(
        new AppError(
          'Device mismatch detected. Complete 2FA step-up verification before performing this action.',
          403,
          'STEP_UP_2FA_REQUIRED',
        ),
      );
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !req.auth.stepUpAt ||
      nowSec - req.auth.stepUpAt > adminStepUpTtlSeconds
    ) {
      next(
        new AppError(
          'Fresh 2FA step-up verification is required for this sensitive action.',
          403,
          'STEP_UP_2FA_REQUIRED',
        ),
      );
      return;
    }
    next();
  };

  return {
    resolveAccessToken,
    requireAuth,
    optionalAuth,
    requireRole,
    requireAdminTwoFactor,
    requireRecentStepUp,
  };
}

