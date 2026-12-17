import { z } from 'zod';

const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;
const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const adminPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const adminCustomerListQuerySchema = adminPaginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['all', 'active', 'suspended']).default('all'),
});

export const adminDriverListQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
});

export const adminCustomerSuspensionBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .optional()
  .default({});

export const adminDriverSuspendCompatBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .optional()
  .default({});

export const adminDriverReactivateBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .optional()
  .default({});

export const adminDriverAvailabilityBodySchema = z
  .object({
    availability: z.enum(['online', 'offline']),
  })
  .strict();

export const adminRideListQuerySchema = adminPaginationQuerySchema.extend({
  status: z
    .enum([
      'all',
      'ongoing',
      'completed',
      'cancelled',
      'searching',
      'driverAccepted',
      'driverArriving',
      'driverArrived',
      'rideStarted',
      'rideCompleted',
      'noDriverAvailable',
    ])
    .optional(),
  rated: z.enum(['all', 'rated', 'unrated']).default('all'),
  ratingScore: z.coerce.number().int().min(1).max(5).optional(),
  search: z.string().trim().max(120).optional(),
  fromDate: z.string().trim().regex(ISO_DATE_ONLY_REGEX).optional(),
  toDate: z.string().trim().regex(ISO_DATE_ONLY_REGEX).optional(),
});

export const adminModerateReviewBodySchema = z
  .object({
    status: z.enum(['visible', 'flagged', 'hidden']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const adminComplaintListQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(['all', 'open', 'inReview', 'resolved', 'closed']).default('all'),
  userRole: z.enum(['all', 'customer', 'driver', 'admin']).default('all'),
  search: z.string().trim().max(120).optional(),
});

export const adminUpdateComplaintBodySchema = z
  .object({
    status: z.enum(['open', 'inReview', 'resolved', 'closed']),
    adminNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const adminAppUpdatePutBodySchema = z
  .object({
    latestVersionName: z
      .string()
      .trim()
      .regex(SEMVER_REGEX, 'latestVersionName must follow X.Y.Z semantic version'),
    latestVersionCode: z.number().int().min(1).max(999999),
    minSupportedVersionCode: z.number().int().min(1).max(999999),
    updateType: z.enum(['mandatory', 'optional']),
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().min(2).max(1000),
    releaseNotes: z.string().trim().max(2000).default(''),
    enabled: z.boolean(),
  })
  .strict()
  .refine(
    (data) => data.latestVersionCode >= data.minSupportedVersionCode,
    {
      message: 'latestVersionCode must be >= minSupportedVersionCode',
      path: ['latestVersionCode'],
    },
  );

export const adminCreatePushNotificationBodySchema = z
  .object({
    id: z.string().trim().max(120).optional(),
    title: z.string().trim().min(2).max(140),
    message: z.string().trim().min(2).max(1000),
    notificationType: z.enum([
      'general_announcement',
      'ride_booking_reminder',
      'important_notice',
      'service_update',
      'promotional',
      'maintenance_alert',
      'custom',
    ]),
    targetAudience: z.enum([
      'all_users',
      'customers',
      'drivers',
      'specific_user',
    ]),
    specificUserQuery: z.string().trim().max(120).optional(),
    deepLink: z.string().trim().max(240).optional(),
    scheduleMode: z.enum(['send_now', 'schedule']),
    scheduledFor: z.string().trim().optional(),
    createdAt: z.string().trim().optional(),
    status: z.enum(['draft', 'scheduled', 'sending', 'published_preview']),
  })
  .passthrough();

export const adminReportExportQuerySchema = z.object({
  type: z.enum([
    'customers',
    'drivers',
    'rides',
    'payments',
    'complaints',
    'notifications',
    'settings',
  ]),
  startDate: z.string().trim().regex(ISO_DATE_ONLY_REGEX).optional(),
  endDate: z.string().trim().regex(ISO_DATE_ONLY_REGEX).optional(),
});

export const adminManualBackupBodySchema = z
  .object({
    source: z
      .enum(['profile_db', 'ride_db', 'kyc_documents'])
      .default('profile_db'),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .optional()
  .default({ source: 'profile_db' });

export const adminRestoreBackupBodySchema = z
  .object({
    confirmationPhrase: z.string().trim().min(3).max(120),
    dryRun: z.boolean().optional(),
    confirmDestructive: z.boolean().optional(),
  })
  .strict();

const FORMULA_START_REGEX = /^[=+\-@\t\r\n]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel `=`, `+`, `-`, `@`, control chars)
 * on exported strings while leaving legitimate plain numbers/booleans untouched.
 */
export function sanitizeExportCell(value: unknown): unknown {
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return value;
  }
  if (value === undefined) {
    return '-';
  }
  const str = String(value);
  const cleanedLeading = str.replace(/^[\t\r\n ]+/, (ws) =>
    ws.replace(/[\t\r\n]/g, ' '),
  );
  if (FORMULA_START_REGEX.test(cleanedLeading) || /^[\t\r\n]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeExportRows(
  rows: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = sanitizeExportCell(v);
    }
    return out;
  });
}

