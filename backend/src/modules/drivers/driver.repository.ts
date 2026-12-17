import { type Connection, Types } from 'mongoose';
import { AppError } from '../../utils/appError';
import { getProfileAuthModels } from '../auth/auth.models';
import {
  type DriverKycDocumentDoc,
  type DriverProfileDocument,
  getProfileDriverModels,
  type KycAuditLogDoc,
  type StoredKycSlotSubdoc,
} from './driver.models';
import {
  ALL_KYC_SLOTS,
  type DriverAvailability,
  type DriverKycDocumentsRecord,
  type DriverProfileRecord,
  type DriverPublicDto,
  type DriverVerificationStatus,
  type KycAuditAction,
  type KycAuditLogRecord,
  type KycDocumentSlot,
  type StoredKycDocumentMeta,
} from './driver.types';

export interface DriverRepository {
  registerDriver(params: {
    userId: string;
    name: string;
    phone: string;
    autoNumber: string;
    upiId?: string;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  findDriverByUserId(userId: string): Promise<DriverProfileRecord | null>;
  findDriverById(driverId: string): Promise<DriverProfileRecord | null>;
  listDrivers(status?: DriverVerificationStatus): Promise<DriverProfileRecord[]>;
  updateDisplayName(
    driverId: string,
    userId: string,
    name: string,
  ): Promise<DriverProfileRecord>;
  updateAvailability(
    driverId: string,
    availability: DriverAvailability,
  ): Promise<DriverProfileRecord>;
  findDocumentsByDriverId(
    driverId: string,
  ): Promise<DriverKycDocumentsRecord | null>;
  upsertDocumentSlot(params: {
    driverId: string;
    userId: string;
    meta: StoredKycDocumentMeta;
    documentConsentGiven?: boolean;
    requestId?: string;
  }): Promise<DriverKycDocumentsRecord>;
  markKycResubmitted(params: {
    driverId: string;
    userId: string;
    documentConsentGiven: boolean;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  approveDriver(params: {
    driverId: string;
    adminUserId: string;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  rejectDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  suspendDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  reactivateDriver(params: {
    driverId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string;
  }): Promise<DriverProfileRecord>;
  recordAuditLog(input: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    previousStatus?: DriverVerificationStatus;
    newStatus?: DriverVerificationStatus;
    documentSlot?: KycDocumentSlot;
    reason?: string;
    requestId?: string;
  }): Promise<void>;
  getAuditLogsByDriverId(driverId: string): Promise<KycAuditLogRecord[]>;
}

export function toDriverPublicDto(record: DriverProfileRecord): DriverPublicDto {
  return {
    id: record.id,
    userId: record.userId,
    name: record.name,
    phone: record.phone,
    autoNumber: record.autoNumber,
    ...(record.upiId ? { upiId: record.upiId } : {}),
    verificationStatus: record.verificationStatus,
    ...(record.rejectionReason ? { rejectionReason: record.rejectionReason } : {}),
    isSuspended: record.isSuspended,
    availability: record.availability,
    rating: record.rating,
    totalRides: record.totalRides,
    totalEarnings: record.totalEarnings,
    createdAt: record.createdAt,
  };
}

function mapDriverDoc(doc: DriverProfileDocument): DriverProfileRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    name: doc.name,
    phone: doc.phone,
    autoNumber: doc.autoNumber,
    upiId: doc.upiId,
    verificationStatus: doc.verificationStatus,
    rejectionReason: doc.rejectionReason,
    isSuspended: doc.isSuspended,
    availability: doc.availability,
    rating: doc.rating,
    totalRides: doc.totalRides,
    totalEarnings: doc.totalEarnings,
    profileImage: doc.profileImage,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapSlotSubdoc(
  sub?: StoredKycSlotSubdoc,
): StoredKycDocumentMeta | undefined {
  if (!sub) return undefined;
  return {
    slot: sub.slot,
    storageKey: sub.storageKey,
    mimeType: sub.mimeType,
    fileSizeBytes: sub.fileSizeBytes,
    sha256Digest: sub.sha256Digest,
    isMasked: sub.isMasked,
    uploadedAt: sub.uploadedAt.toISOString(),
  };
}

function mapKycDoc(doc: DriverKycDocumentDoc): DriverKycDocumentsRecord {
  const mapped: DriverKycDocumentsRecord = {
    driverId: doc.driverId.toString(),
    userId: doc.userId.toString(),
    documentConsentGiven: doc.documentConsentGiven,
    consentTimestamp: doc.consentTimestamp?.toISOString(),
    submittedAt: doc.submittedAt?.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };

  for (const slot of ALL_KYC_SLOTS) {
    const slotValue = mapSlotSubdoc(doc[slot]);
    if (slotValue) {
      mapped[slot] = slotValue;
    }
  }
  return mapped;
}

function mapAuditDoc(doc: KycAuditLogDoc): KycAuditLogRecord {
  return {
    id: doc._id.toString(),
    driverId: doc.driverId.toString(),
    actorUserId: doc.actorUserId.toString(),
    actorRole: doc.actorRole,
    action: doc.action,
    previousStatus: doc.previousStatus,
    newStatus: doc.newStatus,
    documentSlot: doc.documentSlot,
    reason: doc.reason,
    requestId: doc.requestId,
    createdAt: doc.createdAt.toISOString(),
  };
}

export class MongooseDriverRepository implements DriverRepository {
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
    return {
      ...getProfileAuthModels(conn),
      ...getProfileDriverModels(conn),
    };
  }

  public async registerDriver(params: {
    userId: string;
    name: string;
    phone: string;
    autoNumber: string;
    upiId?: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (!Types.ObjectId.isValid(params.userId)) {
      throw new AppError('Invalid authenticated user ID.', 400, 'INVALID_USER');
    }

    const { User, AuthSession, DriverProfile, KycAuditLog } = this.getModels();
    const userObjectId = new Types.ObjectId(params.userId);

    const user = await User.findById(userObjectId).exec();
    if (!user) {
      throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
    }
    if (user.role === 'admin') {
      throw new AppError(
        'Admin accounts cannot register as Drivers.',
        403,
        'FORBIDDEN',
      );
    }

    const existingForUser = await DriverProfile.findOne({
      userId: userObjectId,
    }).exec();
    if (existingForUser) {
      throw new AppError(
        'A Driver profile is already registered for this account.',
        409,
        'DRIVER_ALREADY_REGISTERED',
      );
    }

    let createdDoc: DriverProfileDocument;
    try {
      createdDoc = await DriverProfile.create({
        userId: userObjectId,
        name: params.name.trim(),
        phone: user.phone,
        autoNumber: params.autoNumber.trim().toUpperCase(),
        ...(params.upiId ? { upiId: params.upiId.trim() } : {}),
        verificationStatus: 'pending',
        isSuspended: false,
        availability: 'offline',
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new AppError(
          'Duplicate Driver registration: vehicle number or mobile number is already registered.',
          409,
          'DRIVER_ALREADY_REGISTERED',
        );
      }
      throw error;
    }

    if (user.role !== 'driver') {
      await User.updateOne(
        { _id: userObjectId, role: 'customer' },
        { $set: { role: 'driver', name: params.name.trim() } },
      ).exec();
      await AuthSession.updateMany(
        { userId: userObjectId, status: 'active' },
        { $set: { role: 'driver' } },
      ).exec();
    } else if (user.name !== params.name.trim()) {
      await User.updateOne(
        { _id: userObjectId },
        { $set: { name: params.name.trim() } },
      ).exec();
    }

    await KycAuditLog.create({
      driverId: createdDoc._id,
      actorUserId: userObjectId,
      actorRole: 'driver',
      action: 'driver_registered',
      newStatus: 'pending',
      requestId: params.requestId,
    });

    return mapDriverDoc(createdDoc);
  }

  public async findDriverByUserId(
    userId: string,
  ): Promise<DriverProfileRecord | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }
    const { DriverProfile } = this.getModels();
    const doc = await DriverProfile.findOne({
      userId: new Types.ObjectId(userId),
    }).exec();
    return doc ? mapDriverDoc(doc) : null;
  }

  public async findDriverById(
    driverId: string,
  ): Promise<DriverProfileRecord | null> {
    if (!Types.ObjectId.isValid(driverId)) {
      return null;
    }
    const { DriverProfile } = this.getModels();
    const doc = await DriverProfile.findById(driverId).exec();
    return doc ? mapDriverDoc(doc) : null;
  }

  public async listDrivers(
    status?: DriverVerificationStatus,
  ): Promise<DriverProfileRecord[]> {
    const { DriverProfile } = this.getModels();
    const query = status ? { verificationStatus: status } : {};
    const docs = await DriverProfile.find(query)
      .sort({ createdAt: -1 })
      .limit(200)
      .exec();
    return docs.map(mapDriverDoc);
  }

  public async updateDisplayName(
    driverId: string,
    userId: string,
    name: string,
  ): Promise<DriverProfileRecord> {
    if (!Types.ObjectId.isValid(driverId) || !Types.ObjectId.isValid(userId)) {
      throw new AppError('Invalid Driver identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile, User } = this.getModels();
    const cleanName = name.trim();

    const updated = await DriverProfile.findOneAndUpdate(
      { _id: driverId, userId: new Types.ObjectId(userId) },
      { $set: { name: cleanName } },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError('Driver profile not found.', 404, 'DRIVER_NOT_FOUND');
    }

    await User.updateOne(
      { _id: new Types.ObjectId(userId) },
      { $set: { name: cleanName } },
    ).exec();

    return mapDriverDoc(updated);
  }

  public async updateAvailability(
    driverId: string,
    availability: DriverAvailability,
  ): Promise<DriverProfileRecord> {
    if (!Types.ObjectId.isValid(driverId)) {
      throw new AppError('Invalid Driver identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile } = this.getModels();
    const updated = await DriverProfile.findOneAndUpdate(
      {
        _id: driverId,
        verificationStatus: 'approved',
        isSuspended: false,
      },
      { $set: { availability } },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError(
        'Driver must be KYC-approved and active before changing availability.',
        403,
        'DRIVER_NOT_APPROVED',
      );
    }
    return mapDriverDoc(updated);
  }

  public async findDocumentsByDriverId(
    driverId: string,
  ): Promise<DriverKycDocumentsRecord | null> {
    if (!Types.ObjectId.isValid(driverId)) {
      return null;
    }
    const { DriverKycDocument } = this.getModels();
    const doc = await DriverKycDocument.findOne({
      driverId: new Types.ObjectId(driverId),
    }).exec();
    return doc ? mapKycDoc(doc) : null;
  }

  public async upsertDocumentSlot(params: {
    driverId: string;
    userId: string;
    meta: StoredKycDocumentMeta;
    documentConsentGiven?: boolean;
    requestId?: string;
  }): Promise<DriverKycDocumentsRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.userId)
    ) {
      throw new AppError('Invalid Driver identifier.', 400, 'INVALID_DRIVER_ID');
    }

    const { DriverKycDocument, KycAuditLog } = this.getModels();
    const now = new Date();
    const slotPath = params.meta.slot;

    const setPayload: Record<string, unknown> = {
      [slotPath]: {
        slot: params.meta.slot,
        storageKey: params.meta.storageKey,
        mimeType: params.meta.mimeType,
        fileSizeBytes: params.meta.fileSizeBytes,
        sha256Digest: params.meta.sha256Digest,
        isMasked: params.meta.isMasked,
        uploadedAt: new Date(params.meta.uploadedAt),
      },
    };

    if (params.documentConsentGiven) {
      setPayload.documentConsentGiven = true;
      setPayload.consentTimestamp = now;
    }

    const updated = await DriverKycDocument.findOneAndUpdate(
      { driverId: new Types.ObjectId(params.driverId) },
      {
        $set: setPayload,
        $setOnInsert: {
          driverId: new Types.ObjectId(params.driverId),
          userId: new Types.ObjectId(params.userId),
          submittedAt: now,
        },
      },
      { returnDocument: 'after', upsert: true },
    ).exec();

    await KycAuditLog.create({
      driverId: new Types.ObjectId(params.driverId),
      actorUserId: new Types.ObjectId(params.userId),
      actorRole: 'driver',
      action: 'document_uploaded',
      documentSlot: params.meta.slot,
      requestId: params.requestId,
    });

    return mapKycDoc(updated);
  }

  public async markKycResubmitted(params: {
    driverId: string;
    userId: string;
    documentConsentGiven: boolean;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.userId)
    ) {
      throw new AppError('Invalid Driver identifier.', 400, 'INVALID_DRIVER_ID');
    }

    const { DriverProfile, DriverKycDocument, KycAuditLog } = this.getModels();
    const now = new Date();

    const updatedDriver = await DriverProfile.findOneAndUpdate(
      {
        _id: params.driverId,
        userId: new Types.ObjectId(params.userId),
        verificationStatus: 'rejected',
        isSuspended: false,
      },
      {
        $set: {
          verificationStatus: 'pending',
          availability: 'offline',
        },
        $unset: { rejectionReason: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updatedDriver) {
      throw new AppError(
        'Only non-suspended Drivers with rejected KYC can resubmit for review.',
        400,
        'KYC_RESUBMIT_NOT_ALLOWED',
      );
    }

    if (params.documentConsentGiven) {
      await DriverKycDocument.updateOne(
        { driverId: updatedDriver._id },
        {
          $set: {
            documentConsentGiven: true,
            consentTimestamp: now,
            submittedAt: now,
          },
        },
      ).exec();
    }

    await KycAuditLog.create({
      driverId: updatedDriver._id,
      actorUserId: new Types.ObjectId(params.userId),
      actorRole: 'driver',
      action: 'kyc_resubmitted',
      previousStatus: 'rejected',
      newStatus: 'pending',
      requestId: params.requestId,
    });

    return mapDriverDoc(updatedDriver);
  }

  public async approveDriver(params: {
    driverId: string;
    adminUserId: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.adminUserId)
    ) {
      throw new AppError('Invalid identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile, KycAuditLog } = this.getModels();
    const existing = await DriverProfile.findById(params.driverId).exec();
    if (!existing) {
      throw new AppError('Driver application not found.', 404, 'DRIVER_NOT_FOUND');
    }
    if (existing.isSuspended || existing.verificationStatus === 'suspended') {
      throw new AppError(
        'Suspended Driver cannot be approved via onboarding approval.',
        400,
        'INVALID_STATUS_TRANSITION',
      );
    }

    const prevStatus = existing.verificationStatus;
    const updated = await DriverProfile.findOneAndUpdate(
      { _id: existing._id, verificationStatus: 'pending', isSuspended: false },
      {
        $set: { verificationStatus: 'approved' },
        $unset: { rejectionReason: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError(
        `Driver status '${prevStatus}' cannot transition to approved.`,
        400,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await KycAuditLog.create({
      driverId: updated._id,
      actorUserId: new Types.ObjectId(params.adminUserId),
      actorRole: 'admin',
      action: 'kyc_approved',
      previousStatus: prevStatus,
      newStatus: 'approved',
      requestId: params.requestId,
    });

    return mapDriverDoc(updated);
  }

  public async rejectDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.adminUserId)
    ) {
      throw new AppError('Invalid identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile, KycAuditLog } = this.getModels();
    const existing = await DriverProfile.findById(params.driverId).exec();
    if (!existing) {
      throw new AppError('Driver application not found.', 404, 'DRIVER_NOT_FOUND');
    }
    if (existing.isSuspended || existing.verificationStatus === 'suspended') {
      throw new AppError(
        'Suspended Driver cannot transition to rejected.',
        400,
        'INVALID_STATUS_TRANSITION',
      );
    }

    const prevStatus = existing.verificationStatus;
    const updated = await DriverProfile.findOneAndUpdate(
      { _id: existing._id, verificationStatus: 'pending', isSuspended: false },
      {
        $set: {
          verificationStatus: 'rejected',
          rejectionReason: params.reason.trim(),
          availability: 'offline',
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError(
        `Driver status '${prevStatus}' cannot transition to rejected.`,
        400,
        'INVALID_STATUS_TRANSITION',
      );
    }

    await KycAuditLog.create({
      driverId: updated._id,
      actorUserId: new Types.ObjectId(params.adminUserId),
      actorRole: 'admin',
      action: 'kyc_rejected',
      previousStatus: prevStatus,
      newStatus: 'rejected',
      reason: params.reason.trim(),
      requestId: params.requestId,
    });

    return mapDriverDoc(updated);
  }

  public async suspendDriver(params: {
    driverId: string;
    adminUserId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.adminUserId)
    ) {
      throw new AppError('Invalid identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile, User, AuthSession, KycAuditLog } = this.getModels();
    const existing = await DriverProfile.findById(params.driverId).exec();
    if (!existing) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const prevStatus = existing.verificationStatus;
    const updated = await DriverProfile.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          isSuspended: true,
          verificationStatus: 'suspended',
          availability: 'offline',
          rejectionReason: params.reason.trim(),
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }

    await User.updateOne(
      { _id: existing.userId },
      {
        $set: {
          isSuspended: true,
          suspensionReason: params.reason.trim(),
        },
      },
    ).exec();

    await AuthSession.updateMany(
      { userId: existing.userId, status: 'active' },
      {
        $set: {
          status: 'revoked',
          revokedReason: 'driver_suspended',
        },
      },
    ).exec();

    await KycAuditLog.create({
      driverId: updated._id,
      actorUserId: new Types.ObjectId(params.adminUserId),
      actorRole: 'admin',
      action: 'driver_suspended',
      previousStatus: prevStatus,
      newStatus: 'suspended',
      reason: params.reason.trim(),
      requestId: params.requestId,
    });

    return mapDriverDoc(updated);
  }

  public async reactivateDriver(params: {
    driverId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string;
  }): Promise<DriverProfileRecord> {
    if (
      !Types.ObjectId.isValid(params.driverId) ||
      !Types.ObjectId.isValid(params.adminUserId)
    ) {
      throw new AppError('Invalid identifier.', 400, 'INVALID_DRIVER_ID');
    }
    const { DriverProfile, User, KycAuditLog } = this.getModels();
    const existing = await DriverProfile.findById(params.driverId).exec();
    if (!existing) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }
    if (!existing.isSuspended && existing.verificationStatus !== 'suspended') {
      throw new AppError(
        'Only suspended Driver accounts can be reactivated.',
        409,
        'INVALID_STATUS_TRANSITION',
      );
    }

    // Never elevate unapproved/rejected drivers on reactivation; inspect audit history.
    const lastKycDecision = await KycAuditLog.findOne({
      driverId: existing._id,
      action: { $in: ['kyc_approved', 'kyc_rejected'] },
    })
      .sort({ createdAt: -1 })
      .exec();
    const restoredStatus: DriverVerificationStatus =
      lastKycDecision?.action === 'kyc_approved'
        ? 'approved'
        : lastKycDecision?.action === 'kyc_rejected'
          ? 'rejected'
          : 'pending';

    const updated = await DriverProfile.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          isSuspended: false,
          verificationStatus: restoredStatus,
          availability: 'offline',
        },
        $unset: { rejectionReason: 1 },
      },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }

    await User.updateOne(
      { _id: existing.userId },
      {
        $set: { isSuspended: false },
        $unset: { suspensionReason: 1 },
      },
    ).exec();

    await KycAuditLog.create({
      driverId: updated._id,
      actorUserId: new Types.ObjectId(params.adminUserId),
      actorRole: 'admin',
      action: 'driver_reactivated',
      previousStatus: 'suspended',
      newStatus: restoredStatus,
      reason: params.reason?.trim() || 'Reactivated by Administrator',
      requestId: params.requestId,
    });

    return mapDriverDoc(updated);
  }

  public async recordAuditLog(input: {
    driverId: string;
    actorUserId: string;
    actorRole: 'driver' | 'admin';
    action: KycAuditAction;
    previousStatus?: DriverVerificationStatus;
    newStatus?: DriverVerificationStatus;
    documentSlot?: KycDocumentSlot;
    reason?: string;
    requestId?: string;
  }): Promise<void> {
    if (
      !Types.ObjectId.isValid(input.driverId) ||
      !Types.ObjectId.isValid(input.actorUserId)
    ) {
      return;
    }
    const { KycAuditLog } = this.getModels();
    await KycAuditLog.create({
      driverId: new Types.ObjectId(input.driverId),
      actorUserId: new Types.ObjectId(input.actorUserId),
      actorRole: input.actorRole,
      action: input.action,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      documentSlot: input.documentSlot,
      reason: input.reason,
      requestId: input.requestId,
    });
  }

  public async getAuditLogsByDriverId(
    driverId: string,
  ): Promise<KycAuditLogRecord[]> {
    if (!Types.ObjectId.isValid(driverId)) {
      return [];
    }
    const { KycAuditLog } = this.getModels();
    const docs = await KycAuditLog.find({
      driverId: new Types.ObjectId(driverId),
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();
    return docs.map(mapAuditDoc);
  }
}

