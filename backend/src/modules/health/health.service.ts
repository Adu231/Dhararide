import { type DependencyHealthSnapshot } from '../../types/common';
import {
  type HealthDependencyProvider,
  type LivenessPayload,
  type ReadinessPayload,
} from './health.types';

export interface HealthServiceOptions {
  environment: string;
  apiVersion: string;
  dependencyProvider: HealthDependencyProvider;
}

export class HealthService {
  private readonly environment: string;
  private readonly apiVersion: string;
  private readonly dependencyProvider: HealthDependencyProvider;

  constructor(options: HealthServiceOptions) {
    this.environment = options.environment;
    this.apiVersion = options.apiVersion;
    this.dependencyProvider = options.dependencyProvider;
  }

  public getLiveness(): LivenessPayload {
    return {
      status: 'ok',
      service: 'dharride-backend',
      environment: this.environment,
      version: this.apiVersion,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  public async getReadiness(): Promise<{
    httpStatus: 200 | 503;
    payload: ReadinessPayload;
  }> {
    const [dbSnapshots, redisSnapshot] = await Promise.all([
      this.dependencyProvider.getDatabaseHealthSnapshots(),
      this.dependencyProvider.verifyRedisConnection(),
    ]);

    const profileDb = this.findSnapshot(dbSnapshots, 'profileDb', 'Profile MongoDB');
    const rideDb = this.findSnapshot(dbSnapshots, 'rideDb', 'Ride MongoDB');

    const allHealthy =
      profileDb.status === 'connected' &&
      rideDb.status === 'connected' &&
      redisSnapshot.status === 'connected';

    return {
      httpStatus: allHealthy ? 200 : 503,
      payload: {
        status: allHealthy ? 'ready' : 'degraded',
        timestamp: new Date().toISOString(),
        dependencies: {
          profileDb,
          rideDb,
          redis: redisSnapshot,
        },
      },
    };
  }

  private findSnapshot(
    snapshots: DependencyHealthSnapshot[],
    name: DependencyHealthSnapshot['name'],
    label: string,
  ): DependencyHealthSnapshot {
    const match = snapshots.find((snapshot) => snapshot.name === name);
    if (match) {
      return match;
    }

    return {
      name,
      label,
      configured: false,
      status: 'error',
      lastCheckedAt: new Date().toISOString(),
      message: 'Health snapshot unavailable',
    };
  }
}

