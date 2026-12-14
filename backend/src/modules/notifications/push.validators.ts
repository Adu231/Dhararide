import { z } from 'zod';

const tokenField = z
  .string()
  .trim()
  .min(20, 'Valid FCM registration token is required')
  .max(4096, 'FCM registration token exceeds maximum length')
  .refine((val) => !/\s/.test(val), {
    message: 'FCM registration token must not contain whitespace',
  });

/**
 * Accepts both canonical (`token`) and Flutter `FcmPushService` (`fcmToken`)
 * registration fields. Client-supplied `userId` / `role` / timestamps are allowed
 * solely for wire compatibility and always overridden server-side from `req.auth`.
 */
export const registerFcmTokenBodySchema = z
  .object({
    fcmToken: tokenField.optional(),
    token: tokenField.optional(),
    platform: z.enum(['android', 'ios']).default('android'),
    deviceId: z.string().trim().min(1).max(160).optional(),
    appVersion: z.string().trim().min(1).max(64).optional(),
    userId: z.string().optional(),
    role: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .strict()
  .refine((d) => Boolean(d.fcmToken || d.token), {
    message: 'Either fcmToken or token is required.',
    path: ['fcmToken'],
  });

export const refreshFcmTokenBodySchema = z
  .object({
    fcmToken: tokenField.optional(),
    token: tokenField.optional(),
    previousToken: tokenField.optional(),
    platform: z.enum(['android', 'ios']).default('android'),
    deviceId: z.string().trim().min(1).max(160).optional(),
    appVersion: z.string().trim().min(1).max(64).optional(),
    userId: z.string().optional(),
    role: z.string().optional(),
    refreshedAt: z.string().optional(),
  })
  .strict()
  .refine((d) => Boolean(d.fcmToken || d.token), {
    message: 'Either fcmToken or token is required.',
    path: ['fcmToken'],
  });

export const unregisterFcmTokenBodySchema = z
  .object({
    fcmToken: z.string().trim().min(1).max(4096).optional(),
    token: z.string().trim().min(1).max(4096).optional(),
    deviceId: z.string().trim().min(1).max(160).optional(),
    userId: z.string().optional(),
    role: z.string().optional(),
    unregisteredAt: z.string().optional(),
  })
  .strict()
  .optional()
  .default({});

