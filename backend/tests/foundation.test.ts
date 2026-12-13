import assert from 'node:assert/strict';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../src/app';
import { parseEnvConfig, type EnvConfig } from '../src/config/env';
import { DatabaseConnectionManager } from '../src/database/connectionManager';
import { createLogger, redactLogValue, sanitizeLogString } from '../src/logs/logger';
import { type HealthDependencyProvider } from '../src/modules/health/health.types';
import { RedisClientManager } from '../src/redis/redisClient';

function createTestEnv(overrides: Partial<EnvConfig> = {}): EnvConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    timezone: 'Asia/Kolkata',
    apiBasePath: '/api',
    apiVersion: 'v1',
    apiPrefix: '/api/v1',
    corsAllowedOrigins: ['https://admin.dharride.test'],
    logLevel: 'silent',
    requestLoggingEnabled: false,
    ...overrides,
  };
}

async function withServer(
  provider: HealthDependencyProvider,
  envOverrides: Partial<EnvConfig>,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const env = createTestEnv(envOverrides);
  const logger = createLogger('silent');
  const app = createApp({
    env,
    logger,
    healthDependencyProvider: provider,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('parseEnvConfig validates defaults, normalizes API prefix, and enforces production infra rules', () => {
  const devEnv = parseEnvConfig({
    NODE_ENV: 'development',
    PORT: '4000',
    API_BASE_PATH: '/api/',
    API_VERSION: 'v1',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173, http://localhost:4173',
  });

  assert.equal(devEnv.port, 4000);
  assert.equal(devEnv.apiPrefix, '/api/v1');
  assert.deepEqual(devEnv.corsAllowedOrigins, [
    'http://localhost:5173',
    'http://localhost:4173',
  ]);

  assert.throws(
    () =>
      parseEnvConfig({
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://admin.dharride.example',
      }),
    /Missing required infrastructure environment variables/,
  );

  assert.throws(
    () =>
      parseEnvConfig({
        CORS_ALLOWED_ORIGINS: '*',
      }),
    /wildcard/,
  );

  assert.throws(
    () =>
      parseEnvConfig({
        PROFILE_MONGODB_URI: 'https://not-mongo.example',
      }),
    /Invalid environment configuration/,
  );

  assert.throws(
    () =>
      parseEnvConfig({
        PROFILE_MONGODB_URI: 'mongodb+srv://<username>:<password>@cluster/db',
      }),
    /without placeholders/,
  );

  assert.throws(
    () =>
      parseEnvConfig({
        UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
      }),
    /must either both be provided or both omitted/,
  );
});

test('logger redaction strips tokens, OTPs, credentials, and DB URIs', () => {
  const sanitized = sanitizeLogString(
    'Failed connecting to mongodb+srv://admin:supersecret@cluster.mongodb.net/prod with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def',
  );
  assert.equal(sanitized.includes('supersecret'), false);
  assert.equal(sanitized.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.ok(sanitized.includes('[REDACTED_MONGODB_URI]'));
  assert.ok(sanitized.includes('Bearer [REDACTED]'));

  const redacted = redactLogValue({
    requestId: 'req-123',
    otp: '9876',
    password: 'Password!1',
    authorization: 'Bearer secret-jwt',
    nested: {
      mobile: '9822012345',
      safeFlag: true,
    },
  }) as Record<string, unknown>;

  assert.equal(redacted.requestId, 'req-123');
  assert.equal(redacted.otp, '[REDACTED]');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.authorization, '[REDACTED]');
  assert.deepEqual(redacted.nested, {
    mobile: '[REDACTED]',
    safeFlag: true,
  });
});

test('DatabaseConnectionManager handles unconfigured and failing connections gracefully without throwing', async () => {
  const logger = createLogger('silent');
  const unconfiguredManager = new DatabaseConnectionManager({ logger });
  await unconfiguredManager.connectAll();

  const snapshots = await unconfiguredManager.getHealthSnapshots();
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[0].name, 'profileDb');
  assert.equal(snapshots[0].status, 'unconfigured');
  assert.equal(snapshots[1].name, 'rideDb');
  assert.equal(snapshots[1].status, 'unconfigured');
  await unconfiguredManager.closeAll();

  const failingManager = new DatabaseConnectionManager({
    logger,
    profileMongoUri: 'mongodb://127.0.0.1:1/dharride_profile',
    rideMongoUri: 'mongodb://127.0.0.1:1/dharride_ride',
    connectTimeoutMs: 150,
  });

  await failingManager.connectAll();
  const failedSnapshots = await failingManager.getHealthSnapshots();
  assert.equal(failedSnapshots[0].status, 'error');
  assert.equal(failedSnapshots[1].status, 'error');
  assert.equal(failedSnapshots[0].message?.includes('mongodb://'), false);
  await failingManager.closeAll();
});

test('RedisClientManager handles unconfigured, failing, and healthy ping states cleanly', async () => {
  const logger = createLogger('silent');

  const unconfigured = new RedisClientManager({ logger });
  const unconfiguredSnap = await unconfigured.verifyConnection();
  assert.equal(unconfiguredSnap.status, 'unconfigured');

  const healthy = new RedisClientManager({
    logger,
    restUrl: 'https://test.upstash.io',
    restToken: 'secret-token',
    clientFactory: () => ({
      async ping() {
        return 'PONG';
      },
    }),
  });
  const healthySnap = await healthy.verifyConnection();
  assert.equal(healthySnap.status, 'connected');
  assert.equal(typeof healthySnap.latencyMs, 'number');

  const failing = new RedisClientManager({
    logger,
    restUrl: 'https://test.upstash.io',
    restToken: 'secret-token',
    clientFactory: () => ({
      async ping() {
        throw new Error('Auth failed for https://test.upstash.io Bearer secret-token');
      },
    }),
  });
  const failingSnap = await failing.verifyConnection();
  assert.equal(failingSnap.status, 'error');
  assert.equal(failingSnap.message?.includes('secret-token'), false);
});

test('health, readiness, CORS, requestId, 404, and malformed JSON endpoints behave correctly', async () => {
  const healthyProvider: HealthDependencyProvider = {
    async getDatabaseHealthSnapshots() {
      const now = new Date().toISOString();
      return [
        {
          name: 'profileDb',
          label: 'Profile MongoDB',
          configured: true,
          status: 'connected',
          latencyMs: 5,
          lastCheckedAt: now,
        },
        {
          name: 'rideDb',
          label: 'Ride MongoDB',
          configured: true,
          status: 'connected',
          latencyMs: 6,
          lastCheckedAt: now,
        },
      ];
    },
    async verifyRedisConnection() {
      return {
        name: 'redis',
        label: 'Upstash Redis',
        configured: true,
        status: 'connected',
        latencyMs: 4,
        lastCheckedAt: new Date().toISOString(),
      };
    },
  };

  await withServer(healthyProvider, {}, async (baseUrl) => {
    const livenessRes = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'X-Request-Id': 'client-req-42' },
    });
    assert.equal(livenessRes.status, 200);
    assert.equal(livenessRes.headers.get('x-request-id'), 'client-req-42');
    const livenessBody = (await livenessRes.json()) as {
      success: boolean;
      requestId: string;
      data: { status: string; version: string };
    };
    assert.equal(livenessBody.success, true);
    assert.equal(livenessBody.requestId, 'client-req-42');
    assert.equal(livenessBody.data.status, 'ok');
    assert.equal(livenessBody.data.version, 'v1');

    const readyRes = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = (await readyRes.json()) as {
      success: boolean;
      data: {
        status: string;
        dependencies: {
          profileDb: { status: string };
          rideDb: { status: string };
          redis: { status: string };
        };
      };
    };
    assert.equal(readyBody.success, true);
    assert.equal(readyBody.data.status, 'ready');
    assert.equal(readyBody.data.dependencies.profileDb.status, 'connected');
    assert.equal(readyBody.data.dependencies.rideDb.status, 'connected');
    assert.equal(readyBody.data.dependencies.redis.status, 'connected');

    const allowedCorsRes = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: 'https://admin.dharride.test' },
    });
    assert.equal(allowedCorsRes.status, 200);
    assert.equal(
      allowedCorsRes.headers.get('access-control-allow-origin'),
      'https://admin.dharride.test',
    );
    assert.equal(
      allowedCorsRes.headers.get('access-control-allow-credentials'),
      'true',
    );

    const blockedCorsRes = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(blockedCorsRes.status, 403);
    const blockedCorsBody = (await blockedCorsRes.json()) as {
      success: boolean;
      code: string;
      requestId?: string;
    };
    assert.equal(blockedCorsBody.success, false);
    assert.equal(blockedCorsBody.code, 'CORS_ORIGIN_NOT_ALLOWED');
    assert.ok(blockedCorsBody.requestId);

    const notFoundRes = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundBody = (await notFoundRes.json()) as {
      success: boolean;
      code: string;
      requestId?: string;
    };
    assert.equal(notFoundBody.success, false);
    assert.equal(notFoundBody.code, 'NOT_FOUND');
    assert.ok(notFoundBody.requestId);

    const badJsonRes = await fetch(`${baseUrl}/api/v1/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": ',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = (await badJsonRes.json()) as {
      success: boolean;
      code: string;
      message: string;
    };
    assert.equal(badJsonBody.success, false);
    assert.equal(badJsonBody.code, 'INVALID_JSON');
  });

  const degradedProvider: HealthDependencyProvider = {
    ...healthyProvider,
    async verifyRedisConnection() {
      return {
        name: 'redis',
        label: 'Upstash Redis',
        configured: true,
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        message: 'Unable to reach Upstash Redis',
      };
    },
  };

  await withServer(degradedProvider, {}, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(res.status, 503);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        status: string;
        dependencies: {
          redis: { status: string };
        };
      };
    };
    assert.equal(body.success, false);
    assert.equal(body.data.status, 'degraded');
    assert.equal(body.data.dependencies.redis.status, 'error');
  });
});

