import crypto from 'node:crypto';
import { AppError } from '../../utils/appError';

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

const OTP_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateAlphabeticOtp(length = 6): string {
  let otp = '';
  for (let i = 0; i < length; i += 1) {
    otp += OTP_ALPHABET[crypto.randomInt(0, OTP_ALPHABET.length)];
  }
  return otp;
}

export function generateNumericOtp(digits: 4 | 6): string {
  const max = 10 ** digits;
  const value = crypto.randomInt(0, max);
  return String(value).padStart(digits, '0');
}

export function generateOpaqueId(): string {
  return crypto.randomUUID();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hashDeviceFingerprint(fingerprint?: string): string | undefined {
  const clean = fingerprint?.trim();
  if (!clean) {
    return undefined;
  }
  return sha256Hex(clean);
}

export function hashOtp(
  otpHashSecret: string,
  scope: string,
  subject: string,
  otp: string,
): string {
  if (!otpHashSecret) {
    throw new AppError(
      'OTP security configuration is unavailable.',
      503,
      'AUTH_SECRETS_NOT_CONFIGURED',
    );
  }
  return crypto
    .createHmac('sha256', otpHashSecret)
    .update(`${scope}:${subject}:${otp}`, 'utf8')
    .digest('hex');
}

export function verifyOtpDigest(
  otpHashSecret: string,
  scope: string,
  subject: string,
  candidateOtp: string,
  storedHash: string,
): boolean {
  const computedHex = hashOtp(otpHashSecret, scope, subject, candidateOtp);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      plainPassword,
      saltHex,
      SCRYPT_KEYLEN,
      SCRYPT_PARAMS,
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
  return `scrypt:${saltHex}:${derived.toString('hex')}`;
}

export async function verifyPassword(
  plainPassword: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) {
    return false;
  }
  const expected = Buffer.from(hashHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      plainPassword,
      saltHex,
      expected.length,
      SCRYPT_PARAMS,
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function normalizeIndianPhone(rawPhone: string): string {
  const cleaned = rawPhone
    .trim()
    .replace(/^\+91/, '')
    .replace(/[\s-]/g, '');
  if (!/^[6-9]\d{9}$/.test(cleaned)) {
    throw new AppError(
      'Please enter a valid 10-digit mobile number.',
      400,
      'INVALID_PHONE_NUMBER',
    );
  }
  return cleaned;
}

export function maskPhoneNumber(phone: string): string {
  const clean = phone.trim();
  if (clean.length < 6) {
    return '+91 ••••••';
  }
  return `+91 ${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

