import crypto from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { AppError } from '../../utils/appError';
import { type AuthMethod, type AuthTokenBundle, type UserRole } from './auth.types';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  sid: string;
  fid: string;
  jti: string;
  amr: AuthMethod[];
  dvh?: string;
  stepUpAt?: number;
  typ: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  fid: string;
  jti: string;
  typ: 'refresh';
}

export interface VerifiedPhoneTokenPayload {
  phone: string;
  jti: string;
  typ: 'verified_phone';
}

export interface AdminChallengeTokenPayload {
  sub: string;
  cid: string;
  purpose: 'admin_2fa' | 'admin_step_up';
  dvh?: string;
  isNewDevice: boolean;
  typ: 'admin_2fa_challenge';
}

export interface JwtServiceOptions {
  jwtAccessSecret?: string;
  jwtRefreshSecret?: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
}

const ISSUER = 'dharride-api';
const AUDIENCES = {
  access: 'dharride-app-access',
  refresh: 'dharride-app-refresh',
  verifiedPhone: 'dharride-verified-phone',
  adminChallenge: 'dharride-admin-challenge',
} as const;

const VALID_ROLES = new Set<UserRole>(['customer', 'driver', 'admin']);
const VALID_AUTH_METHODS = new Set<AuthMethod>(['otp', 'pwd']);

export class JwtService {
  private readonly accessSecret?: string;
  private readonly refreshSecret?: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;

  constructor(options: JwtServiceOptions) {
    this.accessSecret = options.jwtAccessSecret;
    this.refreshSecret = options.jwtRefreshSecret;
    this.accessTtlSeconds = options.accessTokenTtlSeconds;
    this.refreshTtlSeconds = options.refreshTokenTtlSeconds;
  }

  private requireAccessSecret(): string {
    if (!this.accessSecret) {
      throw new AppError(
        'Authentication token signing secret is not configured.',
        503,
        'AUTH_SECRETS_NOT_CONFIGURED',
      );
    }
    return this.accessSecret;
  }

  private requireRefreshSecret(): string {
    if (!this.refreshSecret) {
      throw new AppError(
        'Refresh token signing secret is not configured.',
        503,
        'AUTH_SECRETS_NOT_CONFIGURED',
      );
    }
    return this.refreshSecret;
  }

  public issueSessionTokens(params: {
    userId: string;
    role: UserRole;
    sessionId: string;
    familyId: string;
    amr: AuthMethod[];
    deviceHash?: string;
    stepUpAt?: Date;
  }): AuthTokenBundle & { refreshJti: string } {
    const accessSecret = this.requireAccessSecret();
    const refreshSecret = this.requireRefreshSecret();

    const nowMs = Date.now();
    const accessJti = crypto.randomUUID();
    const refreshJti = crypto.randomUUID();

    const accessPayload: AccessTokenPayload = {
      sub: params.userId,
      role: params.role,
      sid: params.sessionId,
      fid: params.familyId,
      jti: accessJti,
      amr: params.amr,
      ...(params.deviceHash ? { dvh: params.deviceHash } : {}),
      ...(params.stepUpAt
        ? { stepUpAt: Math.floor(params.stepUpAt.getTime() / 1000) }
        : {}),
      typ: 'access',
    };

    const refreshPayload: RefreshTokenPayload = {
      sub: params.userId,
      sid: params.sessionId,
      fid: params.familyId,
      jti: refreshJti,
      typ: 'refresh',
    };

    const accessToken = jwt.sign(accessPayload, accessSecret, {
      expiresIn: this.accessTtlSeconds,
      issuer: ISSUER,
      audience: AUDIENCES.access,
      algorithm: 'HS256',
    });

    const refreshToken = jwt.sign(refreshPayload, refreshSecret, {
      expiresIn: this.refreshTtlSeconds,
      issuer: ISSUER,
      audience: AUDIENCES.refresh,
      algorithm: 'HS256',
    });

    return {
      accessToken,
      refreshToken,
      refreshJti,
      expiresAt: new Date(nowMs + this.accessTtlSeconds * 1000).toISOString(),
      refreshExpiresAt: new Date(
        nowMs + this.refreshTtlSeconds * 1000,
      ).toISOString(),
    };
  }

  public verifyAccessToken(token: string): AccessTokenPayload {
    const secret = this.requireAccessSecret();
    const decoded = this.verifyJwt(
      token,
      secret,
      AUDIENCES.access,
      'UNAUTHORIZED',
    );
    if (
      decoded.typ !== 'access' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.fid !== 'string' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.role !== 'string' ||
      !VALID_ROLES.has(decoded.role as UserRole) ||
      !Array.isArray(decoded.amr) ||
      decoded.amr.length === 0 ||
      !decoded.amr.every(
        (m) => typeof m === 'string' && VALID_AUTH_METHODS.has(m as AuthMethod),
      )
    ) {
      throw new AppError('Invalid access token.', 401, 'UNAUTHORIZED');
    }
    return decoded as unknown as AccessTokenPayload;
  }

  public verifyRefreshToken(token: string): RefreshTokenPayload {
    const secret = this.requireRefreshSecret();
    const decoded = this.verifyJwt(
      token,
      secret,
      AUDIENCES.refresh,
      'REFRESH_TOKEN_INVALID',
    );
    if (
      decoded.typ !== 'refresh' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.fid !== 'string' ||
      typeof decoded.jti !== 'string'
    ) {
      throw new AppError('Invalid refresh token.', 401, 'REFRESH_TOKEN_INVALID');
    }
    return decoded as unknown as RefreshTokenPayload;
  }

  public issueVerifiedPhoneToken(phone: string): string {
    const secret = this.requireAccessSecret();
    const payload: VerifiedPhoneTokenPayload = {
      phone,
      jti: crypto.randomUUID(),
      typ: 'verified_phone',
    };
    return jwt.sign(payload, secret, {
      expiresIn: 600,
      issuer: ISSUER,
      audience: AUDIENCES.verifiedPhone,
      algorithm: 'HS256',
    });
  }

  public verifyVerifiedPhoneToken(token: string): VerifiedPhoneTokenPayload {
    const secret = this.requireAccessSecret();
    const decoded = this.verifyJwt(
      token,
      secret,
      AUDIENCES.verifiedPhone,
      'VERIFIED_PHONE_TOKEN_INVALID',
    );
    if (
      decoded.typ !== 'verified_phone' ||
      typeof decoded.phone !== 'string' ||
      typeof decoded.jti !== 'string'
    ) {
      throw new AppError(
        'Phone verification token is invalid or expired.',
        401,
        'VERIFIED_PHONE_TOKEN_INVALID',
      );
    }
    return decoded as unknown as VerifiedPhoneTokenPayload;
  }

  public issueAdminChallengeToken(params: {
    userId: string;
    challengeId: string;
    purpose: 'admin_2fa' | 'admin_step_up';
    deviceHash?: string;
    isNewDevice: boolean;
    ttlSeconds: number;
  }): string {
    const secret = this.requireAccessSecret();
    const payload: AdminChallengeTokenPayload = {
      sub: params.userId,
      cid: params.challengeId,
      purpose: params.purpose,
      ...(params.deviceHash ? { dvh: params.deviceHash } : {}),
      isNewDevice: params.isNewDevice,
      typ: 'admin_2fa_challenge',
    };
    return jwt.sign(payload, secret, {
      expiresIn: params.ttlSeconds,
      issuer: ISSUER,
      audience: AUDIENCES.adminChallenge,
      algorithm: 'HS256',
    });
  }

  public verifyAdminChallengeToken(token: string): AdminChallengeTokenPayload {
    const secret = this.requireAccessSecret();
    const decoded = this.verifyJwt(
      token,
      secret,
      AUDIENCES.adminChallenge,
      'CHALLENGE_TOKEN_INVALID',
    );
    if (
      decoded.typ !== 'admin_2fa_challenge' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.cid !== 'string' ||
      (decoded.purpose !== 'admin_2fa' && decoded.purpose !== 'admin_step_up')
    ) {
      throw new AppError(
        '2FA challenge token is invalid or expired.',
        401,
        'CHALLENGE_TOKEN_INVALID',
      );
    }
    return decoded as unknown as AdminChallengeTokenPayload;
  }

  private verifyJwt(
    token: string,
    secret: string,
    audience: string,
    errorCode: string,
  ): JwtPayload {
    try {
      const verified = jwt.verify(token, secret, {
        issuer: ISSUER,
        audience,
        algorithms: ['HS256'],
      });
      if (typeof verified === 'string' || !verified) {
        throw new AppError('Invalid authentication token.', 401, errorCode);
      }
      return verified;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof jwt.TokenExpiredError) {
        throw new AppError('Authentication token has expired.', 401, errorCode);
      }
      throw new AppError('Invalid authentication token.', 401, errorCode);
    }
  }
}

