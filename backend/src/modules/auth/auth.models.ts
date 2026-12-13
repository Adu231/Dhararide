import { type Connection, type Model, Schema, type Types } from 'mongoose';
import {
  type AppLanguage,
  type AuthMethod,
  type AuthSessionStatus,
  type UserRole,
} from './auth.types';

export interface UserDocument {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  role: UserRole;
  language: AppLanguage;
  profileImage?: string;
  isSuspended: boolean;
  suspensionReason?: string;
  totalRides: number;
  passwordHash?: string;
  knownDeviceHashes: string[];
  lastVerifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthSessionDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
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
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true, trim: true },
    email: {
      type: String,
      required: false,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
      default: 'customer',
    },
    language: {
      type: String,
      enum: ['en', 'mr'],
      required: true,
      default: 'en',
    },
    profileImage: { type: String, required: false },
    isSuspended: { type: Boolean, required: true, default: false },
    suspensionReason: { type: String, required: false },
    totalRides: { type: Number, required: true, default: 0 },
    passwordHash: { type: String, required: false, select: false },
    knownDeviceHashes: {
      type: [String],
      required: true,
      default: [],
      select: false,
    },
    lastVerifiedAt: { type: Date, required: false },
  },
  {
    collection: 'users',
    timestamps: true,
  },
);

const authSessionSchema = new Schema<AuthSessionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['customer', 'driver', 'admin'],
      required: true,
    },
    familyId: { type: String, required: true, unique: true },
    currentTokenIdHash: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['active', 'revoked', 'compromised'],
      required: true,
      default: 'active',
    },
    revokedReason: { type: String, required: false },
    deviceHash: { type: String, required: false },
    amr: {
      type: [String],
      enum: ['otp', 'pwd'],
      required: true,
      default: ['otp'],
    },
    stepUpAt: { type: Date, required: false },
    expiresAt: { type: Date, required: true },
    lastRotatedAt: { type: Date, required: false },
  },
  {
    collection: 'auth_sessions',
    timestamps: true,
  },
);

authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
authSessionSchema.index({ userId: 1, status: 1 });

export interface ProfileAuthModels {
  User: Model<UserDocument>;
  AuthSession: Model<AuthSessionDocument>;
}

export function getProfileAuthModels(connection: Connection): ProfileAuthModels {
  const User =
    (connection.models['User'] as Model<UserDocument> | undefined) ??
    connection.model<UserDocument>('User', userSchema);

  const AuthSession =
    (connection.models['AuthSession'] as Model<AuthSessionDocument> | undefined) ??
    connection.model<AuthSessionDocument>('AuthSession', authSessionSchema);

  return { User, AuthSession };
}

