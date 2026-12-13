import { z } from 'zod';

/**
 * Accepts Flutter's `ComplaintModel.toJson()` draft keys alongside canonical API
 * fields while strictly rejecting unexpected administrative/escalation keys.
 * Client-supplied `id`, `userId`, `userName`, `userRole`, `status`, and `createdAt`
 * are ignored and always overwritten server-side from `req.auth`.
 */
export const submitComplaintBodySchema = z
  .object({
    category: z
      .string()
      .trim()
      .min(2, 'Complaint category must be at least 2 characters')
      .max(120, 'Complaint category must not exceed 120 characters'),
    description: z
      .string()
      .trim()
      .min(5, 'Complaint description must be at least 5 characters')
      .max(2000, 'Complaint description must not exceed 2000 characters'),
    rideId: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().min(1).max(64).optional(),
    ),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    id: z.string().optional(),
    userId: z.string().optional(),
    userName: z.string().optional(),
    userRole: z.string().optional(),
    status: z.string().optional(),
    createdAt: z.string().optional(),
  })
  .strict();

export const listComplaintsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(['envelope', 'array']).optional(),
});

export const listNotificationsQuerySchema = z.object({
  category: z.enum(['all', 'rides', 'alerts']).default('all'),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(['envelope', 'array']).optional(),
});

export const updateNotificationSettingsBodySchema = z
  .object({
    rideUpdates: z.boolean().optional(),
    bookingAlerts: z.boolean().optional(),
    notificationSounds: z.boolean().optional(),
    vibration: z.boolean().optional(),
    promotionalAlerts: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.rideUpdates !== undefined ||
      data.bookingAlerts !== undefined ||
      data.notificationSounds !== undefined ||
      data.vibration !== undefined ||
      data.promotionalAlerts !== undefined,
    {
      message: 'At least one notification setting boolean must be provided.',
    },
  );

export const fcmTokenBodySchema = z
  .object({
    token: z.string().trim().min(10).max(4096).optional(),
    platform: z.enum(['android', 'ios']).optional(),
  })
  .strict();

