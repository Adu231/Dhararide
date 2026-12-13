import crypto from 'node:crypto';
import { AppError } from '../../utils/appError';

export interface ValidatedKycImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'jpg' | 'png' | 'webp';
  sizeBytes: number;
  sha256Digest: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BLOCKED_EXTENSIONS = new Set([
  'exe',
  'dll',
  'bat',
  'cmd',
  'sh',
  'bash',
  'ps1',
  'vbs',
  'js',
  'mjs',
  'cjs',
  'ts',
  'php',
  'py',
  'rb',
  'pl',
  'jar',
  'apk',
  'msi',
  'elf',
  'svg',
  'html',
  'htm',
  'xml',
  'zip',
]);

const EXTENSION_TO_CANONICAL_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function containsDangerousHeader(buffer: Buffer): boolean {
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    // MZ (Windows PE / DOS executable)
    return true;
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    // \x7fELF (Linux/Unix ELF binary)
    return true;
  }
  if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) {
    // #! script shebang
    return true;
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    // ZIP / JAR / APK archive
    return true;
  }
  if (
    buffer.length >= 4 &&
    ((buffer[0] === 0xca &&
      buffer[1] === 0xfe &&
      buffer[2] === 0xba &&
      buffer[3] === 0xbe) ||
      (buffer[0] === 0xcf &&
        buffer[1] === 0xfa &&
        buffer[2] === 0xed &&
        buffer[3] === 0xfe))
  ) {
    // Mach-O binary
    return true;
  }

  const headText = buffer
    .subarray(0, Math.min(buffer.length, 256))
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<?php') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<html') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<script')
  ) {
    return true;
  }
  return false;
}

function detectImageByMagicBytes(
  buffer: Buffer,
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; extension: 'jpg' | 'png' | 'webp' } | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

/**
 * Validates uploaded KYC image strictly by byte length and magic bytes.
 * Never trusts client-supplied filenames or Content-Type headers.
 */
export function validateKycImageFile(params: {
  buffer?: Buffer;
  maxFileSizeBytes: number;
  declaredFilename?: string;
  declaredMimeType?: string;
}): ValidatedKycImage {
  const { buffer, maxFileSizeBytes, declaredFilename, declaredMimeType } = params;

  if (!buffer || buffer.length === 0) {
    throw new AppError(
      'Uploaded KYC document file cannot be empty.',
      400,
      'EMPTY_FILE',
    );
  }

  if (buffer.length > maxFileSizeBytes) {
    throw new AppError(
      `KYC document file exceeds the ${Math.round(maxFileSizeBytes / (1024 * 1024))} MB maximum size.`,
      413,
      'FILE_TOO_LARGE',
    );
  }

  if (declaredFilename) {
    const base = declaredFilename.replace(/\\/g, '/').split('/').pop() ?? '';
    const dotIndex = base.lastIndexOf('.');
    const ext = dotIndex > 0 ? base.slice(dotIndex + 1).toLowerCase().trim() : '';
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      throw new AppError(
        'Executable, script, SVG, and archive files are not permitted for KYC upload.',
        400,
        'UNSUPPORTED_FILE_TYPE',
      );
    }
    if (ext && !EXTENSION_TO_CANONICAL_MIME[ext]) {
      throw new AppError(
        'Unsupported KYC document extension. Allowed formats: JPG, PNG, WEBP.',
        400,
        'UNSUPPORTED_FILE_TYPE',
      );
    }
  }

  if (containsDangerousHeader(buffer)) {
    throw new AppError(
      'Malicious or executable file content is strictly rejected.',
      400,
      'UNSUPPORTED_FILE_TYPE',
    );
  }

  const detected = detectImageByMagicBytes(buffer);
  if (!detected) {
    throw new AppError(
      'Invalid image content. Only valid JPEG, PNG, or WEBP images are accepted.',
      400,
      'UNSUPPORTED_FILE_TYPE',
    );
  }

  if (declaredFilename) {
    const base = declaredFilename.replace(/\\/g, '/').split('/').pop() ?? '';
    const dotIndex = base.lastIndexOf('.');
    const ext = dotIndex > 0 ? base.slice(dotIndex + 1).toLowerCase().trim() : '';
    if (ext && EXTENSION_TO_CANONICAL_MIME[ext] !== detected.mimeType) {
      throw new AppError(
        'File content does not match the declared image extension.',
        400,
        'MIME_CONTENT_MISMATCH',
      );
    }
  }

  if (declaredMimeType) {
    const cleanMime = declaredMimeType.split(';')[0].trim().toLowerCase();
    if (
      cleanMime &&
      cleanMime !== 'application/octet-stream' &&
      cleanMime !== detected.mimeType
    ) {
      throw new AppError(
        'File binary content does not match the declared MIME type.',
        400,
        'MIME_CONTENT_MISMATCH',
      );
    }
  }

  const sha256Digest = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    mimeType: detected.mimeType,
    extension: detected.extension,
    sizeBytes: buffer.length,
    sha256Digest,
  };
}

export function buildPrivateKycStorageKey(params: {
  driverId: string;
  slot: string;
  extension: 'jpg' | 'png' | 'webp';
}): string {
  const safeDriverId = params.driverId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSlot = params.slot.replace(/[^a-zA-Z0-9_-]/g, '');
  return `kyc/${safeDriverId}/${safeSlot}/${crypto.randomUUID()}.${params.extension}`;
}

