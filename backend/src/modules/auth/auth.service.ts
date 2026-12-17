import crypto from 'node:crypto';
import { type Logger } from '../../logs/logger';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import { type AuthRepository, toPublicUserDto } from './auth.repository';
import {
  type AppLanguage,
  type AuthMethod,
  type AuthTokenBundle,
  type OtpRecord,
  type PublicUserDto,
} from './auth.types';
import {
  generateAlphabeticOtp,
  generateOpaqueId,
  hashDeviceFingerprint,
  hashOtp,
  maskPhoneNumber,
  normalizeIndianPhone,
  sha256Hex,
  verifyOtpDigest,
  verifyPassword,
} from './cryptoService';
import { type JwtService } from './jwtService';
import { type OtpStore } from './otpRedisStore';
import { type SmsGatewayAdapter } from './smsGateway';

export interface AuthPolicyConfig {
  otpHashSecret?: string;
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  otpMaxAttempts: number;
  refreshTokenTtlSeconds: number;
  adminStepUpTtlSeconds: number;
}

export class AuthService {
  private readonly authRepo: AuthRepository;
  private readonly otpStore: OtpStore;
  private readonly smsGateway: SmsGatewayAdapter;
  private readonly jwtService: JwtService;
  private readonly logger: Logger;
  private readonly policy: AuthPolicyConfig;
  private onSessionInvalidated?: (params: {
    userId?: string;
    sessionId?: string;
    reason: string;
  }) => Promise<void> | void;

  constructor(options: {
    authRepo: AuthRepository;
    otpStore: OtpStore;
    smsGateway: SmsGatewayAdapter;
    jwtService: JwtService;
    logger: Logger;
    policy: AuthPolicyConfig;
    onSessionInvalidated?: (params: {
      userId?: string;
      sessionId?: string;
      reason: string;
    }) => Promise<void> | void;
  }) {
    this.authRepo = options.authRepo;
    this.otpStore = options.otpStore;
    this.smsGateway = options.smsGateway;
    this.jwtService = options.jwtService;
    this.logger = options.logger;
    this.policy = options.policy;
    this.onSessionInvalidated = options.onSessionInvalidated;
  }

  public setSessionInvalidatedHook(
    hook: (params: {
      userId?: string;
      sessionId?: string;
      reason: string;
    }) => Promise<void> | void,
  ): void {
    this.onSessionInvalidated = hook;
  }

  private requireOtpSecret(): string {
    if (!this.policy.otpHashSecret) {
      throw new AppError(
        'OTP security configuration is unavailable.',
        503,
        'AUTH_SECRETS_NOT_CONFIGURED',
      );
    }
    return this.policy.otpHashSecret;
  }

  private async enforceRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
    errorMessage = 'Too many authentication attempts. Please wait before trying again.',
  ): Promise<void> {
    const result = await this.otpStore.consumeRateLimit(
      scope,
      identifier,
      limit,
      windowSeconds,
    );
    if (!result.allowed) {
      throw new AppError(
        errorMessage,
        429,
        'RATE_LIMIT_EXCEEDED',
        true,
        result.retryAfterSeconds,
      );
    }
  }

  private async createPersistedSession(params: {
    userId: string;
    role: PublicUserDto['role'];
    amr: AuthMethod[];
    deviceHash?: string;
    stepUpAt?: Date;
  }): Promise<{ sessionId: string; tokens: AuthTokenBundle }> {
    const sessionId = this.authRepo.generateSessionId();
    const familyId = generateOpaqueId();

    const issued = this.jwtService.issueSessionTokens({
      userId: params.userId,
      role: params.role,
      sessionId,
      familyId,
      amr: params.amr,
      deviceHash: params.deviceHash,
      stepUpAt: params.stepUpAt,
    });

    await this.authRepo.createSession({
      sessionId,
      userId: params.userId,
      role: params.role,
      familyId,
      currentTokenIdHash: sha256Hex(issued.refreshJti),
      deviceHash: params.deviceHash,
      amr: params.amr,
      stepUpAt: params.stepUpAt,
      expiresAt: new Date(issued.refreshExpiresAt),
    });

    return {
      sessionId,
      tokens: {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresAt: issued.expiresAt,
        refreshExpiresAt: issued.refreshExpiresAt,
      },
    };
  }

  public async sendAppOtp(params: {
    phone: string;
    ipAddress: string;
  }): Promise<{
    maskedPhone: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
    maxAttempts: number;
  }> {
    const normalizedPhone = normalizeIndianPhone(params.phone);

    await this.enforceRateLimit(
      'otp_send_ip',
      params.ipAddress,
      20,
      900,
      'Too many OTP requests from this network. Please try again later.',
    );

    if (!this.smsGateway.isConfigured) {
      throw new AppError(
        'SMS gateway is not configured yet. OTP delivery is currently unavailable.',
        503,
        'SERVICE_UNAVAILABLE',
      );
    }

    let lockToken: string | undefined;
    if (this.otpStore.acquireOtpCooldownLock) {
      const lock = await this.otpStore.acquireOtpCooldownLock(
        'app_login',
        normalizedPhone,
        this.policy.otpResendCooldownSeconds,
      );
      if (!lock.acquired) {
        throw new AppError(
          `Please wait ${lock.retryAfterSeconds} second(s) before requesting a new OTP.`,
          429,
          'OTP_RESEND_COOLDOWN',
          true,
          lock.retryAfterSeconds,
        );
      }
      lockToken = lock.lockToken;
    } else {
      const existing = await this.otpStore.getOtpRecord('app_login', normalizedPhone);
      const now = Date.now();
      if (existing && now < existing.resendAvailableAtMs) {
        const remaining = Math.max(
          1,
          Math.ceil((existing.resendAvailableAtMs - now) / 1000),
        );
        throw new AppError(
          `Please wait ${remaining} second(s) before requesting a new OTP.`,
          429,
          'OTP_RESEND_COOLDOWN',
          true,
          remaining,
        );
      }
    }

    try {
      await this.enforceRateLimit(
        'otp_send_phone',
        normalizedPhone,
        5,
        900,
        'Maximum OTP requests reached for this number. Please try again later.',
      );
    } catch (rateLimitError) {
      if (lockToken) {
        await this.otpStore.releaseOtpCooldownLock?.(
          'app_login',
          normalizedPhone,
          lockToken,
        );
      }
      throw rateLimitError;
    }

    const now = Date.now();
    const otpSecret = this.requireOtpSecret();
    const otp = generateAlphabeticOtp(6);
    const otpHash = hashOtp(otpSecret, 'app_login', normalizedPhone, otp);

    const record: OtpRecord = {
      otpHash,
      purpose: 'app_login',
      subjectKey: normalizedPhone,
      attempts: 0,
      maxAttempts: this.policy.otpMaxAttempts,
      issuedAtMs: now,
      resendAvailableAtMs: now + this.policy.otpResendCooldownSeconds * 1000,
      expiresAtMs: now + this.policy.otpTtlSeconds * 1000,
    };

    await this.otpStore.saveOtpRecord(record, this.policy.otpTtlSeconds);

    try {
      const dispatch = await this.smsGateway.sendOtp({
        phone: normalizedPhone,
        otp,
        purpose: 'app_login',
        ttlSeconds: this.policy.otpTtlSeconds,
      });
      if (!dispatch.accepted) {
        throw new AppError(
          'Unable to deliver OTP via SMS gateway.',
          503,
          'SERVICE_UNAVAILABLE',
        );
      }
    } catch (error) {
      await this.otpStore.deleteOtpRecord('app_login', normalizedPhone);
      const isAmbiguousOutcome =
        error instanceof AppError &&
        (error.code === 'SMS_DISPATCH_TIMEOUT' ||
          error.code === 'SMS_DISPATCH_AMBIGUOUS');
      if (!isAmbiguousOutcome) {
        if (lockToken) {
          await this.otpStore.releaseOtpCooldownLock?.(
            'app_login',
            normalizedPhone,
            lockToken,
          );
        }
        await this.otpStore.refundRateLimitSlot?.('otp_send_phone', normalizedPhone);
      }
      throw error;
    }

    return {
      maskedPhone: maskPhoneNumber(normalizedPhone),
      otpExpiresInSeconds: this.policy.otpTtlSeconds,
      resendCooldownSeconds: this.policy.otpResendCooldownSeconds,
      maxAttempts: this.policy.otpMaxAttempts,
    };
  }

  public async verifyAppOtp(params: {
    phone: string;
    otp: string;
    deviceFingerprint?: string;
    ipAddress: string;
  }): Promise<
    | { exists: false; verifiedPhoneToken: string }
    | ({ exists: true; user: PublicUserDto } & AuthTokenBundle)
  > {
    const normalizedPhone = normalizeIndianPhone(params.phone);

    await this.enforceRateLimit(
      'otp_verify_ip',
      params.ipAddress,
      30,
      900,
      'Too many OTP verification attempts. Please try again later.',
    );

    const record = await this.otpStore.getOtpRecord('app_login', normalizedPhone);
    if (!record || Date.now() > record.expiresAtMs) {
      if (record) {
        await this.otpStore.deleteOtpRecord('app_login', normalizedPhone);
      }
      throw new AppError(
        'OTP has expired or was not requested. Please request a new OTP.',
        401,
        'OTP_EXPIRED',
      );
    }

    if (record.attempts >= record.maxAttempts) {
      await this.otpStore.deleteOtpRecord('app_login', normalizedPhone);
      throw new AppError(
        'Maximum OTP verification attempts exceeded. Please request a new OTP.',
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
      );
    }

    const otpSecret = this.requireOtpSecret();
    const isValid = verifyOtpDigest(
      otpSecret,
      'app_login',
      normalizedPhone,
      params.otp.trim(),
      record.otpHash,
    );

    if (!isValid) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= record.maxAttempts) {
        await this.otpStore.deleteOtpRecord('app_login', normalizedPhone);
        throw new AppError(
          'Maximum OTP verification attempts exceeded. Please request a new OTP.',
          429,
          'OTP_MAX_ATTEMPTS_EXCEEDED',
        );
      }
      await this.otpStore.updateOtpRecord({
        ...record,
        attempts: nextAttempts,
      });
      throw new AppError(
        'Invalid OTP entered. Please check and try again.',
        401,
        'INVALID_OTP',
      );
    }

    // Single-use guarantee: consume OTP immediately before account lookup.
    await this.otpStore.deleteOtpRecord('app_login', normalizedPhone);

    const existingUser = await this.authRepo.findUserByPhone(normalizedPhone);
    if (!existingUser) {
      const verifiedPhoneToken =
        this.jwtService.issueVerifiedPhoneToken(normalizedPhone);
      return {
        exists: false,
        verifiedPhoneToken,
      };
    }

    if (existingUser.role === 'admin') {
      throw new AppError(
        'Admin accounts must authenticate through the Admin 2FA login portal.',
        403,
        'ADMIN_LOGIN_REQUIRED',
      );
    }

    if (existingUser.isSuspended) {
      throw new AppError(
        'This account has been suspended. Please contact DharRide support.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }

    const deviceHash = hashDeviceFingerprint(params.deviceFingerprint);
    const { tokens } = await this.createPersistedSession({
      userId: existingUser.id,
      role: existingUser.role,
      amr: ['otp'],
      deviceHash,
    });

    this.logger.info('App user authenticated via OTP', {
      userId: existingUser.id,
      role: existingUser.role,
    });

    return {
      exists: true,
      user: toPublicUserDto(existingUser),
      ...tokens,
    };
  }

  public async registerCustomer(params: {
    verifiedPhoneToken: string;
    name: string;
    language: AppLanguage;
    deviceFingerprint?: string;
  }): Promise<{ user: PublicUserDto } & AuthTokenBundle> {
    const tokenPayload = this.jwtService.verifyVerifiedPhoneToken(
      params.verifiedPhoneToken,
    );
    const normalizedPhone = normalizeIndianPhone(tokenPayload.phone);

    const existing = await this.authRepo.findUserByPhone(normalizedPhone);
    if (existing) {
      throw new AppError(
        'An account with this mobile number already exists.',
        409,
        'ACCOUNT_ALREADY_EXISTS',
      );
    }

    const createdUser = await this.authRepo.createCustomerUser({
      name: params.name.trim(),
      phone: normalizedPhone,
      language: params.language,
    });

    const deviceHash = hashDeviceFingerprint(params.deviceFingerprint);
    const { tokens } = await this.createPersistedSession({
      userId: createdUser.id,
      role: 'customer',
      amr: ['otp'],
      deviceHash,
    });

    this.logger.info('Customer account registered', {
      userId: createdUser.id,
      role: createdUser.role,
    });

    return {
      user: toPublicUserDto(createdUser),
      ...tokens,
    };
  }

  public async refreshTokens(params: {
    refreshToken: string;
  }): Promise<AuthTokenBundle> {
    const payload = this.jwtService.verifyRefreshToken(params.refreshToken);
    const session = await this.authRepo.findSessionByFamilyId(payload.fid);

    if (!session || session.userId !== payload.sub || session.id !== payload.sid) {
      throw new AppError('Refresh session is invalid.', 401, 'REFRESH_TOKEN_INVALID');
    }

    if (session.status === 'compromised') {
      throw new AppError(
        'Session was revoked due to token reuse detection. Please sign in again.',
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
      );
    }

    if (session.status !== 'active') {
      throw new AppError(
        'Session has been logged out. Please sign in again.',
        401,
        'SESSION_REVOKED',
      );
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.authRepo.revokeSessionById(session.id, 'refresh_token_expired');
      throw new AppError(
        'Session has expired. Please sign in again.',
        401,
        'REFRESH_TOKEN_EXPIRED',
      );
    }

    const presentedHash = sha256Hex(payload.jti);
    const expectedBuf = Buffer.from(session.currentTokenIdHash, 'hex');
    const actualBuf = Buffer.from(presentedHash, 'hex');
    const matchesCurrent =
      expectedBuf.length === actualBuf.length &&
      expectedBuf.length > 0 &&
      crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!matchesCurrent) {
      await this.authRepo.markSessionCompromised(
        session.familyId,
        'refresh_token_reuse_detected',
      );
      this.logger.warn('Refresh token reuse detected; session family revoked', {
        userId: session.userId,
        sessionId: session.id,
        familyId: session.familyId,
      });
      throw new AppError(
        'Security alert: refresh token reuse detected. Please sign in again.',
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
      );
    }

    const user = await this.authRepo.findUserById(session.userId);
    if (!user) {
      await this.authRepo.revokeSessionById(session.id, 'user_not_found');
      throw new AppError('Account no longer exists.', 401, 'UNAUTHORIZED');
    }

    if (user.isSuspended) {
      await this.authRepo.revokeAllUserSessions(user.id, 'account_suspended');
      throw new AppError(
        'This account has been suspended.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }

    const rotated = this.jwtService.issueSessionTokens({
      userId: user.id,
      role: user.role,
      sessionId: session.id,
      familyId: session.familyId,
      amr: session.amr,
      deviceHash: session.deviceHash,
      stepUpAt: session.stepUpAt,
    });

    const swapped = await this.authRepo.rotateSessionTokenIfMatch({
      sessionId: session.id,
      expectedTokenIdHash: presentedHash,
      nextTokenIdHash: sha256Hex(rotated.refreshJti),
      nextExpiresAt: new Date(rotated.refreshExpiresAt),
    });

    if (!swapped) {
      await this.authRepo.markSessionCompromised(
        session.familyId,
        'refresh_token_concurrent_or_stale_replay',
      );
      this.logger.warn(
        'Concurrent or replayed refresh rotation rejected; session family revoked',
        {
          userId: session.userId,
          sessionId: session.id,
          familyId: session.familyId,
        },
      );
      throw new AppError(
        'Security alert: refresh token reuse detected. Please sign in again.',
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
      );
    }

    return {
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresAt: rotated.expiresAt,
      refreshExpiresAt: rotated.refreshExpiresAt,
    };
  }

  public async logout(params: {
    auth?: AuthenticatedRequestContext;
    refreshToken?: string;
  }): Promise<void> {
    if (params.auth) {
      await this.authRepo.revokeSessionById(params.auth.sessionId, 'user_logout');
      await this.onSessionInvalidated?.({
        userId: params.auth.userId,
        sessionId: params.auth.sessionId,
        reason: 'user_logout',
      });
      this.logger.info('User session logged out', {
        userId: params.auth.userId,
        sessionId: params.auth.sessionId,
      });
      return;
    }

    if (params.refreshToken) {
      try {
        const payload = this.jwtService.verifyRefreshToken(params.refreshToken);
        await this.authRepo.revokeSessionById(payload.sid, 'user_logout');
        await this.onSessionInvalidated?.({
          userId: payload.sub,
          sessionId: payload.sid,
          reason: 'user_logout',
        });
      } catch {
        // Logout idempotently succeeds even if the client token was already invalid/expired.
      }
    }
  }

  public async logoutAll(userId: string): Promise<void> {
    await this.authRepo.revokeAllUserSessions(userId, 'logout_all_devices');
    await this.onSessionInvalidated?.({
      userId,
      reason: 'logout_all_devices',
    });
    this.logger.info('All active sessions revoked for user', { userId });
  }

  public async requestAdminLoginChallenge(params: {
    identifier: string;
    password: string;
    deviceFingerprint?: string;
    ipAddress: string;
  }): Promise<{
    challengeToken: string;
    maskedPhone: string;
    otpExpiresInSeconds: number;
    maxAttempts: number;
    mode: 'live_backend';
    isNewDevice: boolean;
  }> {
    await this.enforceRateLimit(
      'admin_login_ip',
      params.ipAddress,
      15,
      900,
      'Too many Admin login attempts. Please wait before trying again.',
    );
    await this.enforceRateLimit(
      'admin_login_id',
      params.identifier.trim().toLowerCase(),
      10,
      900,
      'Too many login attempts for this Admin account. Please try again later.',
    );

    const admin = await this.authRepo.findAdminByIdentifier(params.identifier);
    if (!admin || admin.role !== 'admin' || !admin.passwordHash) {
      throw new AppError(
        'Invalid Admin credentials.',
        401,
        'INVALID_ADMIN_CREDENTIALS',
      );
    }

    const passwordValid = await verifyPassword(params.password, admin.passwordHash);
    if (!passwordValid) {
      throw new AppError(
        'Invalid Admin credentials.',
        401,
        'INVALID_ADMIN_CREDENTIALS',
      );
    }

    if (admin.isSuspended) {
      throw new AppError(
        'This Admin account has been suspended.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }

    const deviceHash = hashDeviceFingerprint(params.deviceFingerprint);
    const isNewDevice = Boolean(
      !deviceHash || !admin.knownDeviceHashes.includes(deviceHash),
    );

    if (!this.smsGateway.isConfigured) {
      throw new AppError(
        'SMS gateway is not configured yet. Admin 2FA OTP delivery is currently unavailable.',
        503,
        'SERVICE_UNAVAILABLE',
      );
    }

    const challengeId = generateOpaqueId();
    const otpSecret = this.requireOtpSecret();
    const otp = generateAlphabeticOtp(6);
    const now = Date.now();

    const record: OtpRecord = {
      otpHash: hashOtp(otpSecret, 'admin_2fa', challengeId, otp),
      purpose: 'admin_2fa',
      subjectKey: challengeId,
      challengeId,
      userId: admin.id,
      deviceHash,
      isNewDevice,
      attempts: 0,
      maxAttempts: this.policy.otpMaxAttempts,
      issuedAtMs: now,
      resendAvailableAtMs: now + this.policy.otpResendCooldownSeconds * 1000,
      expiresAtMs: now + this.policy.otpTtlSeconds * 1000,
    };

    await this.otpStore.saveOtpRecord(record, this.policy.otpTtlSeconds);

    try {
      const dispatch = await this.smsGateway.sendOtp({
        phone: admin.phone,
        otp,
        purpose: 'admin_2fa',
        ttlSeconds: this.policy.otpTtlSeconds,
      });
      if (!dispatch.accepted) {
        throw new AppError(
          'Unable to deliver Admin 2FA OTP via SMS gateway.',
          503,
          'SERVICE_UNAVAILABLE',
        );
      }
    } catch (error) {
      await this.otpStore.deleteOtpRecord('admin_2fa', challengeId);
      throw error;
    }

    const challengeToken = this.jwtService.issueAdminChallengeToken({
      userId: admin.id,
      challengeId,
      purpose: 'admin_2fa',
      deviceHash,
      isNewDevice,
      ttlSeconds: this.policy.otpTtlSeconds,
    });

    return {
      challengeToken,
      maskedPhone: maskPhoneNumber(admin.phone),
      otpExpiresInSeconds: this.policy.otpTtlSeconds,
      maxAttempts: this.policy.otpMaxAttempts,
      mode: 'live_backend',
      isNewDevice,
    };
  }

  public async resendAdminLoginOtp(params: {
    challengeToken: string;
    ipAddress: string;
  }): Promise<{
    maskedPhone: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
  }> {
    await this.enforceRateLimit('admin_resend_ip', params.ipAddress, 15, 900);

    const payload = this.jwtService.verifyAdminChallengeToken(params.challengeToken);
    const existing = await this.otpStore.getOtpRecord(payload.purpose, payload.cid);
    const now = Date.now();

    if (!existing || existing.userId !== payload.sub) {
      throw new AppError(
        '2FA challenge has expired. Please restart login.',
        401,
        'OTP_EXPIRED',
      );
    }

    if (now < existing.resendAvailableAtMs) {
      throw new AppError(
        'Please wait for the cooldown before requesting another OTP.',
        429,
        'OTP_RESEND_COOLDOWN',
      );
    }

    const admin = await this.authRepo.findUserById(payload.sub);
    if (!admin || admin.role !== 'admin' || admin.isSuspended) {
      throw new AppError('Admin account is unavailable.', 403, 'FORBIDDEN');
    }

    if (!this.smsGateway.isConfigured) {
      throw new AppError(
        'SMS gateway is not configured yet. OTP resend is currently unavailable.',
        503,
        'SERVICE_UNAVAILABLE',
      );
    }

    const otpSecret = this.requireOtpSecret();
    const otp = generateAlphabeticOtp(6);
    const updatedRecord: OtpRecord = {
      ...existing,
      otpHash: hashOtp(otpSecret, payload.purpose, payload.cid, otp),
      attempts: 0,
      issuedAtMs: now,
      resendAvailableAtMs: now + this.policy.otpResendCooldownSeconds * 1000,
      expiresAtMs: now + this.policy.otpTtlSeconds * 1000,
    };

    await this.otpStore.saveOtpRecord(updatedRecord, this.policy.otpTtlSeconds);
    try {
      const dispatch = await this.smsGateway.sendOtp({
        phone: admin.phone,
        otp,
        purpose: payload.purpose,
        ttlSeconds: this.policy.otpTtlSeconds,
      });
      if (!dispatch.accepted) {
        throw new AppError(
          'Unable to deliver Admin 2FA OTP via SMS gateway.',
          503,
          'SERVICE_UNAVAILABLE',
        );
      }
    } catch (error) {
      const remainingSeconds = Math.ceil((existing.expiresAtMs - now) / 1000);
      if (remainingSeconds > 0) {
        await this.otpStore.saveOtpRecord(existing, remainingSeconds);
      } else {
        await this.otpStore.deleteOtpRecord(payload.purpose, payload.cid);
      }
      throw error;
    }

    return {
      maskedPhone: maskPhoneNumber(admin.phone),
      otpExpiresInSeconds: this.policy.otpTtlSeconds,
      resendCooldownSeconds: this.policy.otpResendCooldownSeconds,
    };
  }

  public async verifyAdminLoginOtp(params: {
    challengeToken: string;
    otp: string;
    deviceFingerprint?: string;
  }): Promise<
    { admin: PublicUserDto; token: string; isNewDevice: boolean } & AuthTokenBundle
  > {
    const payload = this.jwtService.verifyAdminChallengeToken(params.challengeToken);
    if (payload.purpose !== 'admin_2fa') {
      throw new AppError('Invalid 2FA login challenge.', 401, 'CHALLENGE_TOKEN_INVALID');
    }

    const presentedDeviceHash = hashDeviceFingerprint(params.deviceFingerprint);
    if (payload.dvh && presentedDeviceHash !== payload.dvh) {
      throw new AppError(
        'Device mismatch during 2FA verification. Please sign in again.',
        401,
        'DEVICE_MISMATCH',
      );
    }

    const record = await this.otpStore.getOtpRecord('admin_2fa', payload.cid);
    if (!record || record.userId !== payload.sub || Date.now() > record.expiresAtMs) {
      if (record) {
        await this.otpStore.deleteOtpRecord('admin_2fa', payload.cid);
      }
      throw new AppError(
        'This OTP has expired. Please request a fresh SMS OTP.',
        401,
        'OTP_EXPIRED',
      );
    }

    if (record.attempts >= record.maxAttempts) {
      await this.otpStore.deleteOtpRecord('admin_2fa', payload.cid);
      throw new AppError(
        'Maximum OTP attempts reached. Please restart Admin login.',
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
      );
    }

    const otpSecret = this.requireOtpSecret();
    const isValid = verifyOtpDigest(
      otpSecret,
      'admin_2fa',
      payload.cid,
      params.otp.trim(),
      record.otpHash,
    );

    if (!isValid) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= record.maxAttempts) {
        await this.otpStore.deleteOtpRecord('admin_2fa', payload.cid);
        throw new AppError(
          'Maximum OTP attempts reached. Please restart Admin login.',
          429,
          'OTP_MAX_ATTEMPTS_EXCEEDED',
        );
      }
      await this.otpStore.updateOtpRecord({
        ...record,
        attempts: nextAttempts,
      });
      throw new AppError(
        'Invalid OTP entered. Please check and try again.',
        401,
        'INVALID_OTP',
      );
    }

    await this.otpStore.deleteOtpRecord('admin_2fa', payload.cid);

    const admin = await this.authRepo.findUserById(payload.sub);
    if (!admin || admin.role !== 'admin') {
      throw new AppError('Access denied: Admin privileges required.', 403, 'FORBIDDEN');
    }
    if (admin.isSuspended) {
      throw new AppError('This Admin account has been suspended.', 403, 'ACCOUNT_SUSPENDED');
    }

    if (presentedDeviceHash) {
      await this.authRepo.registerKnownDevice(admin.id, presentedDeviceHash);
    }

    const stepUpAt = new Date();
    const { tokens } = await this.createPersistedSession({
      userId: admin.id,
      role: 'admin',
      amr: ['pwd', 'otp'],
      deviceHash: presentedDeviceHash,
      stepUpAt,
    });

    this.logger.info('Admin authenticated via mandatory 2FA', {
      userId: admin.id,
      isNewDevice: payload.isNewDevice,
    });

    return {
      admin: toPublicUserDto(admin),
      token: tokens.accessToken,
      ...tokens,
      isNewDevice: payload.isNewDevice,
    };
  }

  public async requestAdminStepUpChallenge(params: {
    auth: AuthenticatedRequestContext;
    deviceFingerprint?: string;
    ipAddress: string;
  }): Promise<{
    challengeToken: string;
    maskedPhone: string;
    otpExpiresInSeconds: number;
    maxAttempts: number;
  }> {
    if (params.auth.role !== 'admin') {
      throw new AppError('Admin access required.', 403, 'FORBIDDEN');
    }

    await this.enforceRateLimit('admin_stepup_ip', params.ipAddress, 10, 900);

    if (!this.smsGateway.isConfigured) {
      throw new AppError(
        'SMS gateway is not configured yet. Sensitive-action verification is currently unavailable.',
        503,
        'SERVICE_UNAVAILABLE',
      );
    }

    const admin = await this.authRepo.findUserById(params.auth.userId);
    if (!admin || admin.role !== 'admin' || admin.isSuspended) {
      throw new AppError('Admin account is unavailable.', 403, 'FORBIDDEN');
    }

    const challengeId = generateOpaqueId();
    const otpSecret = this.requireOtpSecret();
    const otp = generateAlphabeticOtp(6);
    const now = Date.now();
    const deviceHash =
      hashDeviceFingerprint(params.deviceFingerprint) ?? params.auth.deviceHash;

    const record: OtpRecord = {
      otpHash: hashOtp(otpSecret, 'admin_step_up', challengeId, otp),
      purpose: 'admin_step_up',
      subjectKey: challengeId,
      challengeId,
      userId: admin.id,
      deviceHash,
      isNewDevice: false,
      attempts: 0,
      maxAttempts: this.policy.otpMaxAttempts,
      issuedAtMs: now,
      resendAvailableAtMs: now + this.policy.otpResendCooldownSeconds * 1000,
      expiresAtMs: now + this.policy.otpTtlSeconds * 1000,
    };

    await this.otpStore.saveOtpRecord(record, this.policy.otpTtlSeconds);

    try {
      const dispatch = await this.smsGateway.sendOtp({
        phone: admin.phone,
        otp,
        purpose: 'admin_step_up',
        ttlSeconds: this.policy.otpTtlSeconds,
      });
      if (!dispatch.accepted) {
        throw new AppError('Unable to deliver verification OTP.', 503, 'SERVICE_UNAVAILABLE');
      }
    } catch (error) {
      await this.otpStore.deleteOtpRecord('admin_step_up', challengeId);
      throw error;
    }

    const challengeToken = this.jwtService.issueAdminChallengeToken({
      userId: admin.id,
      challengeId,
      purpose: 'admin_step_up',
      deviceHash,
      isNewDevice: false,
      ttlSeconds: this.policy.otpTtlSeconds,
    });

    return {
      challengeToken,
      maskedPhone: maskPhoneNumber(admin.phone),
      otpExpiresInSeconds: this.policy.otpTtlSeconds,
      maxAttempts: this.policy.otpMaxAttempts,
    };
  }

  public async verifyAdminStepUpChallenge(params: {
    auth: AuthenticatedRequestContext;
    challengeToken: string;
    otp: string;
    deviceFingerprint?: string;
  }): Promise<{ admin: PublicUserDto; token: string } & AuthTokenBundle> {
    if (params.auth.role !== 'admin') {
      throw new AppError('Admin access required.', 403, 'FORBIDDEN');
    }

    const payload = this.jwtService.verifyAdminChallengeToken(params.challengeToken);
    if (payload.purpose !== 'admin_step_up' || payload.sub !== params.auth.userId) {
      throw new AppError('Invalid step-up verification challenge.', 401, 'CHALLENGE_TOKEN_INVALID');
    }

    const record = await this.otpStore.getOtpRecord('admin_step_up', payload.cid);
    if (!record || record.userId !== params.auth.userId || Date.now() > record.expiresAtMs) {
      if (record) {
        await this.otpStore.deleteOtpRecord('admin_step_up', payload.cid);
      }
      throw new AppError('Step-up verification OTP has expired.', 401, 'OTP_EXPIRED');
    }

    if (record.attempts >= record.maxAttempts) {
      await this.otpStore.deleteOtpRecord('admin_step_up', payload.cid);
      throw new AppError(
        'Maximum OTP verification attempts exceeded.',
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
      );
    }

    const otpSecret = this.requireOtpSecret();
    const isValid = verifyOtpDigest(
      otpSecret,
      'admin_step_up',
      payload.cid,
      params.otp.trim(),
      record.otpHash,
    );

    if (!isValid) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= record.maxAttempts) {
        await this.otpStore.deleteOtpRecord('admin_step_up', payload.cid);
        throw new AppError(
          'Maximum OTP verification attempts exceeded.',
          429,
          'OTP_MAX_ATTEMPTS_EXCEEDED',
        );
      }
      await this.otpStore.updateOtpRecord({
        ...record,
        attempts: nextAttempts,
      });
      throw new AppError('Invalid step-up verification OTP.', 401, 'INVALID_OTP');
    }

    await this.otpStore.deleteOtpRecord('admin_step_up', payload.cid);

    const admin = await this.authRepo.findUserById(params.auth.userId);
    if (!admin || admin.role !== 'admin' || admin.isSuspended) {
      throw new AppError('Admin account is unavailable.', 403, 'FORBIDDEN');
    }

    const deviceHash =
      hashDeviceFingerprint(params.deviceFingerprint) ?? params.auth.deviceHash;
    if (deviceHash) {
      await this.authRepo.registerKnownDevice(admin.id, deviceHash);
    }

    const stepUpAt = new Date();
    const session = await this.authRepo.findSessionById(params.auth.sessionId);
    if (!session || session.status !== 'active') {
      throw new AppError('Active session not found.', 401, 'SESSION_REVOKED');
    }

    const rotated = this.jwtService.issueSessionTokens({
      userId: admin.id,
      role: 'admin',
      sessionId: session.id,
      familyId: session.familyId,
      amr: ['pwd', 'otp'],
      deviceHash,
      stepUpAt,
    });

    await this.authRepo.updateSessionStepUp(
      session.id,
      stepUpAt,
      sha256Hex(rotated.refreshJti),
      deviceHash,
    );

    return {
      admin: toPublicUserDto(admin),
      token: rotated.accessToken,
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresAt: rotated.expiresAt,
      refreshExpiresAt: rotated.refreshExpiresAt,
    };
  }

  public async updateAppProfile(params: {
    auth: AuthenticatedRequestContext;
    name?: string;
    language?: AppLanguage;
  }): Promise<PublicUserDto> {
    if (params.auth.user.isSuspended) {
      throw new AppError(
        'This account has been suspended.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }

    if (!this.authRepo.updateUserProfile) {
      throw new AppError(
        'Profile update operation is unavailable.',
        503,
        'PROFILE_UPDATE_UNAVAILABLE',
      );
    }

    const updated = await this.authRepo.updateUserProfile({
      userId: params.auth.userId,
      name: params.name,
      language: params.language,
    });
    if (!updated) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    this.logger.info('App user profile updated', {
      userId: updated.id,
      role: updated.role,
      updatedName: params.name !== undefined,
      updatedLanguage: params.language !== undefined,
    });

    return toPublicUserDto(updated);
  }
}
