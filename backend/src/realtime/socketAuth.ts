import { type Socket } from 'socket.io';
import { type Logger, sanitizeLogString } from '../logs/logger';
import {
  ADMIN_AUTH_COOKIE_NAME,
  type AuthMiddlewareHandlers,
} from '../middleware/authMiddleware';
import { type DriverProfileRecord } from '../modules/drivers/driver.types';
import { type AuthenticatedRequestContext } from '../types/common';
import { AppError } from '../utils/appError';

export interface AuthenticatedSocketData {
  auth: AuthenticatedRequestContext;
  accessToken: string;
  driverId?: string;
}

export type AuthenticatedSocket = Socket & {
  data: AuthenticatedSocketData;
};

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const pair of cookieHeader.split(';')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function extractSocketAccessToken(socket: Socket): string | null {
  const handshakeAuth = socket.handshake.auth as Record<string, unknown> | undefined;
  const authToken =
    typeof handshakeAuth?.token === 'string'
      ? handshakeAuth.token.trim()
      : '';
  if (authToken) {
    return authToken.replace(/^Bearer\s+/i, '').trim() || null;
  }

  const rawAuthHeader = socket.handshake.headers.authorization;
  if (typeof rawAuthHeader === 'string' && /^Bearer\s+/i.test(rawAuthHeader.trim())) {
    const token = rawAuthHeader.trim().replace(/^Bearer\s+/i, '').trim();
    if (token) {
      return token;
    }
  }

  const cookieToken = readCookie(
    socket.handshake.headers.cookie,
    ADMIN_AUTH_COOKIE_NAME,
  );
  return cookieToken && cookieToken.trim().length > 0 ? cookieToken.trim() : null;
}

export function createSocketAuthMiddleware(options: {
  authMiddleware: AuthMiddlewareHandlers;
  findDriverByUserId?: (userId: string) => Promise<DriverProfileRecord | null>;
  logger: Logger;
}) {
  return async (socket: Socket, next: (err?: Error) => void): Promise<void> => {
    try {
      const token = extractSocketAccessToken(socket);
      if (!token) {
        next(
          Object.assign(new Error('Authentication required.'), {
            data: { code: 'UNAUTHORIZED' },
          }),
        );
        return;
      }

      const auth = await options.authMiddleware.resolveAccessToken(token);

      if (
        auth.role === 'admin' &&
        (!auth.amr.includes('pwd') || !auth.amr.includes('otp'))
      ) {
        next(
          Object.assign(
            new Error('Mandatory Admin two-factor verification is required.'),
            {
              data: { code: 'ADMIN_2FA_REQUIRED' },
            },
          ),
        );
        return;
      }

      let driverId: string | undefined;
      if (auth.role === 'driver' && options.findDriverByUserId) {
        const driver = await options.findDriverByUserId(auth.userId);
        if (driver?.isSuspended) {
          next(
            Object.assign(new Error('This driver account has been suspended.'), {
              data: { code: 'ACCOUNT_SUSPENDED' },
            }),
          );
          return;
        }
        driverId = driver?.id;
      }

      socket.data.auth = auth;
      socket.data.accessToken = token;
      socket.data.driverId = driverId;
      next();
    } catch (error) {
      const appErr =
        error instanceof AppError
          ? error
          : new AppError('Unauthorized Socket connection.', 401, 'UNAUTHORIZED');
      options.logger.warn('Rejected Socket.IO connection during auth', {
        socketId: socket.id,
        code: appErr.code,
        reason: sanitizeLogString(appErr.message),
      });
      next(
        Object.assign(new Error(appErr.message), {
          data: { code: appErr.code },
        }),
      );
    }
  };
}

export async function revalidateSocketSession(params: {
  socket: AuthenticatedSocket;
  authMiddleware: AuthMiddlewareHandlers;
  logger: Logger;
}): Promise<AuthenticatedRequestContext | null> {
  const token = params.socket.data.accessToken;
  if (!token) {
    params.socket.disconnect(true);
    return null;
  }

  try {
    const auth = await params.authMiddleware.resolveAccessToken(token);
    if (
      auth.role === 'admin' &&
      (!auth.amr.includes('pwd') || !auth.amr.includes('otp'))
    ) {
      setImmediate(() => params.socket.disconnect(true));
      return null;
    }
    params.socket.data.auth = auth;
    return auth;
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'UNAUTHORIZED';
    params.logger.warn('Disconnected Socket.IO client after session revalidation failure', {
      socketId: params.socket.id,
      userId: params.socket.data.auth?.userId,
      code,
    });
    setImmediate(() => params.socket.disconnect(true));
    return null;
  }
}

