import { type Server as SocketIoServer } from 'socket.io';
import { type Logger } from '../logs/logger';
import { AppError } from '../utils/appError';

export type SocketAdapterMode = 'single-instance' | 'redis-pubsub';

export interface RealtimeAdapterCapabilityReport {
  mode: SocketAdapterMode;
  upstashRestConfigured: boolean;
  redisPubSubUrlConfigured: boolean;
  multiInstanceSupported: boolean;
  limitation: string;
  scalingStrategy: string;
}

export interface SocketIoAdapterBinding {
  close(): Promise<void>;
}

export interface RealtimeAdapterProvider {
  getCapabilityReport(): RealtimeAdapterCapabilityReport;
  attachToServer(io: SocketIoServer): Promise<void>;
  close(): Promise<void>;
}

export type RedisPubSubAdapterCreator = (
  io: SocketIoServer,
  redisPubSubUrl: string,
) => Promise<SocketIoAdapterBinding>;

export const UPSTASH_REST_PUBSUB_LIMITATION =
  'Configured @upstash/redis client uses stateless HTTPS REST requests and does not support persistent stateful TCP SUBSCRIBE/PSUBSCRIBE streams required by @socket.io/redis-adapter.';

export const REDIS_PUBSUB_SCALING_APPROACH =
  'Use single-instance Socket.IO default adapter with Upstash REST state storage, or provision a dedicated TLS TCP Redis endpoint (REDIS_PUBSUB_URL=rediss://...) paired with @socket.io/redis-adapter for multi-instance horizontal scaling.';

export function inspectRealtimeAdapterCapability(params: {
  mode: SocketAdapterMode;
  upstashRestUrl?: string;
  redisPubSubUrl?: string;
}): RealtimeAdapterCapabilityReport {
  const upstashRestConfigured = Boolean(params.upstashRestUrl?.trim());
  const redisPubSubUrlConfigured = Boolean(params.redisPubSubUrl?.trim());

  return {
    mode: params.mode,
    upstashRestConfigured,
    redisPubSubUrlConfigured,
    multiInstanceSupported:
      params.mode === 'redis-pubsub' && redisPubSubUrlConfigured,
    limitation: UPSTASH_REST_PUBSUB_LIMITATION,
    scalingStrategy: REDIS_PUBSUB_SCALING_APPROACH,
  };
}

export class SingleInstanceRealtimeAdapterProvider
  implements RealtimeAdapterProvider
{
  private readonly upstashRestUrl?: string;
  private readonly logger: Logger;

  constructor(options: { upstashRestUrl?: string; logger: Logger }) {
    this.upstashRestUrl = options.upstashRestUrl;
    this.logger = options.logger;
  }

  public getCapabilityReport(): RealtimeAdapterCapabilityReport {
    return inspectRealtimeAdapterCapability({
      mode: 'single-instance',
      upstashRestUrl: this.upstashRestUrl,
    });
  }

  public async attachToServer(_io: SocketIoServer): Promise<void> {
    const report = this.getCapabilityReport();
    this.logger.info('Socket.IO configured with single-instance in-memory adapter', {
      multiInstanceSupported: report.multiInstanceSupported,
      upstashRestConfigured: report.upstashRestConfigured,
      limitation: report.limitation,
    });
  }

  public async close(): Promise<void> {
    // Built-in Socket.IO in-memory adapter has no external connections to drain.
  }
}

export class MultiInstanceRedisAdapterProvider
  implements RealtimeAdapterProvider
{
  private readonly upstashRestUrl?: string;
  private readonly redisPubSubUrl?: string;
  private readonly creator?: RedisPubSubAdapterCreator;
  private readonly logger: Logger;
  private binding: SocketIoAdapterBinding | null = null;

  constructor(options: {
    upstashRestUrl?: string;
    redisPubSubUrl?: string;
    creator?: RedisPubSubAdapterCreator;
    logger: Logger;
  }) {
    this.upstashRestUrl = options.upstashRestUrl;
    this.redisPubSubUrl = options.redisPubSubUrl;
    this.creator = options.creator;
    this.logger = options.logger;
  }

  public getCapabilityReport(): RealtimeAdapterCapabilityReport {
    return inspectRealtimeAdapterCapability({
      mode: 'redis-pubsub',
      upstashRestUrl: this.upstashRestUrl,
      redisPubSubUrl: this.redisPubSubUrl,
    });
  }

  public async attachToServer(io: SocketIoServer): Promise<void> {
    if (!this.redisPubSubUrl) {
      throw new AppError(
        `Multi-instance Socket.IO adapter is not configured. ${UPSTASH_REST_PUBSUB_LIMITATION} Provide a TCP Redis URL via REDIS_PUBSUB_URL.`,
        503,
        'REALTIME_PUBSUB_NOT_CONFIGURED',
      );
    }

    if (
      this.redisPubSubUrl.startsWith('https://') ||
      this.redisPubSubUrl.startsWith('http://')
    ) {
      throw new AppError(
        `HTTP/HTTPS Upstash REST URLs cannot be used for Socket.IO Redis Pub/Sub. ${UPSTASH_REST_PUBSUB_LIMITATION}`,
        503,
        'REALTIME_PUBSUB_UNSUPPORTED_PROTOCOL',
      );
    }

    if (!this.creator) {
      throw new AppError(
        'Multi-instance Socket.IO Redis Pub/Sub adapter driver (@socket.io/redis-adapter) is not wired in this build. Use SOCKET_ADAPTER_MODE=single-instance or inject a Redis Pub/Sub adapter creator.',
        503,
        'REALTIME_PUBSUB_DRIVER_MISSING',
      );
    }

    this.binding = await this.creator(io, this.redisPubSubUrl);
    this.logger.info('Socket.IO attached to native Redis Pub/Sub adapter', {
      multiInstanceSupported: true,
    });
  }

  public async close(): Promise<void> {
    if (this.binding) {
      await this.binding.close();
      this.binding = null;
    }
  }
}

export function createRealtimeAdapterProvider(options: {
  mode: SocketAdapterMode;
  upstashRestUrl?: string;
  redisPubSubUrl?: string;
  redisAdapterCreator?: RedisPubSubAdapterCreator;
  logger: Logger;
}): RealtimeAdapterProvider {
  if (options.mode === 'redis-pubsub') {
    return new MultiInstanceRedisAdapterProvider({
      upstashRestUrl: options.upstashRestUrl,
      redisPubSubUrl: options.redisPubSubUrl,
      creator: options.redisAdapterCreator,
      logger: options.logger,
    });
  }

  return new SingleInstanceRealtimeAdapterProvider({
    upstashRestUrl: options.upstashRestUrl,
    logger: options.logger,
  });
}

