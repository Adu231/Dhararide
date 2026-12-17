import crypto from 'node:crypto';
import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import {
  type AuthSessionDocument,
  getProfileAuthModels,
  type UserDocument,
} from './auth.models';
import { getProfileDriverModels } from '../drivers/driver.models';
import {
  type AppLanguage,
  type AuthMethod,
  type AuthSessionRecord,
  type InternalAuthUser,
  type PublicUserDto,
  type UserRole,
} from './auth.types';

export interface CreateSessionInput {
  sessionId?: string;
  userId: string;
  role: UserRole;
  familyId: string;
  currentTokenIdHash: string;
  deviceHash?: string;
  amr: AuthMethod[];
  stepUpAt?: Date;
  expiresAt: Date;
}

export interface AuthRepository {
  generateSessionId(): string;
  findUserById(userId: string): Promise<InternalAuthUser | null>;
  findUserByPhone(phone: string): Promise<InternalAuthUser | null>;
  findAdminByIdentifier(identifier: string): Promise<InternalAuthUser | null>;
  createCustomerUser(params: {
    name: string;
    phone: string;
    language: AppLanguage;
  }): Promise<InternalAuthUser>;
  registerKnownDevice(userId: string, deviceHash: string): Promise<void>;
  createSession(input: CreateSessionInput): Promise<AuthSessionRecord>;
  findSessionById(sessionId: string): Promise<AuthSessionRecord | null>;
  findSessionByFamilyId(familyId: string): Promise<AuthSessionRecord | null>;
  rotateSessionTokenIfMatch(params: {
    sessionId: string;
    expectedTokenIdHash: string;
    nextTokenIdHash: string;
    nextExpiresAt: Date;
  }): Promise<boolean>;
  markSessionCompromised(familyId: string, reason: string): Promise<void>;
  revokeSessionById(sessionId: string, reason: string): Promise<void>;
  revokeAllUserSessions(userId: string, reason: string): Promise<void>;
  updateSessionStepUp(
    sessionId: string,
    stepUpAt: Date,
    nextTokenIdHash: string,
    deviceHash?: string,
  ): Promise<void>;
  updateUserProfile?(params: {
    userId: string;
    name?: string;
    language?: AppLanguage;
  }): Promise<InternalAuthUser | null>;
}

export function toPublicUserDto(user: InternalAuthUser): PublicUserDto {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    ...(user.email ? { email: user.email } : {}),
    role: user.role,
    language: user.language,
    ...(user.profileImage ? { profileImage: user.profileImage } : {}),
    isSuspended: user.isSuspended,
    totalRides: user.totalRides,
    createdAt: user.createdAt,
  };
}

function mapUserDoc(doc: UserDocument): InternalAuthUser {
  return {
    id: doc._id.toString(),
    name: doc.name,
    phone: doc.phone,
    email: doc.email,
    role: doc.role,
    language: doc.language,
    profileImage: doc.profileImage,
    isSuspended: doc.isSuspended,
    totalRides: doc.totalRides,
    passwordHash: doc.passwordHash,
    knownDeviceHashes: Array.isArray(doc.knownDeviceHashes)
      ? doc.knownDeviceHashes
      : [],
    createdAt: doc.createdAt.toISOString(),
  };
}

function mapSessionDoc(doc: AuthSessionDocument): AuthSessionRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    role: doc.role,
    familyId: doc.familyId,
    currentTokenIdHash: doc.currentTokenIdHash,
    status: doc.status,
    revokedReason: doc.revokedReason,
    deviceHash: doc.deviceHash,
    amr: doc.amr,
    stepUpAt: doc.stepUpAt,
    expiresAt: doc.expiresAt,
    lastRotatedAt: doc.lastRotatedAt,
    createdAt: doc.createdAt,
  };
}

export class MongooseAuthRepository implements AuthRepository {
  private readonly getConnection: () => Connection | null;

  constructor(getConnection: () => Connection | null) {
    this.getConnection = getConnection;
  }

  private getModels() {
    const conn = this.getConnection();
    if (!conn || conn.readyState !== 1) {
      throw new AppError(
        'Profile database is unavailable. Please try again later.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return getProfileAuthModels(conn);
  }

  public generateSessionId(): string {
    return new Types.ObjectId().toString();
  }

  public async findUserById(userId: string): Promise<InternalAuthUser | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const { User } = this.getModels();
    const doc = await User.findById(userId).exec();
    return doc ? mapUserDoc(doc) : null;
  }

  public async findUserByPhone(phone: string): Promise<InternalAuthUser | null> {
    const { User } = this.getModels();
    const doc = await User.findOne({ phone }).exec();
    return doc ? mapUserDoc(doc) : null;
  }

  public async findAdminByIdentifier(
    identifier: string,
  ): Promise<InternalAuthUser | null> {
    const { User } = this.getModels();
    const clean = identifier.trim();
    const normalizedEmail = clean.toLowerCase();
    const normalizedPhone = clean
      .replace(/^\+91/, '')
      .replace(/[\s-]/g, '');

    const doc = await User.findOne({
      role: 'admin',
      $or: [{ email: normalizedEmail }, { phone: normalizedPhone }],
    })
      .select('+passwordHash +knownDeviceHashes')
      .exec();

    return doc ? mapUserDoc(doc) : null;
  }

  public async createCustomerUser(params: {
    name: string;
    phone: string;
    language: AppLanguage;
  }): Promise<InternalAuthUser> {
    const { User } = this.getModels();
    try {
      const doc = await User.create({
        name: params.name.trim(),
        phone: params.phone,
        role: 'customer',
        language: params.language,
        isSuspended: false,
        totalRides: 0,
        lastVerifiedAt: new Date(),
      });
      return mapUserDoc(doc);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new AppError(
          'An account with this mobile number already exists.',
          409,
          'ACCOUNT_ALREADY_EXISTS',
        );
      }
      throw error;
    }
  }

  public async registerKnownDevice(
    userId: string,
    deviceHash: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) {
      return;
    }
    const { User } = this.getModels();
    await User.updateOne(
      { _id: userId },
      {
        $addToSet: { knownDeviceHashes: deviceHash },
        $set: { lastVerifiedAt: new Date() },
      },
    ).exec();
  }

  public async createSession(
    input: CreateSessionInput,
  ): Promise<AuthSessionRecord> {
    if (!Types.ObjectId.isValid(input.userId)) {
      throw new AppError('Invalid user account identifier.', 400, 'INVALID_USER');
    }
    const { AuthSession } = this.getModels();
    const objectId =
      input.sessionId && Types.ObjectId.isValid(input.sessionId)
        ? new Types.ObjectId(input.sessionId)
        : new Types.ObjectId();

    const doc = await AuthSession.create({
      _id: objectId,
      userId: new Types.ObjectId(input.userId),
      role: input.role,
      familyId: input.familyId,
      currentTokenIdHash: input.currentTokenIdHash,
      status: 'active',
      deviceHash: input.deviceHash,
      amr: input.amr,
      stepUpAt: input.stepUpAt,
      expiresAt: input.expiresAt,
      lastRotatedAt: new Date(),
    });
    return mapSessionDoc(doc);
  }

  public async findSessionById(
    sessionId: string,
  ): Promise<AuthSessionRecord | null> {
    if (!Types.ObjectId.isValid(sessionId)) {
      return null;
    }
    const { AuthSession } = this.getModels();
    const doc = await AuthSession.findById(sessionId).exec();
    return doc ? mapSessionDoc(doc) : null;
  }

  public async findSessionByFamilyId(
    familyId: string,
  ): Promise<AuthSessionRecord | null> {
    const { AuthSession } = this.getModels();
    const doc = await AuthSession.findOne({ familyId }).exec();
    return doc ? mapSessionDoc(doc) : null;
  }

  public async rotateSessionTokenIfMatch(params: {
    sessionId: string;
    expectedTokenIdHash: string;
    nextTokenIdHash: string;
    nextExpiresAt: Date;
  }): Promise<boolean> {
    if (!Types.ObjectId.isValid(params.sessionId)) {
      return false;
    }
    const { AuthSession } = this.getModels();
    const result = await AuthSession.updateOne(
      {
        _id: params.sessionId,
        status: 'active',
        currentTokenIdHash: params.expectedTokenIdHash,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          currentTokenIdHash: params.nextTokenIdHash,
          expiresAt: params.nextExpiresAt,
          lastRotatedAt: new Date(),
        },
      },
    ).exec();
    return result.modifiedCount === 1;
  }

  public async markSessionCompromised(
    familyId: string,
    reason: string,
  ): Promise<void> {
    const { AuthSession } = this.getModels();
    await AuthSession.updateOne(
      { familyId },
      {
        $set: {
          status: 'compromised',
          revokedReason: reason,
          currentTokenIdHash: crypto.randomUUID(),
        },
      },
    ).exec();
  }

  public async revokeSessionById(
    sessionId: string,
    reason: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(sessionId)) {
      return;
    }
    const { AuthSession } = this.getModels();
    await AuthSession.updateOne(
      { _id: sessionId },
      {
        $set: {
          status: 'revoked',
          revokedReason: reason,
        },
      },
    ).exec();
  }

  public async revokeAllUserSessions(
    userId: string,
    reason: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) {
      return;
    }
    const { AuthSession } = this.getModels();
    await AuthSession.updateMany(
      { userId: new Types.ObjectId(userId), status: 'active' },
      {
        $set: {
          status: 'revoked',
          revokedReason: reason,
        },
      },
    ).exec();
  }

  public async updateSessionStepUp(
    sessionId: string,
    stepUpAt: Date,
    nextTokenIdHash: string,
    deviceHash?: string,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(sessionId)) {
      return;
    }
    const { AuthSession } = this.getModels();
    await AuthSession.updateOne(
      { _id: sessionId, status: 'active' },
      {
        $set: {
          stepUpAt,
          currentTokenIdHash: nextTokenIdHash,
          ...(deviceHash ? { deviceHash } : {}),
          lastRotatedAt: new Date(),
        },
        $addToSet: { amr: 'otp' },
      },
    ).exec();
  }

  public async updateUserProfile(params: {
    userId: string;
    name?: string;
    language?: AppLanguage;
  }): Promise<InternalAuthUser | null> {
    if (!Types.ObjectId.isValid(params.userId)) {
      return null;
    }
    const { User } = this.getModels();
    const setFields: Partial<{ name: string; language: AppLanguage }> = {};
    if (params.name !== undefined) {
      setFields.name = params.name.trim();
    }
    if (params.language !== undefined) {
      setFields.language = params.language;
    }
    const doc = await User.findOneAndUpdate(
      { _id: new Types.ObjectId(params.userId) },
      { $set: setFields },
      { returnDocument: 'after' },
    ).exec();
    if (!doc) {
      return null;
    }

    if (params.name !== undefined && doc.role === 'driver') {
      const conn = this.getConnection();
      if (conn && conn.readyState === 1) {
        const { DriverProfile } = getProfileDriverModels(conn);
        await DriverProfile.updateOne(
          { userId: new Types.ObjectId(params.userId) },
          { $set: { name: params.name.trim() } },
        ).exec();
      }
    }

    return mapUserDoc(doc);
  }
}
