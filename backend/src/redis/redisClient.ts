import { Redis } from '@upstash/redis';
import { type Logger, sanitizeLogString } from '../logs/logger';
import {
  type DependencyHealthSnapshot,
  type DependencyStatusState,
} from '../types/common';

export interface RedisPingClient {
  ping(): Promise<string>;
}

export interface RedisCommandClient extends RedisPingClient {
  get<TData = string>(key: string): Promise<TData | null>;
  set(
    key: string,
    value: string,
    options?: { ex?: number; nx?: boolean },
  ): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  eval?<TResult = unknown>(
    script: string,
    keys: string[],
    args: Array<string | number>,
  ): Promise<TResult>;
}

export interface RedisDispatchCommandClient extends RedisCommandClient {
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  mget<TData = string>(...keys: string[]): Promise<Array<TData | null>>;
}

export interface RedisClientManagerOptions {
  restUrl?: string;
  restToken?: string;
  logger: Logger;
  pingTimeoutMs?: number;
  clientFactory?: (url: string, token: string) => RedisPingClient;
}

const DEFAULT_PING_TIMEOUT_MS = 3000;

export class RedisClientManager {
  private readonly logger: Logger;
  private readonly pingTimeoutMs: number;
  private readonly client: RedisPingClient | null;
  private readonly configured: boolean;
  private status: DependencyStatusState;
  private lastCheckedAt: string;
  private message?: string;

  constructor(options: RedisClientManagerOptions) {
    this.logger = options.logger;
    this.pingTimeoutMs = options.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS;
    this.lastCheckedAt = new Date().toISOString();

    if (options.restUrl && options.restToken) {
      this.configured = true;
      this.status = 'disconnected';
      this.message = 'Initialized';
      const factory =
        options.clientFactory ??
        ((url: string, token: string) => new Redis({ url, token }));
      this.client = factory(options.restUrl, options.restToken);
    } else {
      this.configured = false;
      this.status = 'unconfigured';
      this.message = 'Upstash Redis credentials not configured';
      this.client = null;
    }
  }

  public getClient(): RedisPingClient | null {
    return this.client;
  }

  public getCommandClient(): RedisCommandClient | null {
    if (!this.client) {
      return null;
    }
    const candidate = this.client as Partial<RedisCommandClient>;
    if (
      typeof candidate.get === 'function' &&
      typeof candidate.set === 'function' &&
      typeof candidate.del === 'function' &&
      typeof candidate.incr === 'function' &&
      typeof candidate.expire === 'function' &&
      typeof candidate.ttl === 'function'
    ) {
      return candidate as RedisCommandClient;
    }
    return null;
  }

  public getDispatchCommandClient(): RedisDispatchCommandClient | null {
    const base = this.getCommandClient();
    if (!base) {
      return null;
    }
    const candidate = base as Partial<RedisDispatchCommandClient>;
    if (
      typeof candidate.sadd === 'function' &&
      typeof candidate.srem === 'function' &&
      typeof candidate.smembers === 'function' &&
      typeof candidate.mget === 'function'
    ) {
      return candidate as RedisDispatchCommandClient;
    }
    return null;
  }

  public getStatus(): DependencyStatusState {
    return this.status;
  }

  public getCachedSnapshot(): DependencyHealthSnapshot {
    return {
      name: 'redis',
      label: 'Upstash Redis',
      configured: this.configured,
      status: this.status,
      lastCheckedAt: this.lastCheckedAt,
      ...(this.message ? { message: this.message } : {}),
    };
  }

  public async verifyConnection(): Promise<DependencyHealthSnapshot> {
    const now = new Date().toISOString();
    this.lastCheckedAt = now;

    if (!this.configured || !this.client) {
      this.status = 'unconfigured';
      this.message = 'Upstash Redis credentials not configured';
      return {
        name: 'redis',
        label: 'Upstash Redis',
        configured: false,
        status: 'unconfigured',
        lastCheckedAt: now,
        message: this.message,
      };
    }

    const startedAt = Date.now();
    try {
      const reply = await Promise.race([
        this.client.ping(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Redis ping timeout')), this.pingTimeoutMs),
        ),
      ]);

      const latencyMs = Date.now() - startedAt;
      if (String(reply).toUpperCase() !== 'PONG') {
        this.status = 'error';
        this.message = 'Unexpected Redis ping response';
        return {
          name: 'redis',
          label: 'Upstash Redis',
          configured: true,
          status: 'error',
          latencyMs,
          lastCheckedAt: now,
          message: this.message,
        };
      }

      this.status = 'connected';
      this.message = 'Connected';
      this.logger.info('Upstash Redis connected', { latencyMs });
      return {
        name: 'redis',
        label: 'Upstash Redis',
        configured: true,
        status: 'connected',
        latencyMs,
        lastCheckedAt: now,
      };
    } catch (error) {
      const safeReason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Redis ping failed';
      this.status = 'error';
      this.message = 'Unable to reach Upstash Redis';
      this.logger.error('Upstash Redis connection check failed', {
        reason: safeReason,
      });
      return {
        name: 'redis',
        label: 'Upstash Redis',
        configured: true,
        status: 'error',
        lastCheckedAt: now,
        message: this.message,
      };
    }
  }
}
