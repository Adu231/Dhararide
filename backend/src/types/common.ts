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
  retryAfterSeconds?: number;
  requestId?: string;
}

export interface AuthenticatedRequestContext {
  userId: string;
  role: 'customer' | 'driver' | 'admin';
  sessionId: string;
  familyId: string;
  deviceHash?: string;
  amr: Array<'otp' | 'pwd'>;
  stepUpAt?: number;
  user: {
    id: string;
    name: string;
    phone: string;
    email?: string;
    role: 'customer' | 'driver' | 'admin';
    language: 'en' | 'mr';
    profileImage?: string;
    isSuspended: boolean;
    totalRides: number;
    createdAt: string;
  };
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthenticatedRequestContext;
    }
  }
}

