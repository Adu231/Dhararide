export type UserRole = 'customer' | 'driver' | 'admin';

export type AppLanguage = 'en' | 'mr';

export type AuthMethod = 'otp' | 'pwd';

export type OtpPurpose = 'app_login' | 'admin_2fa' | 'admin_step_up';

export interface PublicUserDto {
  id: string;
  name: string;
  phone: string;
  email?: string;
  role: UserRole;
  language: AppLanguage;
  profileImage?: string;
  isSuspended: boolean;
  totalRides: number;
  createdAt: string;
}

export interface InternalAuthUser extends PublicUserDto {
  passwordHash?: string;
  knownDeviceHashes: string[];
}

export type AuthSessionStatus = 'active' | 'revoked' | 'compromised';

export interface AuthSessionRecord {
  id: string;
  userId: string;
  role: UserRole;
  familyId: string;
  currentTokenIdHash: string;
  status: AuthSessionStatus;
  revokedReason?: string;
  deviceHash?: string;
  amr: AuthMethod[];
  stepUpAt?: Date;
  expiresAt: Date;
  lastRotatedAt?: Date;
  createdAt: Date;
}

export interface AuthTokenBundle {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
}

export interface OtpRecord {
  otpHash: string;
  purpose: OtpPurpose;
  subjectKey: string;
  attempts: number;
  maxAttempts: number;
  issuedAtMs: number;
  resendAvailableAtMs: number;
  expiresAtMs: number;
  challengeId?: string;
  userId?: string;
  deviceHash?: string;
  isNewDevice?: boolean;
}

