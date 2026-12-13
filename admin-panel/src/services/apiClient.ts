// Secure API client for DharRide Admin Panel
// - Never stores sensitive auth tokens in localStorage or sessionStorage.
// - Sends optional in-memory Bearer token via Authorization header, and sets
//   credentials: 'include' for future HTTP-only cookie sessions.
// - CSRF Note: Because no backend CSRF cookie/token contract exists yet (and
//   Bearer header auth is not cookie-CSRF susceptible), no synthetic CSRF token
//   is generated or attached here. Cookie-based sessions on the backend MUST
//   enforce HttpOnly + Secure + SameSite cookies, server CSRF token validation,
//   and Origin/Referer checks on mutating endpoints.

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';

export const DEFAULT_API_TIMEOUT_MS = 15000;

export const isLiveBackendConfigured = (): boolean => API_BASE_URL.length > 0;

/**
 * True only in Vite development server (`vite dev`).
 * Replaced with `false` in production builds (`vite build`) so development
 * demo login helpers cannot bypass authentication in production.
 */
export const isDevelopmentMode = (): boolean => Boolean(import.meta.env?.DEV);

/**
 * True in Vite production builds (`vite build`), ensuring mock/local fallbacks
 * cannot execute silently if `VITE_API_BASE_URL` is omitted in production.
 */
export const isProductionBuild = (): boolean => Boolean(import.meta.env?.PROD);

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/api/admin/auth/login',
  '/api/admin/auth/login-step1',
  '/api/admin/auth/verify-otp',
  '/api/admin/auth/resend-otp',
  '/api/admin/auth/logout',
]);

export function normalizeEndpointPath(endpoint: string): string {
  const pathOnly = endpoint.split('?')[0].split('#')[0].trim();
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly;
}

export function isPublicAuthEndpoint(endpoint: string): boolean {
  return PUBLIC_AUTH_ENDPOINTS.has(normalizeEndpointPath(endpoint));
}

export type ApiErrorCode =
  | 'BACKEND_UNCONFIGURED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR'
  | 'HTTP_ERROR';

export interface ApiAuthEvent {
  endpoint: string;
  message: string;
  status: 401 | 403;
}

export interface ApiAuthHandlers {
  onUnauthorized?: (event: ApiAuthEvent) => void | Promise<void>;
  onForbidden?: (event: ApiAuthEvent) => void;
}

export interface ApiRequestOptions extends RequestInit {
  /**
   * Used only for silent startup session verification (`/api/admin/auth/me`)
   * so an unauthenticated initial page load redirects quietly without
   * triggering duplicate session-expired warnings.
   */
  skipUnauthorizedRedirect?: boolean;
  /**
   * Per-request timeout override in milliseconds (must be > 0).
   * Falls back to client default timeout (`DEFAULT_API_TIMEOUT_MS`).
   */
  timeoutMs?: number;
}

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;

  constructor(
    message: string,
    status = 500,
    code?: ApiErrorCode
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code =
      code ??
      (status === 401
        ? 'UNAUTHORIZED'
        : status === 403
          ? 'FORBIDDEN'
          : status === 408
            ? 'TIMEOUT'
            : status === 503
              ? 'BACKEND_UNCONFIGURED'
              : 'HTTP_ERROR');
  }

  get isUnauthorized(): boolean {
    return this.status === 401 || this.code === 'UNAUTHORIZED';
  }

  get isForbidden(): boolean {
    return this.status === 403 || this.code === 'FORBIDDEN';
  }

  get isTimeout(): boolean {
    return this.code === 'TIMEOUT' || this.status === 408;
  }

  get isAborted(): boolean {
    return this.code === 'ABORTED';
  }

  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

export interface ApiClientInstance {
  setInMemoryToken: (token: string | null) => void;
  getInMemoryToken: () => string | null;
  resetUnauthorizedGuard: () => void;
  registerAuthHandlers: (handlers: ApiAuthHandlers) => () => void;
  apiRequest: <T>(endpoint: string, options?: ApiRequestOptions) => Promise<T>;
}

export function createApiClient(config?: {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): ApiClientInstance {
  let inMemoryAuthToken: string | null = null;
  let authHandlers: ApiAuthHandlers = {};
  let unauthorizedHandled = false;
  let lastForbiddenMessage: string | null = null;
  let lastForbiddenTimestamp = 0;

  const clientDefaultTimeoutMs =
    typeof config?.timeoutMs === 'number' &&
    Number.isFinite(config.timeoutMs) &&
    config.timeoutMs > 0
      ? config.timeoutMs
      : DEFAULT_API_TIMEOUT_MS;

  const resolveBaseUrl = () =>
    (config?.baseUrl !== undefined ? config.baseUrl : API_BASE_URL).trim();

  const setToken = (token: string | null) => {
    const clean = token && token.trim().length > 0 ? token.trim() : null;
    inMemoryAuthToken = clean;
    if (clean !== null) {
      unauthorizedHandled = false;
    }
  };

  const getToken = () => inMemoryAuthToken;

  const resetUnauthorizedGuard = () => {
    unauthorizedHandled = false;
  };

  const registerAuthHandlers = (handlers: ApiAuthHandlers) => {
    authHandlers = handlers;
    return () => {
      if (authHandlers === handlers) {
        authHandlers = {};
      }
    };
  };

  const readErrorMessage = async (response: Response): Promise<string | null> => {
    try {
      const errBody = await response.json();
      if (typeof errBody?.message === 'string' && errBody.message.trim().length > 0) {
        return errBody.message.trim();
      }
    } catch {
      // ignore json parse failure
    }
    return null;
  };

  const request = async <T>(
    endpoint: string,
    options: ApiRequestOptions = {}
  ): Promise<T> => {
    const baseUrl = resolveBaseUrl();
    if (!baseUrl) {
      throw new ApiError(
        'No live backend configured (VITE_API_BASE_URL is empty)',
        503,
        'BACKEND_UNCONFIGURED'
      );
    }

    const {
      skipUnauthorizedRedirect,
      timeoutMs,
      signal: externalSignal,
      ...fetchOptions
    } = options;

    if (externalSignal?.aborted) {
      throw new ApiError('Request was cancelled.', 0, 'ABORTED');
    }

    const effectiveTimeoutMs =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : clientDefaultTimeoutMs;

    const headers = new Headers(fetchOptions.headers || {});
    if (!headers.has('Content-Type') && !(fetchOptions.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (inMemoryAuthToken) {
      headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
    }

    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      controller.abort();
    };
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timerId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

    const fetchImpl = config?.fetchFn ?? globalThis.fetch;

    try {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${endpoint}`, {
          ...fetchOptions,
          headers,
          credentials: 'include', // Required for future HTTP-only secure cookies
          signal: controller.signal,
        });
      } catch (err) {
        if (timedOut) {
          throw new ApiError(
            'Request timed out. The server took too long to respond—please try again.',
            408,
            'TIMEOUT'
          );
        }
        if (
          externalSignal?.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          throw new ApiError('Request was cancelled.', 0, 'ABORTED');
        }
        throw new ApiError(
          'Unable to reach the DharRide server. Please check your network connection and try again.',
          0,
          'NETWORK_ERROR'
        );
      }

      if (response.status === 401) {
        const serverMessage = await readErrorMessage(response);
        if (isPublicAuthEndpoint(endpoint)) {
          throw new ApiError(
            serverMessage || 'Authentication failed. Please check your credentials and OTP.',
            401,
            'UNAUTHORIZED'
          );
        }

        // Protected endpoint returned 401: clear stale credentials immediately.
        setToken(null);
        const message =
          serverMessage || 'Your admin session has expired. Please sign in again.';

        if (!skipUnauthorizedRedirect && !unauthorizedHandled) {
          unauthorizedHandled = true;
          try {
            await authHandlers.onUnauthorized?.({
              endpoint,
              message,
              status: 401,
            });
          } catch {
            // ensure ApiError still propagates even if handler throws
          }
        }

        throw new ApiError(message, 401, 'UNAUTHORIZED');
      }

      if (response.status === 403) {
        // 403 Forbidden: preserve valid session/token, deny action without logging out.
        const serverMessage = await readErrorMessage(response);
        const message =
          serverMessage ||
          'Access denied (403): You do not have permission to perform this action.';
        const now = Date.now();
        if (
          lastForbiddenMessage !== message ||
          now - lastForbiddenTimestamp > 1500
        ) {
          lastForbiddenMessage = message;
          lastForbiddenTimestamp = now;
          try {
            authHandlers.onForbidden?.({
              endpoint,
              message,
              status: 403,
            });
          } catch {
            // ignore handler errors
          }
        }

        throw new ApiError(message, 403, 'FORBIDDEN');
      }

      if (!response.ok) {
        const serverMessage = await readErrorMessage(response);
        throw new ApiError(
          serverMessage || `Request failed with status ${response.status}`,
          response.status,
          'HTTP_ERROR'
        );
      }

      if (response.status === 204) {
        return {} as T;
      }

      try {
        return (await response.json()) as T;
      } catch (err) {
        if (timedOut) {
          throw new ApiError(
            'Request timed out while reading the server response. Please try again.',
            408,
            'TIMEOUT'
          );
        }
        if (
          externalSignal?.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          throw new ApiError('Request was cancelled.', 0, 'ABORTED');
        }
        throw new ApiError(
          'Received an invalid response format from the server.',
          response.status,
          'HTTP_ERROR'
        );
      }
    } finally {
      globalThis.clearTimeout(timerId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  return {
    setInMemoryToken: setToken,
    getInMemoryToken: getToken,
    resetUnauthorizedGuard,
    registerAuthHandlers,
    apiRequest: request,
  };
}

const defaultApiClient = createApiClient();

export function setInMemoryToken(token: string | null) {
  defaultApiClient.setInMemoryToken(token);
}

export function getInMemoryToken(): string | null {
  return defaultApiClient.getInMemoryToken();
}

export function resetUnauthorizedGuard() {
  defaultApiClient.resetUnauthorizedGuard();
}

export function registerAuthHandlers(handlers: ApiAuthHandlers): () => void {
  return defaultApiClient.registerAuthHandlers(handlers);
}

export async function apiRequest<T>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  return defaultApiClient.apiRequest<T>(endpoint, options);
}

