// Secure API client for DharRide Admin Panel
// Never stores sensitive auth tokens in localStorage.
// Uses HTTP-only cookies (credentials: 'include') + optional in-memory CSRF/session token.

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';

export const isLiveBackendConfigured = (): boolean => API_BASE_URL.length > 0;

/**
 * True only in Vite development server (`vite dev`).
 * Replaced with `false` in production builds (`vite build`) so development
 * demo login helpers cannot bypass authentication in production.
 */
export const isDevelopmentMode = (): boolean => Boolean(import.meta.env?.DEV);

let inMemoryAuthToken: string | null = null;

export function setInMemoryToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (!isLiveBackendConfigured()) {
    throw new ApiError('No live backend configured (VITE_API_BASE_URL is empty)', 503);
  }

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: 'include', // Required for HTTP-only secure cookies
  });

  if (response.status === 401 || response.status === 403) {
    setInMemoryToken(null);
    throw new ApiError('Unauthorized or expired admin session', response.status);
  }

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.message) errorMessage = errBody.message;
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(errorMessage, response.status);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

