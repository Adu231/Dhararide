import crypto from 'node:crypto';
import { type Connection, Types } from 'mongoose';
import { type Logger } from '../../logs/logger';
import { type PrivateStorageProvider } from '../../storage/privateStorage';
import { AppError } from '../../utils/appError';
import { getProfileDriverModels } from '../drivers/driver.models';
import { ALL_KYC_SLOTS } from '../drivers/driver.types';
import {
  type BackupEnvironment,
  type BackupExportResult,
  type BackupSnapshotPayload,
  type BackupSource,
  type RestoreExecutionResult,
} from './backup.types';

const PROTECTED_METADATA_COLLECTIONS = new Set([
  'admin_backup_records',
  'admin_backup_audit_logs',
  'admin_restore_jobs',
]);

function encodeEjsonValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (value instanceof Types.ObjectId) {
    return { $oid: value.toHexString() };
  }
  if (value instanceof Date) {
    return { $date: value.toISOString() };
  }
  if (Buffer.isBuffer(value)) {
    return { $binary: value.toString('base64') };
  }
  if (Array.isArray(value)) {
    return value.map(encodeEjsonValue);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toHexString === 'function' && obj._bsontype === 'ObjectId') {
      return { $oid: (obj.toHexString as () => string)() };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = encodeEjsonValue(v);
    }
    return out;
  }
  return value;
}

function decodeEjsonValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(decodeEjsonValue);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1) {
      if (typeof obj.$oid === 'string' && Types.ObjectId.isValid(obj.$oid)) {
        return new Types.ObjectId(obj.$oid);
      }
      if (typeof obj.$date === 'string') {
        const d = new Date(obj.$date);
        if (!Number.isNaN(d.getTime())) return d;
      }
      if (typeof obj.$binary === 'string') {
        return Buffer.from(obj.$binary, 'base64');
      }
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = decodeEjsonValue(v);
    }
    return out;
  }
  return value;
}

export interface BackupDataSourceAdapter {
  exportSnapshot(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
  }): Promise<BackupExportResult>;
  restoreSnapshot(params: {
    snapshotBuffer: Buffer;
    expectedSource: BackupSource;
    expectedEnvironment: BackupEnvironment;
    dryRun: boolean;
  }): Promise<RestoreExecutionResult>;
}

export class MongooseAtlasBackupAdapter implements BackupDataSourceAdapter {
  private readonly getProfileConnection: () => Connection | null;
  private readonly getRideConnection: () => Connection | null;
  private readonly kycStorageProvider?: PrivateStorageProvider;
  private readonly logger: Logger;

  constructor(options: {
    getProfileConnection: () => Connection | null;
    getRideConnection: () => Connection | null;
    kycStorageProvider?: PrivateStorageProvider;
    logger: Logger;
  }) {
    this.getProfileConnection = options.getProfileConnection;
    this.getRideConnection = options.getRideConnection;
    this.kycStorageProvider = options.kycStorageProvider;
    this.logger = options.logger;
  }

  private requireDb(conn: Connection | null, label: string): NonNullable<Connection['db']> {
    if (!conn || conn.readyState !== 1 || !conn.db) {
      throw new AppError(
        `${label} is unavailable for backup/restore operation.`,
        503,
        'DATABASE_UNAVAILABLE',
      );
    }
    return conn.db;
  }

  public async exportSnapshot(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
  }): Promise<BackupExportResult> {
    if (params.source === 'kyc_documents') {
      return this.exportKycArchive(params);
    }

    const conn =
      params.source === 'profile_db'
        ? this.getProfileConnection()
        : this.getRideConnection();
    const db = this.requireDb(
      conn,
      params.source === 'profile_db' ? 'Profile DB' : 'Ride DB',
    );

    const collectionInfos = await db.listCollections().toArray();
    const collections: Record<string, unknown[]> = {};
    let collectionsCount = 0;

    for (const info of collectionInfos) {
      const name = info.name;
      if (!name || name.startsWith('system.') || PROTECTED_METADATA_COLLECTIONS.has(name)) {
        continue;
      }
      const docs = await db.collection(name).find({}).toArray();
      collections[name] = docs.map((d) => encodeEjsonValue(d));
      collectionsCount += 1;
    }

    const payload: BackupSnapshotPayload = {
      formatVersion: 1,
      backupId: params.backupId,
      source: params.source,
      environment: params.environment,
      exportedAt: new Date().toISOString(),
      collections,
    };

    return {
      buffer: Buffer.from(JSON.stringify(payload), 'utf8'),
      collectionsCount,
    };
  }

  private async exportKycArchive(params: {
    backupId: string;
    source: BackupSource;
    environment: BackupEnvironment;
  }): Promise<BackupExportResult> {
    const conn = this.getProfileConnection();
    this.requireDb(conn, 'Profile DB');
    if (!this.kycStorageProvider?.isConfigured || !this.kycStorageProvider.getObject) {
      throw new AppError(
        'KYC private storage provider is not configured for KYC document backup.',
        503,
        'STORAGE_UNCONFIGURED',
      );
    }

    const { DriverKycDocument } = getProfileDriverModels(conn!);
    const docs = await DriverKycDocument.find({}).lean().exec();
    const kycObjects: NonNullable<BackupSnapshotPayload['kycObjects']> = [];

    for (const doc of docs) {
      for (const slot of ALL_KYC_SLOTS) {
        const meta = doc[slot];
        if (!meta?.storageKey) continue;
        const buf = await this.kycStorageProvider.getObject(meta.storageKey);
        const digest = crypto.createHash('sha256').update(buf).digest('hex');
        if (meta.sha256Digest && digest !== meta.sha256Digest) {
          throw new AppError(
            'KYC object checksum mismatch detected during backup export.',
            422,
            'KYC_OBJECT_CORRUPTED',
          );
        }
        kycObjects.push({
          driverId: doc.driverId.toString(),
          slot,
          storageKey: meta.storageKey,
          sha256Digest: digest,
          mimeType: meta.mimeType,
          contentBase64: buf.toString('base64'),
        });
      }
    }

    const payload: BackupSnapshotPayload = {
      formatVersion: 1,
      backupId: params.backupId,
      source: 'kyc_documents',
      environment: params.environment,
      exportedAt: new Date().toISOString(),
      collections: {
        driver_kyc_documents: docs.map((d) => encodeEjsonValue(d)),
      },
      kycObjects,
    };

    return {
      buffer: Buffer.from(JSON.stringify(payload), 'utf8'),
      collectionsCount: kycObjects.length,
    };
  }

  public async restoreSnapshot(params: {
    snapshotBuffer: Buffer;
    expectedSource: BackupSource;
    expectedEnvironment: BackupEnvironment;
    dryRun: boolean;
  }): Promise<RestoreExecutionResult> {
    let parsed: BackupSnapshotPayload;
    try {
      parsed = JSON.parse(
        params.snapshotBuffer.toString('utf8'),
      ) as BackupSnapshotPayload;
    } catch {
      throw new AppError(
        'Decrypted backup payload is not valid JSON.',
        422,
        'BACKUP_CORRUPTED',
      );
    }

    if (
      parsed.formatVersion !== 1 ||
      parsed.source !== params.expectedSource ||
      !parsed.collections ||
      typeof parsed.collections !== 'object'
    ) {
      throw new AppError(
        'Backup snapshot metadata does not match expected source or format.',
        422,
        'BACKUP_CORRUPTED',
      );
    }

    if (parsed.environment !== params.expectedEnvironment) {
      throw new AppError(
        `Cross-environment restore blocked: backup environment '${parsed.environment}' does not match '${params.expectedEnvironment}'.`,
        403,
        'CROSS_ENVIRONMENT_RESTORE_FORBIDDEN',
      );
    }

    if (params.expectedSource === 'kyc_documents') {
      const kycCount = parsed.kycObjects?.length ?? 0;
      if (params.dryRun) {
        return {
          dryRun: true,
          status: 'completed',
          collectionsCount: kycCount,
          restoredCollections: ['driver_kyc_documents'],
          failedCollections: [],
        };
      }
      if (!this.kycStorageProvider?.isConfigured) {
        throw new AppError(
          'KYC private storage provider is not configured for restore.',
          503,
          'STORAGE_UNCONFIGURED',
        );
      }
      let restoredCount = 0;
      const failed: Array<{ name: string; error: string }> = [];
      for (const obj of parsed.kycObjects ?? []) {
        try {
          const buf = Buffer.from(obj.contentBase64, 'base64');
          const digest = crypto.createHash('sha256').update(buf).digest('hex');
          if (digest !== obj.sha256Digest) {
            throw new Error('KYC object SHA-256 verification failed');
          }
          await this.kycStorageProvider.putPrivateObject({
            key: obj.storageKey,
            body: buf,
            contentType: obj.mimeType,
          });
          restoredCount += 1;
        } catch (err) {
          failed.push({
            name: `${obj.driverId}:${obj.slot}`,
            error: err instanceof Error ? err.message : 'KYC restore error',
          });
        }
      }
      const status =
        failed.length === 0
          ? 'completed'
          : restoredCount > 0
            ? 'partially_failed'
            : 'failed';
      return {
        dryRun: false,
        status,
        collectionsCount: kycCount,
        restoredCollections: restoredCount > 0 ? ['kyc_objects'] : [],
        failedCollections: failed,
      };
    }

    const conn =
      params.expectedSource === 'profile_db'
        ? this.getProfileConnection()
        : this.getRideConnection();
    const db = this.requireDb(
      conn,
      params.expectedSource === 'profile_db' ? 'Profile DB' : 'Ride DB',
    );

    const collectionNames = Object.keys(parsed.collections).filter(
      (name) => !PROTECTED_METADATA_COLLECTIONS.has(name),
    );

    if (params.dryRun) {
      return {
        dryRun: true,
        status: 'completed',
        collectionsCount: collectionNames.length,
        restoredCollections: collectionNames,
        failedCollections: [],
      };
    }

    const restoredCollections: string[] = [];
    const failedCollections: Array<{ name: string; error: string }> = [];

    for (const name of collectionNames) {
      try {
        const rawDocs = parsed.collections[name] ?? [];
        const decodedDocs = rawDocs.map(
          (doc) => decodeEjsonValue(doc) as Record<string, unknown>,
        );
        const col = db.collection(name);
        await col.deleteMany({});
        if (decodedDocs.length > 0) {
          await col.insertMany(decodedDocs, { ordered: true });
        }
        restoredCollections.push(name);
      } catch (err) {
        this.logger.error('Collection restore failed', {
          collection: name,
          reason: err instanceof Error ? err.message : 'Restore error',
        });
        failedCollections.push({
          name,
          error: err instanceof Error ? err.message : 'Collection restore failed',
        });
      }
    }

    const status =
      failedCollections.length === 0
        ? 'completed'
        : restoredCollections.length > 0
          ? 'partially_failed'
          : 'failed';

    return {
      dryRun: false,
      status,
      collectionsCount: collectionNames.length,
      restoredCollections,
      failedCollections,
    };
  }
}

