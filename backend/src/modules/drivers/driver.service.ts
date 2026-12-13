import { type Logger } from '../../logs/logger';
import { type PrivateStorageProvider } from '../../storage/privateStorage';
import { type AuthenticatedRequestContext } from '../../types/common';
import { AppError } from '../../utils/appError';
import { type AuthRepository } from '../auth/auth.repository';
import { type AuthTokenBundle } from '../auth/auth.types';
import { sha256Hex } from '../auth/cryptoService';
import { type JwtService } from '../auth/jwtService';
import { type OtpStore } from '../auth/otpRedisStore';
import { type DriverRepository, toDriverPublicDto } from './driver.repository';
import {
  ALL_KYC_SLOTS,
  type AdminDocumentMetaSummary,
  type AdminDriverDto,
  type AdminPanelDocumentItem,
  type AdminPanelDriverDto,
  CORE_REQUIRED_KYC_SLOTS,
  type DriverAvailability,
  type DriverKycDocumentsRecord,
  type DriverKycStatusDto,
  type DriverProfileRecord,
  type DriverPublicDto,
  type DriverVerificationStatus,
  type KycAuditLogRecord,
  type StoredKycDocumentMeta,
} from './driver.types';
import {
  normalizeAutoNumber,
  resolveKycDocumentSlot,
  toExternalDocumentType,
} from './driver.validators';
import {
  buildPrivateKycStorageKey,
  validateKycImageFile,
} from './kycFileValidator';

export interface DriverServiceConfig {
  maxFileSizeBytes: number;
  signedUrlTtlSeconds: number;
}

export type DriverUnavailableHook = (params: {
  driverId: string;
  userId: string;
  reason: 'offline' | 'suspended';
}) => Promise<void> | void;

export class DriverService {
  private readonly driverRepo: DriverRepository;
  private readonly authRepo: AuthRepository;
  private readonly otpStore: OtpStore;
  private readonly storageProvider: PrivateStorageProvider;
  private readonly jwtService: JwtService;
  private readonly logger: Logger;
  private readonly config: DriverServiceConfig;
  private onDriverUnavailable?: DriverUnavailableHook;

  constructor(options: {
    driverRepo: DriverRepository;
    authRepo: AuthRepository;
    otpStore: OtpStore;
    storageProvider: PrivateStorageProvider;
    jwtService: JwtService;
    logger: Logger;
    config: DriverServiceConfig;
    onDriverUnavailable?: DriverUnavailableHook;
  }) {
    this.driverRepo = options.driverRepo;
    this.authRepo = options.authRepo;
    this.otpStore = options.otpStore;
    this.storageProvider = options.storageProvider;
    this.jwtService = options.jwtService;
    this.logger = options.logger;
    this.config = options.config;
    this.onDriverUnavailable = options.onDriverUnavailable;
  }

  public setDriverUnavailableHook(hook: DriverUnavailableHook): void {
    this.onDriverUnavailable = hook;
  }

  private async enforceRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
    message: string,
  ): Promise<void> {
    const res = await this.otpStore.consumeRateLimit(
      scope,
      identifier,
      limit,
      windowSeconds,
    );
    if (!res.allowed) {
      throw new AppError(message, 429, 'RATE_LIMIT_EXCEEDED');
    }
  }

  private async requireOwnedDriver(userId: string): Promise<DriverProfileRecord> {
    const driver = await this.driverRepo.findDriverByUserId(userId);
    if (!driver) {
      throw new AppError(
        'Driver profile not found for this account.',
        404,
        'DRIVER_NOT_FOUND',
      );
    }
    return driver;
  }

  public async assertApprovedDriverForOnlineOperations(
    userId: string,
  ): Promise<DriverProfileRecord> {
    const driver = await this.requireOwnedDriver(userId);
    if (driver.isSuspended || driver.verificationStatus === 'suspended') {
      throw new AppError(
        'Your Driver account is suspended and cannot access online ride operations.',
        403,
        'DRIVER_SUSPENDED',
      );
    }
    if (driver.verificationStatus !== 'approved') {
      throw new AppError(
        'KYC verification must be approved before accessing online ride operations.',
        403,
        'DRIVER_NOT_APPROVED',
      );
    }
    return driver;
  }

  public async registerDriver(params: {
    auth: AuthenticatedRequestContext;
    name: string;
    autoNumber: string;
    upiId?: string;
    ipAddress: string;
    requestId?: string;
  }): Promise<{ driver: DriverPublicDto } & Partial<AuthTokenBundle>> {
    if (params.auth.role === 'admin') {
      throw new AppError(
        'Admin accounts cannot register as Drivers.',
        403,
        'FORBIDDEN',
      );
    }

    await this.enforceRateLimit(
      'driver_reg_ip',
      params.ipAddress,
      10,
      900,
      'Too many Driver registration attempts. Please try again later.',
    );
    await this.enforceRateLimit(
      'driver_reg_user',
      params.auth.userId,
      5,
      900,
      'Too many Driver registration attempts for this account.',
    );

    const normalizedAuto = normalizeAutoNumber(params.autoNumber);
    const created = await this.driverRepo.registerDriver({
      userId: params.auth.userId,
      name: params.name,
      phone: params.auth.user.phone,
      autoNumber: normalizedAuto,
      upiId: params.upiId,
      requestId: params.requestId,
    });

    const session = await this.authRepo.findSessionById(params.auth.sessionId);
    let refreshedBundle: Partial<AuthTokenBundle> = {};
    if (session && session.status === 'active') {
      const issued = this.jwtService.issueSessionTokens({
        userId: params.auth.userId,
        role: 'driver',
        sessionId: session.id,
        familyId: session.familyId,
        amr: session.amr,
        deviceHash: session.deviceHash,
        stepUpAt: session.stepUpAt,
      });
      await this.authRepo.rotateSessionTokenIfMatch({
        sessionId: session.id,
        expectedTokenIdHash: session.currentTokenIdHash,
        nextTokenIdHash: sha256Hex(issued.refreshJti),
        nextExpiresAt: new Date(issued.refreshExpiresAt),
      });
      refreshedBundle = {
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        expiresAt: issued.expiresAt,
        refreshExpiresAt: issued.refreshExpiresAt,
      };
    }

    this.logger.info('Driver profile registered with pending KYC status', {
      driverId: created.id,
      userId: params.auth.userId,
    });

    return {
      driver: toDriverPublicDto(created),
      ...refreshedBundle,
    };
  }

  public async getMyDriverProfile(userId: string): Promise<DriverPublicDto> {
    const driver = await this.requireOwnedDriver(userId);
    return toDriverPublicDto(driver);
  }

  public async updateMyDisplayName(params: {
    auth: AuthenticatedRequestContext;
    name: string;
  }): Promise<DriverPublicDto> {
    const driver = await this.requireOwnedDriver(params.auth.userId);
    const updated = await this.driverRepo.updateDisplayName(
      driver.id,
      params.auth.userId,
      params.name,
    );
    return toDriverPublicDto(updated);
  }

  public async updateMyAvailability(params: {
    auth: AuthenticatedRequestContext;
    availability: DriverAvailability;
  }): Promise<DriverPublicDto> {
    const driver = await this.assertApprovedDriverForOnlineOperations(
      params.auth.userId,
    );
    const updated = await this.driverRepo.updateAvailability(
      driver.id,
      params.availability,
    );
    if (params.availability === 'offline' && this.onDriverUnavailable) {
      await this.onDriverUnavailable({
        driverId: updated.id,
        userId: updated.userId,
        reason: 'offline',
      });
    }
    return toDriverPublicDto(updated);
  }

  public async getMyKycStatus(userId: string): Promise<DriverKycStatusDto> {
    const driver = await this.requireOwnedDriver(userId);
    const docs = await this.driverRepo.findDocumentsByDriverId(driver.id);

    const completedSlots = docs
      ? ALL_KYC_SLOTS.filter((slot) => Boolean(docs[slot]))
      : [];
    const missingRequired = CORE_REQUIRED_KYC_SLOTS.filter(
      (slot) => !docs || !docs[slot],
    );

    return {
      driverId: driver.id,
      verificationStatus: driver.verificationStatus,
      isSuspended: driver.isSuspended,
      ...(driver.rejectionReason ? { rejectionReason: driver.rejectionReason } : {}),
      documentConsentGiven: docs?.documentConsentGiven ?? false,
      ...(docs?.submittedAt ? { submittedAt: docs.submittedAt } : {}),
      completedDocumentTypes: completedSlots.map(toExternalDocumentType),
      missingDocumentTypes: missingRequired.map(toExternalDocumentType),
      allRequiredUploaded:
        missingRequired.length === 0 && Boolean(docs?.documentConsentGiven),
    };
  }

  public async uploadKycDocument(params: {
    auth: AuthenticatedRequestContext;
    documentTypeRaw: string | undefined;
    fileBuffer?: Buffer;
    declaredFilename?: string;
    declaredMimeType?: string;
    isMasked: boolean;
    documentConsentGiven: boolean;
    ipAddress: string;
    requestId?: string;
  }): Promise<{
    documentId: string;
    type: string;
    mimeType: string;
    fileSizeBytes: number;
    uploadedAt: string;
    isMasked: boolean;
    verificationStatus: 'awaitingVerification';
  }> {
    await this.enforceRateLimit(
      'kyc_upload_ip',
      params.ipAddress,
      30,
      900,
      'Too many KYC upload requests from this network. Please try again later.',
    );
    await this.enforceRateLimit(
      'kyc_upload_user',
      params.auth.userId,
      20,
      900,
      'Too many KYC document upload attempts. Please wait before retrying.',
    );

    const driver = await this.requireOwnedDriver(params.auth.userId);
    if (driver.isSuspended || driver.verificationStatus === 'suspended') {
      throw new AppError(
        'Suspended accounts cannot upload or modify KYC documents.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }
    if (driver.verificationStatus === 'approved') {
      throw new AppError(
        'Approved KYC documents are locked. Contact DharRide Support for corrections.',
        403,
        'KYC_MODIFICATION_FORBIDDEN',
      );
    }

    const slot = resolveKycDocumentSlot(params.documentTypeRaw);
    const validated = validateKycImageFile({
      buffer: params.fileBuffer,
      maxFileSizeBytes: this.config.maxFileSizeBytes,
      declaredFilename: params.declaredFilename,
      declaredMimeType: params.declaredMimeType,
    });

    if (!this.storageProvider.isConfigured) {
      throw new AppError(
        'Private KYC document storage is unavailable.',
        503,
        'STORAGE_UNCONFIGURED',
      );
    }

    const existingDocs = await this.driverRepo.findDocumentsByDriverId(driver.id);
    const previousKey = existingDocs?.[slot]?.storageKey;

    const newStorageKey = buildPrivateKycStorageKey({
      driverId: driver.id,
      slot,
      extension: validated.extension,
    });

    // Store new private object first before touching DB or removing previous version.
    await this.storageProvider.putPrivateObject({
      key: newStorageKey,
      body: params.fileBuffer!,
      contentType: validated.mimeType,
      metadata: {
        driverId: driver.id,
        slot,
        sha256: validated.sha256Digest,
      },
    });

    const uploadedAt = new Date().toISOString();
    const docMeta: StoredKycDocumentMeta = {
      slot,
      storageKey: newStorageKey,
      mimeType: validated.mimeType,
      fileSizeBytes: validated.sizeBytes,
      sha256Digest: validated.sha256Digest,
      isMasked: params.isMasked,
      uploadedAt,
    };

    try {
      await this.driverRepo.upsertDocumentSlot({
        driverId: driver.id,
        userId: params.auth.userId,
        meta: docMeta,
        documentConsentGiven: params.documentConsentGiven,
        requestId: params.requestId,
      });
    } catch (error) {
      // Prevent orphaned objects when DB metadata commit fails; never delete previousKey!
      await this.storageProvider.deleteObject(newStorageKey);
      throw error;
    }

    if (previousKey && previousKey !== newStorageKey) {
      await this.storageProvider.deleteObject(previousKey);
    }

    this.logger.info('Driver KYC document stored privately', {
      driverId: driver.id,
      slot,
      sizeBytes: validated.sizeBytes,
    });

    return {
      documentId: `${driver.id}:${slot}`,
      type: toExternalDocumentType(slot),
      mimeType: validated.mimeType,
      fileSizeBytes: validated.sizeBytes,
      uploadedAt,
      isMasked: params.isMasked,
      verificationStatus: 'awaitingVerification',
    };
  }

  public async resubmitKyc(params: {
    auth: AuthenticatedRequestContext;
    documentConsentGiven: boolean;
    requestId?: string;
  }): Promise<DriverPublicDto> {
    await this.enforceRateLimit(
      'kyc_resubmit_user',
      params.auth.userId,
      5,
      900,
      'Too many KYC resubmission requests. Please try again later.',
    );

    const driver = await this.requireOwnedDriver(params.auth.userId);
    if (driver.isSuspended || driver.verificationStatus === 'suspended') {
      throw new AppError(
        'Suspended Driver accounts cannot resubmit KYC applications.',
        403,
        'ACCOUNT_SUSPENDED',
      );
    }
    if (driver.verificationStatus !== 'rejected') {
      throw new AppError(
        'Only rejected KYC applications can be resubmitted.',
        400,
        'KYC_RESUBMIT_NOT_ALLOWED',
      );
    }

    const docs = await this.driverRepo.findDocumentsByDriverId(driver.id);
    const missing = CORE_REQUIRED_KYC_SLOTS.filter((slot) => !docs?.[slot]);
    if (missing.length > 0) {
      throw new AppError(
        'All required KYC documents must be uploaded before resubmitting for review.',
        400,
        'KYC_DOCUMENTS_INCOMPLETE',
      );
    }

    const updated = await this.driverRepo.markKycResubmitted({
      driverId: driver.id,
      userId: params.auth.userId,
      documentConsentGiven: params.documentConsentGiven,
      requestId: params.requestId,
    });

    this.logger.info('Driver resubmitted KYC application for review', {
      driverId: updated.id,
    });

    return toDriverPublicDto(updated);
  }

  private formatAdminDocumentSummary(
    docs: DriverKycDocumentsRecord | null,
  ): AdminDriverDto['documents'] {
    const toMeta = (
      item?: StoredKycDocumentMeta,
    ): AdminDocumentMetaSummary | undefined =>
      item
        ? {
            type: toExternalDocumentType(item.slot),
            mimeType: item.mimeType,
            fileSizeBytes: item.fileSizeBytes,
            isMasked: item.isMasked,
            uploadedAt: item.uploadedAt,
          }
        : undefined;

    return {
      ...(docs?.aadhaarFront ? { aadhaarFront: toMeta(docs.aadhaarFront) } : {}),
      ...(docs?.aadhaarBack ? { aadhaarBack: toMeta(docs.aadhaarBack) } : {}),
      ...(docs?.drivingLicenceFront
        ? { drivingLicenceFront: toMeta(docs.drivingLicenceFront) }
        : {}),
      ...(docs?.drivingLicenceBack
        ? { drivingLicenceBack: toMeta(docs.drivingLicenceBack) }
        : {}),
      ...(docs?.rcBook ? { rcBook: toMeta(docs.rcBook) } : {}),
      ...(docs?.driverPhoto ? { driverPhoto: toMeta(docs.driverPhoto) } : {}),
      documentConsentGiven: docs?.documentConsentGiven ?? false,
      ...(docs?.consentTimestamp ? { consentTimestamp: docs.consentTimestamp } : {}),
      ...(docs?.submittedAt ? { submittedAt: docs.submittedAt } : {}),
    };
  }

  public async listDriversForAdminPanel(
    status?: DriverVerificationStatus,
  ): Promise<AdminPanelDriverDto[]> {
    const drivers = await this.driverRepo.listDrivers(status);
    const docsList = await Promise.all(
      drivers.map((d) => this.driverRepo.findDocumentsByDriverId(d.id)),
    );

    const extFromMime = (mime: string): string => {
      if (mime === 'image/png') return 'png';
      if (mime === 'image/webp') return 'webp';
      return 'jpg';
    };

    const toPanelItem = (
      item?: StoredKycDocumentMeta,
    ): AdminPanelDocumentItem | undefined => {
      if (!item) return undefined;
      const extType = toExternalDocumentType(item.slot);
      return {
        type: extType,
        fileName: `${extType}.${extFromMime(item.mimeType)}`,
        fileSizeBytes: item.fileSizeBytes,
        uploadedAt: item.uploadedAt,
        isMasked: item.isMasked,
        // Keep internal R2 bucket object key private; backend resolves slot token cleanly.
        secureStorageKey: extType,
        mimeType: item.mimeType,
      };
    };

    return drivers.map((driver, index) => {
      const docs = docsList[index];
      return {
        ...toDriverPublicDto(driver),
        documents: {
          ...(docs?.aadhaarFront
            ? { aadhaarFront: toPanelItem(docs.aadhaarFront) }
            : {}),
          ...(docs?.aadhaarBack
            ? { aadhaarBack: toPanelItem(docs.aadhaarBack) }
            : {}),
          ...(docs?.drivingLicenceFront
            ? { drivingLicenceFront: toPanelItem(docs.drivingLicenceFront) }
            : {}),
          ...(docs?.drivingLicenceBack
            ? { drivingLicenceBack: toPanelItem(docs.drivingLicenceBack) }
            : {}),
          ...(docs?.rcBook ? { rcBook: toPanelItem(docs.rcBook) } : {}),
          ...(docs?.driverPhoto
            ? { driverPhoto: toPanelItem(docs.driverPhoto) }
            : {}),
          documentConsentGiven: docs?.documentConsentGiven ?? false,
          ...(docs?.consentTimestamp
            ? { consentTimestamp: docs.consentTimestamp }
            : {}),
          ...(docs?.submittedAt ? { submittedAt: docs.submittedAt } : {}),
        },
      };
    });
  }

  public async listDriversForAdmin(
    status?: DriverVerificationStatus,
  ): Promise<AdminDriverDto[]> {
    const drivers = await this.driverRepo.listDrivers(status);
    const docsList = await Promise.all(
      drivers.map((d) => this.driverRepo.findDocumentsByDriverId(d.id)),
    );

    return drivers.map((driver, index) => ({
      ...toDriverPublicDto(driver),
      documents: this.formatAdminDocumentSummary(docsList[index]),
    }));
  }

  public async getDriverDetailsForAdmin(driverId: string): Promise<{
    driver: AdminDriverDto;
    auditHistory: KycAuditLogRecord[];
  }> {
    const driver = await this.driverRepo.findDriverById(driverId);
    if (!driver) {
      throw new AppError('Driver application not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const [docs, auditHistory] = await Promise.all([
      this.driverRepo.findDocumentsByDriverId(driver.id),
      this.driverRepo.getAuditLogsByDriverId(driver.id),
    ]);

    return {
      driver: {
        ...toDriverPublicDto(driver),
        documents: this.formatAdminDocumentSummary(docs),
      },
      auditHistory,
    };
  }

  public async getAdminSignedKycDocumentUrl(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    documentTypeRaw: string;
    requestId?: string;
  }): Promise<{
    driverId: string;
    documentType: string;
    signedUrl: string;
    expiresInSeconds: number;
    mimeType: string;
    fileSizeBytes: number;
    isMasked: boolean;
  }> {
    const slot = resolveKycDocumentSlot(params.documentTypeRaw);
    const driver = await this.driverRepo.findDriverById(params.driverId);
    if (!driver) {
      throw new AppError('Driver not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const docs = await this.driverRepo.findDocumentsByDriverId(driver.id);
    const item = docs?.[slot];
    if (!item) {
      throw new AppError(
        `KYC document '${toExternalDocumentType(slot)}' has not been uploaded for this Driver.`,
        404,
        'DOCUMENT_NOT_FOUND',
      );
    }

    const signed = await this.storageProvider.createSignedReadUrl(
      item.storageKey,
      this.config.signedUrlTtlSeconds,
    );

    await this.driverRepo.recordAuditLog({
      driverId: driver.id,
      actorUserId: params.adminAuth.userId,
      actorRole: 'admin',
      action: 'admin_viewed_document',
      documentSlot: slot,
      requestId: params.requestId,
    });

    this.logger.info('Admin generated private KYC document preview URL', {
      adminUserId: params.adminAuth.userId,
      driverId: driver.id,
      slot,
    });

    return {
      driverId: driver.id,
      documentType: toExternalDocumentType(slot),
      signedUrl: signed.signedUrl,
      expiresInSeconds: signed.expiresInSeconds,
      mimeType: item.mimeType,
      fileSizeBytes: item.fileSizeBytes,
      isMasked: item.isMasked,
    };
  }

  public async getAdminSignedKycDocumentUrlByKey(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    keyOrType: string;
    requestId?: string;
  }) {
    const cleanKey = params.keyOrType.trim();
    if (!cleanKey) {
      throw new AppError(
        'Document key or type query parameter is required.',
        400,
        'INVALID_DOCUMENT_TYPE',
      );
    }

    const docs = await this.driverRepo.findDocumentsByDriverId(params.driverId);
    if (docs) {
      for (const slot of ALL_KYC_SLOTS) {
        if (docs[slot]?.storageKey === cleanKey) {
          return this.getAdminSignedKycDocumentUrl({
            adminAuth: params.adminAuth,
            driverId: params.driverId,
            documentTypeRaw: slot,
            requestId: params.requestId,
          });
        }
      }
    }

    return this.getAdminSignedKycDocumentUrl({
      adminAuth: params.adminAuth,
      driverId: params.driverId,
      documentTypeRaw: cleanKey,
      requestId: params.requestId,
    });
  }

  public async approveDriverByAdmin(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    requestId?: string;
  }): Promise<DriverPublicDto> {
    const driver = await this.driverRepo.findDriverById(params.driverId);
    if (!driver) {
      throw new AppError('Driver application not found.', 404, 'DRIVER_NOT_FOUND');
    }

    const docs = await this.driverRepo.findDocumentsByDriverId(driver.id);
    const missing = CORE_REQUIRED_KYC_SLOTS.filter((slot) => !docs?.[slot]);
    if (missing.length > 0 || !docs?.documentConsentGiven) {
      throw new AppError(
        'Cannot approve Driver until all required KYC documents and consent are submitted.',
        400,
        'KYC_DOCUMENTS_INCOMPLETE',
      );
    }

    const updated = await this.driverRepo.approveDriver({
      driverId: driver.id,
      adminUserId: params.adminAuth.userId,
      requestId: params.requestId,
    });

    this.logger.info('Admin approved Driver KYC application', {
      adminUserId: params.adminAuth.userId,
      driverId: updated.id,
    });

    return toDriverPublicDto(updated);
  }

  public async rejectDriverByAdmin(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverPublicDto> {
    const updated = await this.driverRepo.rejectDriver({
      driverId: params.driverId,
      adminUserId: params.adminAuth.userId,
      reason: params.reason,
      requestId: params.requestId,
    });

    this.logger.info('Admin rejected Driver KYC application', {
      adminUserId: params.adminAuth.userId,
      driverId: updated.id,
    });

    return toDriverPublicDto(updated);
  }

  public async suspendDriverByAdmin(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason: string;
    requestId?: string;
  }): Promise<DriverPublicDto> {
    const updated = await this.driverRepo.suspendDriver({
      driverId: params.driverId,
      adminUserId: params.adminAuth.userId,
      reason: params.reason,
      requestId: params.requestId,
    });

    if (this.onDriverUnavailable) {
      await this.onDriverUnavailable({
        driverId: updated.id,
        userId: updated.userId,
        reason: 'suspended',
      });
    }

    this.logger.info('Admin suspended Driver account', {
      adminUserId: params.adminAuth.userId,
      driverId: updated.id,
    });

    return toDriverPublicDto(updated);
  }

  public async reactivateDriverByAdmin(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    reason?: string;
    requestId?: string;
  }): Promise<DriverPublicDto> {
    const updated = await this.driverRepo.reactivateDriver({
      driverId: params.driverId,
      adminUserId: params.adminAuth.userId,
      reason: params.reason,
      requestId: params.requestId,
    });

    this.logger.info('Admin reactivated Driver account', {
      adminUserId: params.adminAuth.userId,
      driverId: updated.id,
      restoredStatus: updated.verificationStatus,
    });

    return toDriverPublicDto(updated);
  }

  public async updateDriverAvailabilityByAdmin(params: {
    adminAuth: AuthenticatedRequestContext;
    driverId: string;
    availability: DriverAvailability;
  }): Promise<DriverPublicDto> {
    const updated = await this.driverRepo.updateAvailability(
      params.driverId,
      params.availability,
    );
    if (params.availability === 'offline' && this.onDriverUnavailable) {
      await this.onDriverUnavailable({
        driverId: updated.id,
        userId: updated.userId,
        reason: 'offline',
      });
    }
    this.logger.info('Admin updated Driver availability', {
      adminUserId: params.adminAuth.userId,
      driverId: updated.id,
      availability: updated.availability,
    });
    return toDriverPublicDto(updated);
  }
}
