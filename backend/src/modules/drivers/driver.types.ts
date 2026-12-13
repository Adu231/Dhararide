export type DriverVerificationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended';

export type DriverAvailability = 'online' | 'offline';

export type KycDocumentSlot =
  | 'aadhaarFront'
  | 'aadhaarBack'
  | 'drivingLicenceFront'
  | 'drivingLicenceBack'
  | 'rcBook'
  | 'driverPhoto';

export type KycDocumentInputType =
  | 'aadhaarFront'
  | 'aadhaarBack'
  | 'drivingLicenceFront'
  | 'drivingLicenceBack'
  | 'drivingLicence'
  | 'rcBook'
  | 'driverProfilePhoto'
  | 'driverPhoto'
  | 'govtIdFront'
  | 'govtIdBack';

export const CORE_REQUIRED_KYC_SLOTS: readonly KycDocumentSlot[] = [
  'aadhaarFront',
  'aadhaarBack',
  'drivingLicenceFront',
  'rcBook',
  'driverPhoto',
] as const;

export const ALL_KYC_SLOTS: readonly KycDocumentSlot[] = [
  'aadhaarFront',
  'aadhaarBack',
  'drivingLicenceFront',
  'drivingLicenceBack',
  'rcBook',
  'driverPhoto',
] as const;

export interface StoredKycDocumentMeta {
  slot: KycDocumentSlot;
  storageKey: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileSizeBytes: number;
  sha256Digest: string;
  isMasked: boolean;
  uploadedAt: string;
}

export interface DriverKycDocumentsRecord {
  driverId: string;
  userId: string;
  aadhaarFront?: StoredKycDocumentMeta;
  aadhaarBack?: StoredKycDocumentMeta;
  drivingLicenceFront?: StoredKycDocumentMeta;
  drivingLicenceBack?: StoredKycDocumentMeta;
  rcBook?: StoredKycDocumentMeta;
  driverPhoto?: StoredKycDocumentMeta;
  documentConsentGiven: boolean;
  consentTimestamp?: string;
  submittedAt?: string;
  updatedAt: string;
}

export interface DriverProfileRecord {
  id: string;
  userId: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface DriverPublicDto {
  id: string;
  userId: string;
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
  createdAt: string;
}

export interface DriverKycStatusDto {
  driverId: string;
  verificationStatus: DriverVerificationStatus;
  isSuspended: boolean;
  rejectionReason?: string;
  documentConsentGiven: boolean;
  submittedAt?: string;
  completedDocumentTypes: string[];
  missingDocumentTypes: string[];
  allRequiredUploaded: boolean;
}

export type KycAuditAction =
  | 'driver_registered'
  | 'document_uploaded'
  | 'kyc_resubmitted'
  | 'admin_viewed_document'
  | 'kyc_approved'
  | 'kyc_rejected'
  | 'driver_suspended'
  | 'driver_reactivated';

export interface KycAuditLogRecord {
  id: string;
  driverId: string;
  actorUserId: string;
  actorRole: 'driver' | 'admin';
  action: KycAuditAction;
  previousStatus?: DriverVerificationStatus;
  newStatus?: DriverVerificationStatus;
  documentSlot?: KycDocumentSlot;
  reason?: string;
  requestId?: string;
  createdAt: string;
}

export interface AdminDocumentMetaSummary {
  type: string;
  mimeType: string;
  fileSizeBytes: number;
  isMasked: boolean;
  uploadedAt: string;
}

export interface AdminPanelDocumentItem {
  type: string;
  fileName: string;
  fileSizeBytes: number;
  uploadedAt: string;
  isMasked: boolean;
  secureStorageKey: string;
  mimeType: string;
}

export interface AdminDriverDto extends DriverPublicDto {
  documents: {
    aadhaarFront?: AdminDocumentMetaSummary;
    aadhaarBack?: AdminDocumentMetaSummary;
    drivingLicenceFront?: AdminDocumentMetaSummary;
    drivingLicenceBack?: AdminDocumentMetaSummary;
    rcBook?: AdminDocumentMetaSummary;
    driverPhoto?: AdminDocumentMetaSummary;
    documentConsentGiven: boolean;
    consentTimestamp?: string;
    submittedAt?: string;
  };
}

export interface AdminPanelDriverDto extends DriverPublicDto {
  documents: {
    aadhaarFront?: AdminPanelDocumentItem;
    aadhaarBack?: AdminPanelDocumentItem;
    drivingLicenceFront?: AdminPanelDocumentItem;
    drivingLicenceBack?: AdminPanelDocumentItem;
    rcBook?: AdminPanelDocumentItem;
    driverPhoto?: AdminPanelDocumentItem;
    documentConsentGiven: boolean;
    consentTimestamp?: string;
    submittedAt?: string;
  };
}

