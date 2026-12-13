import { type Connection } from 'mongoose';
import { z } from 'zod';
import { AppError } from '../../utils/appError';
import { getProfileAuthModels } from './auth.models';
import { type PublicUserDto } from './auth.types';
import { hashPassword, normalizeIndianPhone } from './cryptoService';

export interface BootstrapAdminInput {
  name?: string;
  email?: string;
  phone: string;
  password: string;
}

export interface AdminBootstrapRepository {
  hasExistingAdmin(): Promise<boolean>;
  findConflictByPhoneOrEmail(phone: string, email?: string): Promise<boolean>;
  createInitialAdmin(params: {
    name: string;
    phone: string;
    email?: string;
    passwordHash: string;
  }): Promise<PublicUserDto>;
}

const PASSWORD_POLICY_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,128}$/;

export const bootstrapAdminSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Admin name must be at least 2 characters')
    .max(100, 'Admin name must not exceed 100 characters')
    .default('DharRide Admin'),
  email: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().email('Invalid Admin email address').toLowerCase().optional(),
  ),
  phone: z.string().trim().min(10, 'Valid 10-digit mobile number is required').max(20),
  password: z
    .string()
    .min(12, 'Admin password must be at least 12 characters long')
    .max(128, 'Admin password must not exceed 128 characters')
    .refine((value) => PASSWORD_POLICY_REGEX.test(value), {
      message:
        'Admin password must include uppercase, lowercase, numeric, and special characters',
    }),
});

export class MongooseAdminBootstrapRepository
  implements AdminBootstrapRepository
{
  private readonly getConnection: () => Connection | null;

  constructor(getConnection: () => Connection | null) {
    this.getConnection = getConnection;
  }

  private getUserModel() {
    const conn = this.getConnection();
    if (!conn || conn.readyState !== 1) {
      throw new AppError(
        'Profile database is unavailable for Admin bootstrap.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return getProfileAuthModels(conn).User;
  }

  public async hasExistingAdmin(): Promise<boolean> {
    const User = this.getUserModel();
    const existing = await User.exists({ role: 'admin' });
    return Boolean(existing);
  }

  public async findConflictByPhoneOrEmail(
    phone: string,
    email?: string,
  ): Promise<boolean> {
    const User = this.getUserModel();
    const conditions: Array<Record<string, unknown>> = [{ phone }];
    if (email) {
      conditions.push({ email });
    }
    const existing = await User.exists({ $or: conditions });
    return Boolean(existing);
  }

  public async createInitialAdmin(params: {
    name: string;
    phone: string;
    email?: string;
    passwordHash: string;
  }): Promise<PublicUserDto> {
    const User = this.getUserModel();
    try {
      const doc = await User.create({
        name: params.name,
        phone: params.phone,
        ...(params.email ? { email: params.email } : {}),
        role: 'admin',
        language: 'en',
        isSuspended: false,
        totalRides: 0,
        passwordHash: params.passwordHash,
        knownDeviceHashes: [],
      });

      return {
        id: doc._id.toString(),
        name: doc.name,
        phone: doc.phone,
        ...(doc.email ? { email: doc.email } : {}),
        role: doc.role,
        language: doc.language,
        isSuspended: doc.isSuspended,
        totalRides: doc.totalRides,
        createdAt: doc.createdAt.toISOString(),
      };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new AppError(
          'An account with the provided mobile number or email already exists.',
          409,
          'ACCOUNT_ALREADY_EXISTS',
        );
      }
      throw error;
    }
  }
}

export async function bootstrapInitialAdmin(
  rawInput: BootstrapAdminInput,
  repo: AdminBootstrapRepository,
): Promise<PublicUserDto> {
  const parsed = bootstrapAdminSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    throw new AppError(
      `Invalid Admin bootstrap input: ${issues}`,
      400,
      'VALIDATION_ERROR',
    );
  }

  const normalizedPhone = normalizeIndianPhone(parsed.data.phone);

  const adminExists = await repo.hasExistingAdmin();
  if (adminExists) {
    throw new AppError(
      'Initial Admin account already exists. One-time Admin bootstrap is permanently locked.',
      409,
      'ADMIN_ALREADY_BOOTSTRAPPED',
    );
  }

  const conflictExists = await repo.findConflictByPhoneOrEmail(
    normalizedPhone,
    parsed.data.email,
  );
  if (conflictExists) {
    throw new AppError(
      'Mobile number or email is already associated with an existing account.',
      409,
      'ACCOUNT_ALREADY_EXISTS',
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);

  return repo.createInitialAdmin({
    name: parsed.data.name,
    phone: normalizedPhone,
    email: parsed.data.email,
    passwordHash,
  });
}

