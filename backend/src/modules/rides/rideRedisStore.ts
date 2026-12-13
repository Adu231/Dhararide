import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../../logs/logger';
import { type RedisDispatchCommandClient } from '../../redis/redisClient';
import { AppError } from '../../utils/appError';
import { sha256Hex } from '../auth/cryptoService';
import {
  DEFAULT_H3_RESOLUTION,
  DEFAULT_SEARCH_RING_SIZE,
  geoToCell,
  getGridDisk,
  haversineDistanceKm,
  isValidCoordinate,
} from './h3Spatial';

export const LOCATION_FRESH_MAX_AGE_MS = 30_000;
export const LOCATION_HARD_STALE_MAX_AGE_MS = 60_000;
const DRIVER_LOCATION_KEY_TTL_SECONDS = 90;

export interface LiveDriverLocationRecord {
  driverId: string;
  userId: string;
  latitude: number;
  longitude: number;
  h3Index: string;
  updatedAtMs: number;
}

export interface NearbyLocationCandidate {
  driverId: string;
  userId: string;
  latitude: number;
  longitude: number;
  h3Index: string;
  distanceKm: number;
  locationAgeMs: number;
  locationRefreshRecommended: boolean;
}

export interface ArrivalCodeRedisRecord {
  codeHash: string;
  encryptedCodeForCustomer: string;
  attempts: number;
  maxAttempts: number;
  driverId: string;
  driverUserId: string;
  expiresAtMs: number;
}

export interface IdempotencyRecord {
  payloadHash: string;
  statusCode: number;
  responseBody: unknown;
}

function parseJson<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    return JSON.parse(raw) as T;
  }
  return raw as T;
}

export class RideRedisStore {
  private readonly getRedisClient: () => RedisDispatchCommandClient | null;
  private readonly logger: Logger;
  private readonly nowProvider: () => number;

  constructor(options: {
    getRedisClient: () => RedisDispatchCommandClient | null;
    logger: Logger;
    nowProvider?: () => number;
  }) {
    this.getRedisClient = options.getRedisClient;
    this.logger = options.logger;
    this.nowProvider = options.nowProvider ?? (() => Date.now());
  }

  private requireClient(): RedisDispatchCommandClient {
    const client = this.getRedisClient();
    if (!client) {
      throw new AppError(
        'Live dispatch Redis store is unavailable. Please try again later.',
        503,
        'REDIS_UNAVAILABLE',
      );
    }
    return client;
  }

  private handleError(operation: string, error: unknown): never {
    if (error instanceof AppError) {
      throw error;
    }
    const reason =
      error instanceof Error ? sanitizeLogString(error.message) : 'Redis error';
    this.logger.error('Ride Redis store failure', { operation, reason });
    throw new AppError(
      'Live ride coordination store is unavailable. Please try again later.',
      503,
      'REDIS_UNAVAILABLE',
    );
  }

  public async consumeRateLimit(
    scope: string,
    identifier: string,
    limit: number,
    windowSeconds: number,
  ): Promise<{ allowed: boolean; count: number }> {
    const client = this.requireClient();
    const key = `ride:rl:${scope}:${sha256Hex(identifier)}`;
    try {
      const count = await client.incr(key);
      const ttl = await client.ttl(key);
      if (count === 1 || ttl < 0) {
        await client.expire(key, windowSeconds);
      }
      return { allowed: count <= limit, count };
    } catch (error) {
      this.handleError('consumeRateLimit', error);
    }
  }

  public async updateDriverLocation(params: {
    driverId: string;
    userId: string;
    latitude: number;
    longitude: number;
  }): Promise<LiveDriverLocationRecord> {
    if (!isValidCoordinate(params.latitude, params.longitude)) {
      throw new AppError(
        'Invalid GPS coordinates provided.',
        400,
        'INVALID_COORDINATES',
      );
    }
    const client = this.requireClient();
    const h3Index = geoToCell(
      params.latitude,
      params.longitude,
      DEFAULT_H3_RESOLUTION,
    );
    if (!h3Index) {
      throw new AppError(
        'Unable to index GPS coordinate into H3 cell.',
        400,
        'INVALID_COORDINATES',
      );
    }

    const locKey = `driver:loc:${params.driverId}`;
    const updatedAtMs = this.nowProvider();
    const payload: LiveDriverLocationRecord = {
      driverId: params.driverId,
      userId: params.userId,
      latitude: params.latitude,
      longitude: params.longitude,
      h3Index,
      updatedAtMs,
    };

    try {
      const existingRaw = await client.get<string | LiveDriverLocationRecord>(locKey);
      const existing = parseJson<LiveDriverLocationRecord>(existingRaw);
      if (existing && existing.h3Index !== h3Index) {
        await client.srem(`h3:drivers:${existing.h3Index}`, params.driverId);
      }

      await client.set(locKey, JSON.stringify(payload), {
        ex: DRIVER_LOCATION_KEY_TTL_SECONDS,
      });
      await client.sadd(`h3:drivers:${h3Index}`, params.driverId);
      await client.sadd('drivers:online', params.driverId);
      return payload;
    } catch (error) {
      this.handleError('updateDriverLocation', error);
    }
  }

  public async setDriverOffline(driverId: string): Promise<void> {
    const client = this.requireClient();
    const locKey = `driver:loc:${driverId}`;
    try {
      const existingRaw = await client.get<string | LiveDriverLocationRecord>(locKey);
      const existing = parseJson<LiveDriverLocationRecord>(existingRaw);
      if (existing) {
        await client.srem(`h3:drivers:${existing.h3Index}`, driverId);
      }
      await client.srem('drivers:online', driverId);
      await client.del(locKey);
    } catch (error) {
      this.handleError('setDriverOffline', error);
    }
  }

  public async getDriverLocation(
    driverId: string,
  ): Promise<LiveDriverLocationRecord | null> {
    const client = this.requireClient();
    try {
      const raw = await client.get<string | LiveDriverLocationRecord>(
        `driver:loc:${driverId}`,
      );
      const record = parseJson<LiveDriverLocationRecord>(raw);
      if (!record) {
        return null;
      }
      const ageMs = Math.max(0, this.nowProvider() - record.updatedAtMs);
      if (ageMs > LOCATION_HARD_STALE_MAX_AGE_MS) {
        return null;
      }
      return record;
    } catch (error) {
      this.handleError('getDriverLocation', error);
    }
  }

  public async getDriverLocationFreshness(driverId: string): Promise<{
    hasLocation: boolean;
    ageMs?: number;
    locationRefreshRecommended: boolean;
    isStale: boolean;
  }> {
    const client = this.requireClient();
    try {
      const raw = await client.get<string | LiveDriverLocationRecord>(
        `driver:loc:${driverId}`,
      );
      const record = parseJson<LiveDriverLocationRecord>(raw);
      if (!record) {
        return {
          hasLocation: false,
          locationRefreshRecommended: true,
          isStale: true,
        };
      }
      const ageMs = Math.max(0, this.nowProvider() - record.updatedAtMs);
      return {
        hasLocation: true,
        ageMs,
        locationRefreshRecommended: ageMs > LOCATION_FRESH_MAX_AGE_MS,
        isStale: ageMs > LOCATION_HARD_STALE_MAX_AGE_MS,
      };
    } catch (error) {
      this.handleError('getDriverLocationFreshness', error);
    }
  }

  public async findNearbyEligibleLocations(params: {
    pickupLatitude: number;
    pickupLongitude: number;
    maxDistanceKm?: number;
    ringSize?: number;
  }): Promise<NearbyLocationCandidate[]> {
    const client = this.requireClient();
    const originCell = geoToCell(
      params.pickupLatitude,
      params.pickupLongitude,
      DEFAULT_H3_RESOLUTION,
    );
    if (!originCell) {
      return [];
    }

    const maxDistanceKm = params.maxDistanceKm ?? 5.0;
    const cells = getGridDisk(
      originCell,
      params.ringSize ?? DEFAULT_SEARCH_RING_SIZE,
    );

    try {
      const cellMembers = await Promise.all(
        cells.map((cell) => client.smembers(`h3:drivers:${cell}`)),
      );
      const candidateDriverIds = Array.from(new Set(cellMembers.flat()));
      if (candidateDriverIds.length === 0) {
        return [];
      }

      const [onlineMembers, rawLocations] = await Promise.all([
        client.smembers('drivers:online'),
        client.mget<string | LiveDriverLocationRecord>(
          ...candidateDriverIds.map((id) => `driver:loc:${id}`),
        ),
      ]);

      const onlineSet = new Set(onlineMembers);
      const nowMs = this.nowProvider();
      const candidates: NearbyLocationCandidate[] = [];

      for (let i = 0; i < candidateDriverIds.length; i++) {
        const driverId = candidateDriverIds[i];
        if (!onlineSet.has(driverId)) {
          continue;
        }
        const record = parseJson<LiveDriverLocationRecord>(rawLocations[i]);
        if (!record) {
          continue;
        }

        const ageMs = Math.max(0, nowMs - record.updatedAtMs);
        // Strictly exclude drivers whose last GPS update is older than 60 seconds.
        if (ageMs > LOCATION_HARD_STALE_MAX_AGE_MS) {
          await client.srem(`h3:drivers:${record.h3Index}`, driverId);
          continue;
        }

        const distanceKm = haversineDistanceKm(
          params.pickupLatitude,
          params.pickupLongitude,
          record.latitude,
          record.longitude,
        );
        if (distanceKm > maxDistanceKm) {
          continue;
        }

        candidates.push({
          driverId: record.driverId,
          userId: record.userId,
          latitude: record.latitude,
          longitude: record.longitude,
          h3Index: record.h3Index,
          distanceKm: Number(distanceKm.toFixed(3)),
          locationAgeMs: ageMs,
          locationRefreshRecommended: ageMs > LOCATION_FRESH_MAX_AGE_MS,
        });
      }

      candidates.sort((a, b) => a.distanceKm - b.distanceKm);
      return candidates;
    } catch (error) {
      this.handleError('findNearbyEligibleLocations', error);
    }
  }

  public async addRideOfferToDrivers(
    rideId: string,
    driverIds: string[],
  ): Promise<void> {
    if (driverIds.length === 0) return;
    const client = this.requireClient();
    try {
      await Promise.all(
        driverIds.map(async (driverId) => {
          const key = `dispatch:driver:${driverId}`;
          await client.sadd(key, rideId);
          await client.expire(key, 300);
        }),
      );
    } catch (error) {
      this.handleError('addRideOfferToDrivers', error);
    }
  }

  public async removeRideOfferFromDrivers(
    rideId: string,
    driverIds: string[],
  ): Promise<void> {
    if (driverIds.length === 0) return;
    const client = this.requireClient();
    try {
      await Promise.all(
        driverIds.map((driverId) =>
          client.srem(`dispatch:driver:${driverId}`, rideId),
        ),
      );
    } catch (error) {
      this.handleError('removeRideOfferFromDrivers', error);
    }
  }

  public async getActiveOfferRideIds(driverId: string): Promise<string[]> {
    const client = this.requireClient();
    try {
      return await client.smembers(`dispatch:driver:${driverId}`);
    } catch (error) {
      this.handleError('getActiveOfferRideIds', error);
    }
  }

  private deriveArrivalAesKey(otpHashSecret: string): Buffer {
    return crypto
      .createHash('sha256')
      .update(`dharride:arrival:${otpHashSecret}`, 'utf8')
      .digest();
  }

  public encryptArrivalCodeForCustomer(
    code: string,
    otpHashSecret: string,
  ): string {
    const key = this.deriveArrivalAesKey(otpHashSecret);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(code, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  }

  public decryptArrivalCodeForCustomer(
    ciphertext: string,
    otpHashSecret: string,
  ): string | null {
    const parts = ciphertext.split('.');
    if (parts.length !== 3) return null;
    try {
      const [ivB64, tagB64, encB64] = parts;
      const key = this.deriveArrivalAesKey(otpHashSecret);
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(ivB64, 'base64url'),
      );
      decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(encB64, 'base64url')),
        decipher.final(),
      ]);
      return plain.toString('utf8');
    } catch {
      return null;
    }
  }

  public async saveArrivalCode(
    rideId: string,
    record: ArrivalCodeRedisRecord,
    ttlSeconds: number,
  ): Promise<void> {
    const client = this.requireClient();
    const boundedTtl = Math.max(1, Math.ceil(ttlSeconds));
    try {
      await client.set(`ride:arrival:${rideId}`, JSON.stringify(record), {
        ex: boundedTtl,
      });
      await client.del(`ride:arrival_attempts:${rideId}`);
    } catch (error) {
      this.handleError('saveArrivalCode', error);
    }
  }

  public async incrementArrivalAttempt(
    rideId: string,
    ttlSeconds: number,
  ): Promise<number> {
    const client = this.requireClient();
    const key = `ride:arrival_attempts:${rideId}`;
    try {
      const count = await client.incr(key);
      const ttl = await client.ttl(key);
      if (count === 1 || ttl < 0) {
        await client.expire(key, Math.max(1, Math.ceil(ttlSeconds)));
      }
      return count;
    } catch (error) {
      this.handleError('incrementArrivalAttempt', error);
    }
  }

  public async getArrivalCode(
    rideId: string,
  ): Promise<ArrivalCodeRedisRecord | null> {
    const client = this.requireClient();
    try {
      const raw = await client.get<string | ArrivalCodeRedisRecord>(
        `ride:arrival:${rideId}`,
      );
      return parseJson<ArrivalCodeRedisRecord>(raw);
    } catch (error) {
      this.handleError('getArrivalCode', error);
    }
  }

  public async deleteArrivalCode(rideId: string): Promise<void> {
    const client = this.requireClient();
    try {
      await client.del(
        `ride:arrival:${rideId}`,
        `ride:arrival_attempts:${rideId}`,
      );
    } catch (error) {
      this.handleError('deleteArrivalCode', error);
    }
  }

  public async getIdempotencyRecord(
    scope: string,
    userId: string,
    idempotencyKey: string,
  ): Promise<IdempotencyRecord | null> {
    const client = this.requireClient();
    const key = `ride:idem:${scope}:${userId}:${sha256Hex(idempotencyKey)}`;
    try {
      const raw = await client.get<string | IdempotencyRecord>(key);
      return parseJson<IdempotencyRecord>(raw);
    } catch (error) {
      this.handleError('getIdempotencyRecord', error);
    }
  }

  public async saveIdempotencyRecord(
    scope: string,
    userId: string,
    idempotencyKey: string,
    record: IdempotencyRecord,
    ttlSeconds = 86_400,
  ): Promise<void> {
    const client = this.requireClient();
    const key = `ride:idem:${scope}:${userId}:${sha256Hex(idempotencyKey)}`;
    try {
      await client.set(key, JSON.stringify(record), { ex: ttlSeconds });
    } catch (error) {
      this.handleError('saveIdempotencyRecord', error);
    }
  }
}

