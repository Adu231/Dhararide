import mongoose, { type Connection } from 'mongoose';
import { type Logger, sanitizeLogString } from '../logs/logger';
import {
  type DependencyHealthSnapshot,
  type DependencyStatusState,
} from '../types/common';

export interface DatabaseConnectionEntry {
  name: 'profileDb' | 'rideDb';
  label: string;
  configured: boolean;
  status: DependencyStatusState;
  lastCheckedAt: string;
  message?: string;
  connection: Connection | null;
}

export interface DatabaseManagerOptions {
  profileMongoUri?: string;
  rideMongoUri?: string;
  logger: Logger;
  connectTimeoutMs?: number;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;
const PING_TIMEOUT_MS = 3000;

export class DatabaseConnectionManager {
  private readonly logger: Logger;
  private readonly connectTimeoutMs: number;
  private readonly profileUri?: string;
  private readonly rideUri?: string;

  private readonly entries: Record<'profileDb' | 'rideDb', DatabaseConnectionEntry>;

  constructor(options: DatabaseManagerOptions) {
    this.logger = options.logger;
    this.connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.profileUri = options.profileMongoUri;
    this.rideUri = options.rideMongoUri;

    const now = new Date().toISOString();
    this.entries = {
      profileDb: {
        name: 'profileDb',
        label: 'Profile MongoDB',
        configured: Boolean(this.profileUri),
        status: this.profileUri ? 'disconnected' : 'unconfigured',
        lastCheckedAt: now,
        message: this.profileUri ? 'Initialized' : 'Connection URI not configured',
        connection: null,
      },
      rideDb: {
        name: 'rideDb',
        label: 'Ride MongoDB',
        configured: Boolean(this.rideUri),
        status: this.rideUri ? 'disconnected' : 'unconfigured',
        lastCheckedAt: now,
        message: this.rideUri ? 'Initialized' : 'Connection URI not configured',
        connection: null,
      },
    };
  }

  public getProfileConnection(): Connection | null {
    return this.entries.profileDb.connection;
  }

  public getRideConnection(): Connection | null {
    return this.entries.rideDb.connection;
  }

  public async connectAll(): Promise<void> {
    await Promise.allSettled([
      this.connectSingle('profileDb', this.profileUri),
      this.connectSingle('rideDb', this.rideUri),
    ]);
  }

  private async connectSingle(
    key: 'profileDb' | 'rideDb',
    uri?: string,
  ): Promise<void> {
    const entry = this.entries[key];
    if (!uri) {
      entry.configured = false;
      entry.status = 'unconfigured';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Connection URI not configured';
      this.logger.warn(`${entry.label} skipped because URI is not configured`, {
        database: key,
      });
      return;
    }

    entry.configured = true;
    entry.status = 'connecting';
    entry.lastCheckedAt = new Date().toISOString();
    entry.message = 'Connecting';

    const connection = mongoose.createConnection();
    this.attachListeners(key, connection);
    entry.connection = connection;

    try {
      await connection.openUri(uri, {
        serverSelectionTimeoutMS: this.connectTimeoutMs,
        connectTimeoutMS: this.connectTimeoutMs,
        maxPoolSize: 10,
      });

      entry.status = 'connected';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Connected';
      this.logger.info(`${entry.label} connected`, { database: key });
    } catch (error) {
      const safeMessage =
        error instanceof Error ? sanitizeLogString(error.message) : 'Connection failed';
      entry.status = 'error';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Unable to reach MongoDB cluster';
      this.logger.error(`${entry.label} connection failed`, {
        database: key,
        reason: safeMessage,
      });
    }
  }

  private attachListeners(
    key: 'profileDb' | 'rideDb',
    connection: Connection,
  ): void {
    const entry = this.entries[key];

    connection.on('connected', () => {
      entry.status = 'connected';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Connected';
    });

    connection.on('disconnected', () => {
      if (entry.status !== 'error') {
        entry.status = 'disconnected';
        entry.message = 'Disconnected';
      }
      entry.lastCheckedAt = new Date().toISOString();
      this.logger.warn(`${entry.label} disconnected`, { database: key });
    });

    connection.on('reconnected', () => {
      entry.status = 'connected';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Reconnected';
      this.logger.info(`${entry.label} reconnected`, { database: key });
    });

    connection.on('error', (error: unknown) => {
      const safeMessage =
        error instanceof Error ? sanitizeLogString(error.message) : 'Connection error';
      entry.status = 'error';
      entry.lastCheckedAt = new Date().toISOString();
      entry.message = 'Database connection error';
      this.logger.error(`${entry.label} runtime error`, {
        database: key,
        reason: safeMessage,
      });
    });
  }

  public async getHealthSnapshots(): Promise<DependencyHealthSnapshot[]> {
    const [profileSnapshot, rideSnapshot] = await Promise.all([
      this.checkEntryHealth('profileDb'),
      this.checkEntryHealth('rideDb'),
    ]);
    return [profileSnapshot, rideSnapshot];
  }

  private async checkEntryHealth(
    key: 'profileDb' | 'rideDb',
  ): Promise<DependencyHealthSnapshot> {
    const entry = this.entries[key];
    const now = new Date().toISOString();

    if (!entry.configured) {
      return {
        name: entry.name,
        label: entry.label,
        configured: false,
        status: 'unconfigured',
        lastCheckedAt: now,
        message: 'Connection URI not configured',
      };
    }

    const conn = entry.connection;
    if (!conn || conn.readyState !== 1 || !conn.db) {
      const status: DependencyStatusState =
        conn?.readyState === 2 ? 'connecting' : entry.status === 'error' ? 'error' : 'disconnected';
      return {
        name: entry.name,
        label: entry.label,
        configured: true,
        status,
        lastCheckedAt: now,
        message: entry.message ?? 'Database not connected',
      };
    }

    const startedAt = Date.now();
    try {
      await Promise.race([
        conn.db.admin().ping(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Database ping timeout')), PING_TIMEOUT_MS),
        ),
      ]);
      const latencyMs = Date.now() - startedAt;
      entry.status = 'connected';
      entry.lastCheckedAt = now;
      entry.message = 'Connected';
      return {
        name: entry.name,
        label: entry.label,
        configured: true,
        status: 'connected',
        latencyMs,
        lastCheckedAt: now,
      };
    } catch (error) {
      const safeMessage =
        error instanceof Error ? sanitizeLogString(error.message) : 'Ping failed';
      entry.status = 'error';
      entry.lastCheckedAt = now;
      entry.message = 'Database ping failed';
      this.logger.warn(`${entry.label} readiness check failed`, {
        database: key,
        reason: safeMessage,
      });
      return {
        name: entry.name,
        label: entry.label,
        configured: true,
        status: 'error',
        lastCheckedAt: now,
        message: 'Database ping failed',
      };
    }
  }

  public async closeAll(): Promise<void> {
    const closeOps = (['profileDb', 'rideDb'] as const).map(async (key) => {
      const entry = this.entries[key];
      const conn = entry.connection;
      if (!conn) {
        return;
      }
      try {
        await conn.close();
        entry.status = 'disconnected';
        entry.lastCheckedAt = new Date().toISOString();
        entry.message = 'Closed';
        this.logger.info(`${entry.label} connection closed`, { database: key });
      } catch (error) {
        const safeMessage =
          error instanceof Error ? sanitizeLogString(error.message) : 'Close failed';
        this.logger.error(`Error closing ${entry.label}`, {
          database: key,
          reason: safeMessage,
        });
      }
    });

    await Promise.allSettled(closeOps);
  }
}

