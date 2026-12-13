import { type DependencyHealthSnapshot } from '../../types/common';

export interface HealthDependencyProvider {
  getDatabaseHealthSnapshots(): Promise<DependencyHealthSnapshot[]>;
  verifyRedisConnection(): Promise<DependencyHealthSnapshot>;
}

export interface LivenessPayload {
  status: 'ok';
  service: string;
  environment: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ReadinessPayload {
  status: 'ready' | 'degraded';
  timestamp: string;
  dependencies: {
    profileDb: DependencyHealthSnapshot;
    rideDb: DependencyHealthSnapshot;
    redis: DependencyHealthSnapshot;
  };
}

