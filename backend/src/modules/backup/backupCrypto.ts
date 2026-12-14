import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { AppError } from '../../utils/appError';

const ENVELOPE_MAGIC = Buffer.from('DRB1', 'ascii');
const ENVELOPE_VERSION = 1;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const HEADER_LENGTH = ENVELOPE_MAGIC.length + 1 + IV_LENGTH + AUTH_TAG_LENGTH;

export function parseBackupEncryptionKey(rawKey?: string): Buffer | null {
  if (!rawKey || !rawKey.trim()) {
    return null;
  }
  const clean = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(clean)) {
    return Buffer.from(clean, 'hex');
  }
  try {
    const buf = Buffer.from(clean, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

export function sha256HexBuffer(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export interface EncryptedBackupResult {
  encryptedBuffer: Buffer;
  plaintextSha256: string;
  ciphertextSha256: string;
  plaintextSizeBytes: number;
  encryptedSizeBytes: number;
}

/**
 * Compresses and authenticates-encrypts a backup payload using AES-256-GCM.
 * Format: [4B magic 'DRB1'][1B version][12B random IV][16B GCM authTag][ciphertext].
 * Encryption keys are never stored inside or alongside the backup artifact.
 */
export function encryptBackupArtifact(params: {
  plaintext: Buffer;
  key: Buffer;
  aad: string;
}): EncryptedBackupResult {
  if (params.key.length !== 32) {
    throw new AppError(
      'Backup encryption key must be exactly 32 bytes (AES-256).',
      500,
      'INVALID_BACKUP_KEY',
    );
  }

  const plaintextSha256 = sha256HexBuffer(params.plaintext);
  const compressed = zlib.gzipSync(params.plaintext);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv('aes-256-gcm', params.key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  cipher.setAAD(Buffer.from(params.aad, 'utf8'));

  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const encryptedBuffer = Buffer.concat([
    ENVELOPE_MAGIC,
    Buffer.from([ENVELOPE_VERSION]),
    iv,
    authTag,
    ciphertext,
  ]);

  return {
    encryptedBuffer,
    plaintextSha256,
    ciphertextSha256: sha256HexBuffer(encryptedBuffer),
    plaintextSizeBytes: params.plaintext.length,
    encryptedSizeBytes: encryptedBuffer.length,
  };
}

export function decryptBackupArtifact(params: {
  encryptedBuffer: Buffer;
  key: Buffer;
  aad: string;
  expectedCiphertextSha256?: string;
  expectedPlaintextSha256?: string;
}): Buffer {
  if (params.key.length !== 32) {
    throw new AppError(
      'Backup encryption key must be exactly 32 bytes (AES-256).',
      500,
      'INVALID_BACKUP_KEY',
    );
  }

  if (
    params.expectedCiphertextSha256 &&
    sha256HexBuffer(params.encryptedBuffer) !== params.expectedCiphertextSha256
  ) {
    throw new AppError(
      'Backup artifact ciphertext checksum verification failed.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  if (params.encryptedBuffer.length <= HEADER_LENGTH) {
    throw new AppError(
      'Backup artifact header is truncated or malformed.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  const magic = params.encryptedBuffer.subarray(0, 4);
  if (!magic.equals(ENVELOPE_MAGIC)) {
    throw new AppError(
      'Backup artifact has invalid envelope format.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  const version = params.encryptedBuffer[4];
  if (version !== ENVELOPE_VERSION) {
    throw new AppError(
      'Unsupported backup encryption envelope version.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  const iv = params.encryptedBuffer.subarray(5, 5 + IV_LENGTH);
  const authTag = params.encryptedBuffer.subarray(
    5 + IV_LENGTH,
    HEADER_LENGTH,
  );
  const ciphertext = params.encryptedBuffer.subarray(HEADER_LENGTH);

  let compressed: Buffer;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', params.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAAD(Buffer.from(params.aad, 'utf8'));
    decipher.setAuthTag(authTag);
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new AppError(
      'Backup artifact authentication or decryption failed.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  let plaintext: Buffer;
  try {
    plaintext = zlib.gunzipSync(compressed);
  } catch {
    throw new AppError(
      'Backup artifact decompression failed.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  if (
    params.expectedPlaintextSha256 &&
    sha256HexBuffer(plaintext) !== params.expectedPlaintextSha256
  ) {
    throw new AppError(
      'Backup artifact plaintext checksum mismatch.',
      422,
      'BACKUP_CORRUPTED',
    );
  }

  return plaintext;
}

