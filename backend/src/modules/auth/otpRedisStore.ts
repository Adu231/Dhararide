import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type RedisCommandClient } from '../../redis/redisClient';
import { AppError } from '../../utils/appError';
import { type OtpPurpose, type OtpRecord } from './auth.types';
import { sha256Hex } from './cryptoService';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

export interface CooldownLockResult {
  acquired: boolean;
  lockToken?: string;
  retryAfterSeconds: number;
}

export interface OtpStore {
  consumeRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult>;
  refundRateLimitSlot?(scope: string, identifier: string): Promise<void>;
  acquireOtpCooldownLock?(
    purpose: OtpPurpose,
    subjectKey: string,
    cooldownSeconds: number,
  ): Promise<CooldownLockResult>;
  releaseOtpCooldownLock?(
    purpose: OtpPurpose,
    subjectKey: string,
    lockToken: string,
  ): Promise<void>;
  getOtpRecord(purpose: OtpPurpose, subjectKey: string): Promise<OtpRecord | null>;
  saveOtpRecord(record: OtpRecord, ttlSeconds: number): Promise<void>;
  updateOtpRecord(record: OtpRecord): Promise<void>;
  deleteOtpRecord(purpose: OtpPurpose, subjectKey: string): Promise<void>;
}

const RELEASE_COOLDOWN_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

const SAFE_REFUND_RATE_LIMIT_LUA = `
local current = tonumber(redis.call("GET", KEYS[1]))
if current == nil or current <= 0 then
  return 0
end
if current == 1 then
  redis.call("DEL", KEYS[1])
  return 0
end
return tonumber(redis.call("DECR", KEYS[1]))
`;

export class RedisOtpStore implements OtpStore {
  private readonly getRedisClient: () => RedisCommandClient | null;
  private readonly logger: Logger;

  constructor(options: {
    getRedisClient: () => RedisCommandClient | null;
    logger: Logger;
  }) {
    this.getRedisClient = options.getRedisClient;
    this.logger = options.logger;
  }

  private requireClient(): RedisCommandClient {
    const client = this.getRedisClient();
    if (!client) {
      throw new AppError(
        'OTP verification store is unavailable. Please try again later.',
        503,
        'REDIS_UNAVAILABLE',
      );
    }
    return client;
  }

  private buildOtpKey(purpose: OtpPurpose, subjectKey: string): string {
    return `auth:otp:${purpose}:${sha256Hex(subjectKey)}`;
  }

  private buildRateKey(scope: string, identifier: string): string {
    return `auth:rl:${scope}:${sha256Hex(identifier)}`;
  }

  private buildCooldownKey(purpose: OtpPurpose, subjectKey: string): string {
    return `auth:otp:cooldown:${purpose}:${sha256Hex(subjectKey)}`;
  }

  private handleRedisError(operation: string, error: unknown): never {
    if (error instanceof AppError) {
      throw error;
    }
    const reason =
      error instanceof Error ? sanitizeLogString(error.message) : 'Redis operation failed';
    this.logger.error('Redis OTP store failure', { operation, reason });
    throw new AppError(
      'Authentication store is temporarily unavailable. Please try again later.',
      503,
      'REDIS_UNAVAILABLE',
    );
  }

  public async consumeRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const client = this.requireClient();
    const key = this.buildRateKey(scope, identifier);

    try {
      const count = await client.incr(key);
      let ttl = await client.ttl(key);
      if (count === 1 || ttl < 0) {
        await client.expire(key, windowSeconds);
        ttl = windowSeconds;
      }
      return {
        allowed: count <= limit,
        count,
        retryAfterSeconds: Math.max(ttl, 1),
      };
    } catch (error) {
      this.handleRedisError('consumeRateLimit', error);
    }
  }

  public async refundRateLimitSlot(scope: string, identifier: string): Promise<void> {
    const client = this.requireClient();
    const key = this.buildRateKey(scope, identifier);

    try {
      if (typeof client.eval === 'function') {
        await client.eval(SAFE_REFUND_RATE_LIMIT_LUA, [key], []);
      } else {
        const raw = await client.get<string | number>(key);
        const current = typeof raw === 'number' ? raw : Number(raw);
        if (Number.isFinite(current) && current <= 1) {
          await client.del(key);
        }
      }
    } catch (error) {
      this.handleRedisError('refundRateLimitSlot', error);
    }
  }

  public async acquireOtpCooldownLock(
    purpose: OtpPurpose,
    subjectKey: string,
    cooldownSeconds: number,
  ): Promise<CooldownLockResult> {
    const client = this.requireClient();
    const key = this.buildCooldownKey(purpose, subjectKey);
    const lockToken = crypto.randomUUID();
    const ttlSeconds = Math.max(1, Math.ceil(cooldownSeconds));

    try {
      const result = await client.set(key, lockToken, {
        ex: ttlSeconds,
        nx: true,
      });
      if (result === 'OK') {
        return {
          acquired: true,
          lockToken,
          retryAfterSeconds: ttlSeconds,
        };
      }

      const remainingTtl = await client.ttl(key);
      return {
        acquired: false,
        retryAfterSeconds: remainingTtl > 0 ? remainingTtl : ttlSeconds,
      };
    } catch (error) {
      this.handleRedisError('acquireOtpCooldownLock', error);
    }
  }

  public async releaseOtpCooldownLock(
    purpose: OtpPurpose,
    subjectKey: string,
    lockToken: string,
  ): Promise<void> {
    if (!lockToken) return;
    const client = this.requireClient();
    const key = this.buildCooldownKey(purpose, subjectKey);

    try {
      if (typeof client.eval === 'function') {
        await client.eval(RELEASE_COOLDOWN_LOCK_LUA, [key], [lockToken]);
      } else {
        const current = await client.get<string>(key);
        if (current === lockToken) {
          await client.del(key);
        }
      }
    } catch (error) {
      this.handleRedisError('releaseOtpCooldownLock', error);
    }
  }

  public async getOtpRecord(
    purpose: OtpPurpose,
    subjectKey: string,
  ): Promise<OtpRecord | null> {
    const client = this.requireClient();
    const key = this.buildOtpKey(purpose, subjectKey);

    try {
      const raw = await client.get<string | OtpRecord>(key);
      if (raw === null || raw === undefined) {
        return null;
      }
      if (typeof raw === 'string') {
        return JSON.parse(raw) as OtpRecord;
      }
      return raw;
    } catch (error) {
      this.handleRedisError('getOtpRecord', error);
    }
  }

  public async saveOtpRecord(record: OtpRecord, ttlSeconds: number): Promise<void> {
    const client = this.requireClient();
    const key = this.buildOtpKey(record.purpose, record.subjectKey);

    try {
      await client.set(key, JSON.stringify(record), {
        ex: Math.max(1, Math.ceil(ttlSeconds)),
      });
    } catch (error) {
      this.handleRedisError('saveOtpRecord', error);
    }
  }

  public async updateOtpRecord(record: OtpRecord): Promise<void> {
    const remainingSeconds = Math.ceil((record.expiresAtMs - Date.now()) / 1000);
    if (remainingSeconds <= 0) {
      await this.deleteOtpRecord(record.purpose, record.subjectKey);
      return;
    }
    await this.saveOtpRecord(record, remainingSeconds);
  }

  public async deleteOtpRecord(
    purpose: OtpPurpose,
    subjectKey: string,
  ): Promise<void> {
    const client = this.requireClient();
    const key = this.buildOtpKey(purpose, subjectKey);
    try {
      await client.del(key);
    } catch (error) {
      this.handleRedisError('deleteOtpRecord', error);
    }
  }
}

