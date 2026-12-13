import { z } from 'zod';
import { AppError } from '../../utils/appError';
import { type KycDocumentSlot } from './driver.types';

const AUTO_NUMBER_PATTERN = /^[A-Z]{2}[- ]?\d{2}[- ]?[A-Z]{1,2}[- ]?\d{4}$/;
const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;

export function normalizeAutoNumber(rawAuto: string): string {
  const clean = rawAuto.trim().toUpperCase().replace(/\s+/g, '');
  if (!AUTO_NUMBER_PATTERN.test(clean)) {
    throw new AppError(
      'Please enter a valid auto-rickshaw registration number (e.g. MH-25-AZ-4589).',
      400,
      'INVALID_VEHICLE_NUMBER',
    );
  }
  const compact = clean.replace(/-/g, '');
  const state = compact.slice(0, 2);
  const rto = compact.slice(2, 4);
  const numberPart = compact.slice(-4);
  const series = compact.slice(4, -4);
  return `${state}-${rto}-${series}-${numberPart}`;
}

export const registerDriverBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Driver name must be at least 2 characters')
      .max(100, 'Driver name must not exceed 100 characters'),
    autoNumber: z
      .string()
      .trim()
      .min(8, 'Vehicle registration number is required')
      .max(20),
    upiId: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .string()
        .trim()
        .regex(UPI_ID_PATTERN, 'Invalid UPI ID format')
        .optional(),
    ),
  })
  .strict();

export const updateDriverNameBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters')
      .max(100, 'Display name must not exceed 100 characters'),
  })
  .strict();

export const updateDriverAvailabilityBodySchema = z
  .object({
    availability: z.enum(['online', 'offline']),
  })
  .strict();

export const resubmitKycBodySchema = z
  .object({
    documentConsentGiven: z.literal(true, {
      errorMap: () => ({
        message: 'Explicit KYC document verification consent is required.',
      }),
    }),
  })
  .strict();

export const adminListDriversQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
});

export const adminRejectDriverBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Rejection reason must be at least 5 characters')
      .max(500, 'Rejection reason must not exceed 500 characters'),
  })
  .strict();

export const adminSuspendDriverBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, 'Suspension reason must be at least 5 characters')
      .max(500, 'Suspension reason must not exceed 500 characters'),
  })
  .strict();

export function resolveKycDocumentSlot(rawType: string | undefined): KycDocumentSlot {
  switch (rawType?.trim()) {
    case 'aadhaarFront':
    case 'govtIdFront':
      return 'aadhaarFront';
    case 'aadhaarBack':
    case 'govtIdBack':
      return 'aadhaarBack';
    case 'drivingLicenceFront':
    case 'drivingLicence':
      return 'drivingLicenceFront';
    case 'drivingLicenceBack':
      return 'drivingLicenceBack';
    case 'rcBook':
      return 'rcBook';
    case 'driverProfilePhoto':
    case 'driverPhoto':
      return 'driverPhoto';
    default:
      throw new AppError(
        'Unsupported KYC document type specified.',
        400,
        'INVALID_DOCUMENT_TYPE',
      );
  }
}

export function toExternalDocumentType(slot: KycDocumentSlot): string {
  return slot === 'driverPhoto' ? 'driverProfilePhoto' : slot;
}

