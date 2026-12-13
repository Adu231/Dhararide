export type DependencyStatusState =
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'unconfigured'
  | 'error';

export interface DependencyHealthSnapshot {
  name: 'profileDb' | 'rideDb' | 'redis';
  label: string;
  configured: boolean;
  status: DependencyStatusState;
  latencyMs?: number;
  lastCheckedAt: string;
  message?: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  requestId?: string;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code: string;
  requestId?: string;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

