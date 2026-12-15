import { z } from 'zod';

export const sendOtpBodySchema = z
  .object({
    phone: z.string().trim().min(10, 'Mobile number is required').max(20),
  })
  .strict();

export const verifyAppOtpBodySchema = z
  .object({
    phone: z.string().trim().min(10, 'Mobile number is required').max(20),
    otp: z
      .string()
      .trim()
      .regex(/^[A-Z]{6}$/, 'OTP must be a 6-letter uppercase code (A-Z)'),
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .strict();

export const registerCustomerBodySchema = z
  .object({
    verifiedPhoneToken: z.string().trim().min(10, 'Verification token is required'),
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(100, 'Name must not exceed 100 characters'),
    language: z.enum(['en', 'mr']).default('en'),
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .strict();

export const refreshTokenBodySchema = z
  .object({
    refreshToken: z.string().trim().min(10, 'Refresh token is required'),
  })
  .strict();

export const logoutBodySchema = z
  .object({
    refreshToken: z.string().trim().min(10).optional(),
  })
  .optional()
  .default({});

export const adminLoginStep1BodySchema = z
  .object({
    identifier: z.string().trim().min(3, 'Email or mobile is required').max(120),
    password: z.string().min(4, 'Password is required').max(128),
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .strict();

export const adminVerifyOtpBodySchema = z
  .object({
    challengeToken: z.string().trim().min(10, 'Challenge token is required'),
    otp: z
      .string()
      .trim()
      .regex(/^[A-Z]{6}$/, 'Admin 2FA OTP must be a 6-letter uppercase code (A-Z)'),
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .strict();

export const adminResendOtpBodySchema = z
  .object({
    challengeToken: z.string().trim().min(10, 'Challenge token is required'),
  })
  .strict();

export const adminStepUpRequestBodySchema = z
  .object({
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .optional()
  .default({});

export const adminStepUpVerifyBodySchema = z
  .object({
    challengeToken: z.string().trim().min(10, 'Challenge token is required'),
    otp: z
      .string()
      .trim()
      .regex(/^[A-Z]{6}$/, 'Verification OTP must be a 6-letter uppercase code (A-Z)'),
    deviceFingerprint: z.string().trim().min(4).max(256).optional(),
  })
  .strict();

export const updateAppProfileBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters')
      .max(100, 'Display name must not exceed 100 characters')
      .optional(),
    language: z.enum(['en', 'mr']).optional(),
  })
  .strict()
  .refine(
    (data) => data.name !== undefined || data.language !== undefined,
    { message: 'At least one editable profile field (name or language) is required.' },
  );

