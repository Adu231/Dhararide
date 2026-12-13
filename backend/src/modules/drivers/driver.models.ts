import { type Connection, type Model, Schema, type Types } from 'mongoose';
import {
  type DriverAvailability,
  type DriverVerificationStatus,
  type KycAuditAction,
  type KycDocumentSlot,
} from './driver.types';

export interface DriverProfileDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  phone: string;
  autoNumber: string;
  upiId?: string;
  verificationStatus: DriverVerificationStatus;
  rejectionReason?: string;
  isSuspended: boolean;
  availability: DriverAvailability;
  rating: number;
  totalRides: number;
  totalEarnings: number;
  profileImage?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredKycSlotSubdoc {
  slot: KycDocumentSlot;
  storageKey: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileSizeBytes: number;
  sha256Digest: string;
  isMasked: boolean;
  uploadedAt: Date;
}

export interface DriverKycDocumentDoc {
  _id: Types.ObjectId;
  driverId: Types.ObjectId;
  userId: Types.ObjectId;
  aadhaarFront?: StoredKycSlotSubdoc;
  aadhaarBack?: StoredKycSlotSubdoc;
  drivingLicenceFront?: StoredKycSlotSubdoc;
  drivingLicenceBack?: StoredKycSlotSubdoc;
  rcBook?: StoredKycSlotSubdoc;
  driverPhoto?: StoredKycSlotSubdoc;
  documentConsentGiven: boolean;
  consentTimestamp?: Date;
  submittedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface KycAuditLogDoc {
  _id: Types.ObjectId;
  driverId: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: 'driver' | 'admin';
  action: KycAuditAction;
  previousStatus?: DriverVerificationStatus;
  newStatus?: DriverVerificationStatus;
  documentSlot?: KycDocumentSlot;
  reason?: string;
  requestId?: string;
  createdAt: Date;
}

const storedSlotSchema = new Schema<StoredKycSlotSubdoc>(
  {
    slot: {
      type: String,
      enum: [
        'aadhaarFront',
        'aadhaarBack',
        'drivingLicenceFront',
        'drivingLicenceBack',
        'rcBook',
        'driverPhoto',
      ],
      required: true,
    },
    storageKey: { type: String, required: true },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
    },
    fileSizeBytes: { type: Number, required: true },
    sha256Digest: { type: String, required: true },
    isMasked: { type: Boolean, required: true, default: false },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

const driverProfileSchema = new Schema<DriverProfileDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true, trim: true },
    autoNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    upiId: { type: String, required: false, trim: true },
    verificationStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      required: true,
      default: 'pending',
    },
    rejectionReason: { type: String, required: false, trim: true },
    isSuspended: { type: Boolean, required: true, default: false },
    availability: {
      type: String,
      enum: ['online', 'offline'],
      required: true,
      default: 'offline',
    },
    rating: { type: Number, required: true, default: 4.8 },
    totalRides: { type: Number, required: true, default: 0 },
    totalEarnings: { type: Number, required: true, default: 0 },
    profileImage: { type: String, required: false },
  },
  {
    collection: 'drivers',
    timestamps: true,
  },
);

driverProfileSchema.index({ verificationStatus: 1, createdAt: -1 });

const driverKycDocumentSchema = new Schema<DriverKycDocumentDoc>(
  {
    driverId: {
      type: Schema.Types.ObjectId,
      ref: 'DriverProfile',
      required: true,
      unique: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    aadhaarFront: { type: storedSlotSchema, required: false },
    aadhaarBack: { type: storedSlotSchema, required: false },
    drivingLicenceFront: { type: storedSlotSchema, required: false },
    drivingLicenceBack: { type: storedSlotSchema, required: false },
    rcBook: { type: storedSlotSchema, required: false },
    driverPhoto: { type: storedSlotSchema, required: false },
    documentConsentGiven: { type: Boolean, required: true, default: false },
    consentTimestamp: { type: Date, required: false },
    submittedAt: { type: Date, required: false },
  },
  {
    collection: 'driver_documents',
    timestamps: true,
  },
);

const kycAuditLogSchema = new Schema<KycAuditLogDoc>(
  {
    driverId: {
      type: Schema.Types.ObjectId,
      ref: 'DriverProfile',
      required: true,
      index: true,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actorRole: {
      type: String,
      enum: ['driver', 'admin'],
      required: true,
    },
    action: {
      type: String,
      enum: [
        'driver_registered',
        'document_uploaded',
        'kyc_resubmitted',
        'admin_viewed_document',
        'kyc_approved',
        'kyc_rejected',
        'driver_suspended',
        'driver_reactivated',
      ],
      required: true,
    },
    previousStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      required: false,
    },
    newStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      required: false,
    },
    documentSlot: {
      type: String,
      enum: [
        'aadhaarFront',
        'aadhaarBack',
        'drivingLicenceFront',
        'drivingLicenceBack',
        'rcBook',
        'driverPhoto',
      ],
      required: false,
    },
    reason: { type: String, required: false, trim: true, maxlength: 500 },
    requestId: { type: String, required: false },
  },
  {
    collection: 'kyc_audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

kycAuditLogSchema.index({ driverId: 1, createdAt: -1 });

export interface ProfileDriverModels {
  DriverProfile: Model<DriverProfileDocument>;
  DriverKycDocument: Model<DriverKycDocumentDoc>;
  KycAuditLog: Model<KycAuditLogDoc>;
}

export function getProfileDriverModels(
  connection: Connection,
): ProfileDriverModels {
  const DriverProfile =
    (connection.models['DriverProfile'] as Model<DriverProfileDocument> | undefined) ??
    connection.model<DriverProfileDocument>('DriverProfile', driverProfileSchema);

  const DriverKycDocument =
    (connection.models['DriverKycDocument'] as Model<DriverKycDocumentDoc> | undefined) ??
    connection.model<DriverKycDocumentDoc>(
      'DriverKycDocument',
      driverKycDocumentSchema,
    );

  const KycAuditLog =
    (connection.models['KycAuditLog'] as Model<KycAuditLogDoc> | undefined) ??
    connection.model<KycAuditLogDoc>('KycAuditLog', kycAuditLogSchema);

  return { DriverProfile, DriverKycDocument, KycAuditLog };
}

