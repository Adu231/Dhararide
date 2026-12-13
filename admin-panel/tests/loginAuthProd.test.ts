import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedAdminRoute } from '../src/App.tsx';
import { AdminLayout } from '../src/components/layout/AdminLayout.tsx';
import {
  AuthContext,
  AuthContextValue,
  AuthProvider,
  isValidAdminUser,
} from '../src/context/AuthContext.tsx';
import { LoginPage } from '../src/pages/LoginPage.tsx';
import { adminService } from '../src/services/adminService.ts';
import {
  ApiError,
  createApiClient,
  isDevelopmentMode,
  isPublicAuthEndpoint,
} from '../src/services/apiClient.ts';
import { UserModel } from '../src/types/dharride.ts';

test('Production build disables isDevelopmentMode and blocks completeDevelopmentDemoLogin & mock login bypasses', async () => {
  assert.equal(isDevelopmentMode(), false);

  await assert.rejects(
    () => adminService.completeDevelopmentDemoLogin('9999900000'),
    /strictly disabled in production/i
  );

  await assert.rejects(
    () => adminService.requestLoginChallenge('9999900000', '1234'),
    /Live backend API is required/i
  );

  await assert.rejects(
    () => adminService.login('9999900000', '1234'),
    /Live backend API is required/i
  );

  await assert.rejects(
    () => adminService.verifyLoginOtp('challenge-token', '123456'),
    /live backend and SMS gateway/i
  );
});

test('Production LoginPage omits demo credentials, prefills, and dev-only instructions in EN and MR', () => {
  const htmlEn = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(LoginPage, { language: 'en' })
      )
    )
  );

  assert.doesNotMatch(htmlEn, /9999900000/);
  assert.doesNotMatch(htmlEn, /1234/);
  assert.doesNotMatch(htmlEn, /admin@dharride\.in/);
  assert.doesNotMatch(htmlEn, /Development Mode/);
  assert.doesNotMatch(htmlEn, /Demo Admin/);
  assert.match(htmlEn, /DharRide Admin/);
  assert.match(htmlEn, /Step 1 of 2/);
  assert.match(htmlEn, /dark:bg-\[#1E1E1E\]/);

  const htmlMr = renderToStaticMarkup(
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(LoginPage, { language: 'mr' })
      )
    )
  );

  assert.doesNotMatch(htmlMr, /9999900000/);
  assert.doesNotMatch(htmlMr, /1234/);
  assert.match(htmlMr, /DharRide ॲडमिन/);
  assert.match(htmlMr, /ॲडमिन ईमेल किंवा मोबाईल नंबर/);
});

function buildJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('apiClient handles 401 on protected endpoints with single-flight dedup and skips public auth endpoints', async () => {
  let unauthorizedCalls = 0;
  let lastUnauthorizedMessage = '';
  let forbiddenCalls = 0;

  const client = createApiClient({
    baseUrl: 'https://api.dharride.test',
    fetchFn: async (input) => {
      const url = String(input);
      if (url.endsWith('/api/admin/auth/login-step1')) {
        return buildJsonResponse(401, { message: 'Invalid admin password.' });
      }
      if (url.includes('/api/admin/auth/verify-otp')) {
        return buildJsonResponse(401, { message: 'Incorrect SMS OTP.' });
      }
      if (url.endsWith('/api/admin/auth/me')) {
        return buildJsonResponse(401, { message: 'Session not found.' });
      }
      return buildJsonResponse(401, { message: 'Token expired.' });
    },
  });

  client.registerAuthHandlers({
    onUnauthorized: ({ message }) => {
      unauthorizedCalls += 1;
      lastUnauthorizedMessage = message;
    },
    onForbidden: () => {
      forbiddenCalls += 1;
    },
  });

  client.setInMemoryToken('active_admin_token_1');
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/login'), true);
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/login-step1?v=1'), true);
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/verify-otp/'), true);
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/resend-otp'), true);
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/logout'), true);
  assert.equal(isPublicAuthEndpoint('/api/admin/drivers'), false);
  assert.equal(isPublicAuthEndpoint('/api/admin/auth/me'), false);

  // Public auth 401s must NOT clear active token or trigger unauthorized redirect loop
  await assert.rejects(
    () =>
      client.apiRequest('/api/admin/auth/login-step1', {
        method: 'POST',
        body: '{}',
      }),
    (err: unknown) =>
      err instanceof ApiError &&
      err.status === 401 &&
      err.message === 'Invalid admin password.'
  );
  await assert.rejects(
    () =>
      client.apiRequest('/api/admin/auth/verify-otp?flow=2fa', {
        method: 'POST',
        body: '{}',
      }),
    (err: unknown) =>
      err instanceof ApiError &&
      err.status === 401 &&
      err.message === 'Incorrect SMS OTP.'
  );
  assert.equal(client.getInMemoryToken(), 'active_admin_token_1');
  assert.equal(unauthorizedCalls, 0);

  // Silent startup verifySession (/me with skipUnauthorizedRedirect) clears token without toast/redirect storm
  await assert.rejects(
    () => client.apiRequest('/api/admin/auth/me', { skipUnauthorizedRedirect: true }),
    (err: unknown) => err instanceof ApiError && err.status === 401
  );
  assert.equal(client.getInMemoryToken(), null);
  assert.equal(unauthorizedCalls, 0);

  // Restore fresh session token, then fire concurrent protected 401 responses -> deduped to 1 handler call
  client.setInMemoryToken('active_admin_token_2');
  const concurrentResults = await Promise.allSettled([
    client.apiRequest('/api/admin/dashboard/stats'),
    client.apiRequest('/api/admin/customers'),
    client.apiRequest('/api/admin/drivers'),
    client.apiRequest('/api/admin/rides'),
  ]);
  for (const res of concurrentResults) {
    assert.equal(res.status, 'rejected');
    assert.ok(res.reason instanceof ApiError);
    assert.equal(res.reason.isUnauthorized, true);
  }
  assert.equal(client.getInMemoryToken(), null);
  assert.equal(unauthorizedCalls, 1);
  assert.equal(lastUnauthorizedMessage, 'Token expired.');
  assert.equal(forbiddenCalls, 0);

  // Subsequent 401 before re-login remains deduplicated, then re-login resets guard cleanly
  await assert.rejects(() => client.apiRequest('/api/admin/settings'));
  assert.equal(unauthorizedCalls, 1);

  client.setInMemoryToken('active_admin_token_3');
  await assert.rejects(() => client.apiRequest('/api/admin/settings'));
  assert.equal(unauthorizedCalls, 2);
});

test('apiClient distinguishes HTTP 403 Forbidden from 401 and keeps valid admin token intact', async () => {
  let unauthorizedCalls = 0;
  let forbiddenCalls = 0;
  let lastForbiddenMessage = '';

  const client = createApiClient({
    baseUrl: 'https://api.dharride.test',
    fetchFn: async () =>
      buildJsonResponse(403, {
        message: 'Forbidden: Only Super Admin can restore database backups.',
      }),
  });

  client.registerAuthHandlers({
    onUnauthorized: () => {
      unauthorizedCalls += 1;
    },
    onForbidden: ({ message }) => {
      forbiddenCalls += 1;
      lastForbiddenMessage = message;
    },
  });

  client.setInMemoryToken('valid_admin_token');

  // Parallel 403 calls preserve token, do NOT log out, and deduplicate duplicate error notifications
  const results = await Promise.allSettled([
    client.apiRequest('/api/admin/backups/restore', { method: 'POST' }),
    client.apiRequest('/api/admin/backups/restore', { method: 'POST' }),
  ]);

  assert.equal(results[0].status, 'rejected');
  if (results[0].status === 'rejected') {
    assert.ok(results[0].reason instanceof ApiError);
    assert.equal(results[0].reason.status, 403);
    assert.equal(results[0].reason.isForbidden, true);
    assert.equal(results[0].reason.isUnauthorized, false);
  }
  assert.equal(client.getInMemoryToken(), 'valid_admin_token');
  assert.equal(unauthorizedCalls, 0);
  assert.equal(forbiddenCalls, 1);
  assert.match(lastForbiddenMessage, /Only Super Admin can restore/);
});

test('ProtectedAdminRoute blocks unauthenticated, non-admin, and suspended users and renders forbidden/session notices safely', () => {
  const baseAuth: AuthContextValue = {
    admin: null,
    isCheckingSession: false,
    isLiveBackend: true,
    isDemoAuthAllowed: false,
    sessionNotice: null,
    forbiddenNotice: null,
    clearSessionNotice: () => {},
    clearForbiddenNotice: () => {},
    login: async () => {},
    requestLoginChallenge: async () => ({
      challengeToken: 'c',
      maskedPhone: '+91 99••••0000',
      otpExpiresInSeconds: 300,
      maxAttempts: 3,
      mode: 'live_backend',
    }),
    verifyLoginOtp: async () => {},
    completeDevelopmentDemoLogin: async () => {},
    updateAdminProfilePreview: () => {},
    logout: async () => {},
  };

  const renderRoute = (authValue: AuthContextValue, initialPath: string) =>
    renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: authValue },
        React.createElement(
          MemoryRouter,
          { initialEntries: [initialPath] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/login',
              element: React.createElement(LoginPage, { language: 'en' }),
            }),
            React.createElement(
              Route,
              {
                path: '/',
                element: React.createElement(
                  ProtectedAdminRoute,
                  null,
                  React.createElement(AdminLayout)
                ),
              },
              React.createElement(Route, {
                path: 'drivers',
                element: React.createElement('div', null, 'RESTRICTED_DRIVER_VIEW'),
              })
            )
          )
        )
      )
    );

  // 1. Direct URL entry to /drivers while unauthenticated blocks protected content (renders <Navigate to="/login" />)
  const unauthHtml = renderRoute(
    {
      ...baseAuth,
      sessionNotice: 'Your admin session has expired. Please sign in again.',
    },
    '/drivers'
  );
  assert.doesNotMatch(unauthHtml, /RESTRICTED_DRIVER_VIEW/);
  assert.equal(unauthHtml, '');

  // Redirect destination /login displays the deduplicated session-expired notice cleanly
  const loginNoticeHtml = renderRoute(
    {
      ...baseAuth,
      sessionNotice: 'Your admin session has expired. Please sign in again.',
    },
    '/login'
  );
  assert.match(
    loginNoticeHtml,
    /Your admin session has expired\. Please sign in again\./
  );
  assert.match(loginNoticeHtml, /Admin Password/);

  // 2. Non-admin customer role cannot access Admin routes even if user object exists
  const customerUser: UserModel = {
    id: 'usr_cust_1',
    name: 'Customer',
    phone: '9822012345',
    role: 'customer',
    language: 'en',
    isSuspended: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(isValidAdminUser(customerUser), false);
  const nonAdminHtml = renderRoute({ ...baseAuth, admin: customerUser }, '/drivers');
  assert.doesNotMatch(nonAdminHtml, /RESTRICTED_DRIVER_VIEW/);
  assert.equal(nonAdminHtml, '');

  // 3. Suspended admin is also blocked from protected Admin routes
  const suspendedAdmin: UserModel = {
    ...customerUser,
    id: 'usr_adm_susp',
    name: 'Suspended Admin',
    role: 'admin',
    isSuspended: true,
  };
  assert.equal(isValidAdminUser(suspendedAdmin), false);
  const suspendedHtml = renderRoute({ ...baseAuth, admin: suspendedAdmin }, '/drivers');
  assert.doesNotMatch(suspendedHtml, /RESTRICTED_DRIVER_VIEW/);
  assert.equal(suspendedHtml, '');

  // 4. Session check in progress shows verification state, never restricted page
  const checkingHtml = renderRoute({ ...baseAuth, isCheckingSession: true }, '/drivers');
  assert.doesNotMatch(checkingHtml, /RESTRICTED_DRIVER_VIEW/);
  assert.match(checkingHtml, /Verifying DharRide Admin session/);

  // 5. Valid active admin renders protected view + shows 403 access-denied banner without logging out
  const activeAdmin: UserModel = {
    ...suspendedAdmin,
    id: 'usr_adm_1',
    name: 'System Admin',
    isSuspended: false,
  };
  assert.equal(isValidAdminUser(activeAdmin), true);
  const activeWithForbiddenHtml = renderRoute(
    {
      ...baseAuth,
      admin: activeAdmin,
      forbiddenNotice: 'Access denied (403): Insufficient permissions for this action.',
    },
    '/drivers'
  );
  assert.match(activeWithForbiddenHtml, /RESTRICTED_DRIVER_VIEW/);
  assert.match(activeWithForbiddenHtml, /Access denied \(403\): Insufficient permissions/);

  // 6. Active admin visiting /login redirects away cleanly without loop
  const activeOnLoginHtml = renderRoute({ ...baseAuth, admin: activeAdmin }, '/login');
  assert.equal(activeOnLoginHtml, '');
});

test('apiClient handles request timeouts, timer cleanup, manual cancellation, and network failures without triggering unauthorized logouts or fake CSRF headers', async () => {
  let unauthorizedCalls = 0;
  let forbiddenCalls = 0;
  let capturedHeaders: Headers | null = null;
  let capturedCredentials: RequestCredentials | undefined;

  // Track setTimeout/clearTimeout invocations to prove timeout cleanup runs on completion
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const activeTimerIds = new Set<ReturnType<typeof setTimeout>>();

  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const id = originalSetTimeout(fn, delay, ...args);
    activeTimerIds.add(id);
    return id;
  }) as typeof setTimeout;

  globalThis.clearTimeout = ((id?: ReturnType<typeof setTimeout>) => {
    if (id !== undefined) {
      activeTimerIds.delete(id);
    }
    return originalClearTimeout(id);
  }) as typeof clearTimeout;

  try {
    // 1. Successful request sends Bearer token + credentials: 'include', NO fake CSRF headers, and clears timeout timer
    const okClient = createApiClient({
      baseUrl: 'https://api.dharride.test',
      timeoutMs: 200,
      fetchFn: async (_input, init) => {
        capturedHeaders = new Headers(init?.headers);
        capturedCredentials = init?.credentials;
        return buildJsonResponse(200, { ok: true, count: 4 });
      },
    });
    okClient.registerAuthHandlers({
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
      onForbidden: () => {
        forbiddenCalls += 1;
      },
    });
    okClient.setInMemoryToken('secret_bearer_token_xyz');

    const okResult = await okClient.apiRequest<{ ok: boolean; count: number }>(
      '/api/admin/dashboard/stats'
    );
    assert.deepEqual(okResult, { ok: true, count: 4 });
    assert.equal(capturedCredentials, 'include');
    assert.equal(capturedHeaders?.get('Authorization'), 'Bearer secret_bearer_token_xyz');
    assert.equal(capturedHeaders?.get('X-CSRF-Token'), null);
    assert.equal(capturedHeaders?.get('X-XSRF-TOKEN'), null);
    assert.equal(activeTimerIds.size, 0);

    // 2. Request timeout triggers AbortController, throws 408 TIMEOUT, cleans up timer, and preserves session
    const slowClient = createApiClient({
      baseUrl: 'https://api.dharride.test',
      timeoutMs: 25,
      fetchFn: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              const abortErr = new Error('The operation was aborted.');
              abortErr.name = 'AbortError';
              reject(abortErr);
            },
            { once: true }
          );
        }),
    });
    slowClient.registerAuthHandlers({
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
      onForbidden: () => {
        forbiddenCalls += 1;
      },
    });
    slowClient.setInMemoryToken('secret_bearer_token_xyz');

    await assert.rejects(
      () => slowClient.apiRequest('/api/admin/rides'),
      (err: unknown) =>
        err instanceof ApiError &&
        err.isTimeout === true &&
        err.status === 408 &&
        err.isUnauthorized === false &&
        !err.message.includes('secret_bearer_token_xyz')
    );
    assert.equal(slowClient.getInMemoryToken(), 'secret_bearer_token_xyz');
    assert.equal(unauthorizedCalls, 0);
    assert.equal(forbiddenCalls, 0);
    assert.equal(activeTimerIds.size, 0);

    // 3. Manual cancellation (both pre-aborted and in-flight) throws ABORTED without triggering logout
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () =>
        slowClient.apiRequest('/api/admin/customers', {
          signal: preAborted.signal,
          timeoutMs: 500,
        }),
      (err: unknown) =>
        err instanceof ApiError && err.isAborted === true && err.isTimeout === false
    );

    const midFlightAbort = new AbortController();
    const pendingAbortReq = slowClient.apiRequest('/api/admin/customers', {
      signal: midFlightAbort.signal,
      timeoutMs: 5000,
    });
    midFlightAbort.abort();
    await assert.rejects(
      () => pendingAbortReq,
      (err: unknown) =>
        err instanceof ApiError &&
        err.isAborted === true &&
        err.isTimeout === false &&
        err.isUnauthorized === false
    );
    assert.equal(slowClient.getInMemoryToken(), 'secret_bearer_token_xyz');
    assert.equal(unauthorizedCalls, 0);
    assert.equal(activeTimerIds.size, 0);

    // 4. Connection / DNS network failure throws NETWORK_ERROR without leaking URL or token
    const offlineClient = createApiClient({
      baseUrl: 'https://internal-secret-host.dharride.test',
      fetchFn: async () => {
        throw new TypeError('Failed to fetch https://internal-secret-host.dharride.test');
      },
    });
    offlineClient.registerAuthHandlers({
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
    });
    offlineClient.setInMemoryToken('secret_bearer_token_xyz');

    await assert.rejects(
      () => offlineClient.apiRequest('/api/admin/drivers'),
      (err: unknown) =>
        err instanceof ApiError &&
        err.isNetworkError === true &&
        err.status === 0 &&
        !err.message.includes('internal-secret-host') &&
        !err.message.includes('secret_bearer_token_xyz')
    );
    assert.equal(offlineClient.getInMemoryToken(), 'secret_bearer_token_xyz');
    assert.equal(unauthorizedCalls, 0);
    assert.equal(activeTimerIds.size, 0);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test('Production build refuses silent mockStore/localStorage fallbacks across Admin data services when backend unconfigured', async () => {
  const productionUnconfiguredCalls = [
    () => adminService.getDashboardStats(),
    () => adminService.getCustomers(),
    () => adminService.getDrivers(),
    () => adminService.getRides(),
    () => adminService.getComplaints(),
    () => adminService.getNotifications(),
    () => adminService.getReportRows('customers'),
    () => adminService.getPushNotifications(),
    () => adminService.getAppUpdateConfig(),
  ];

  for (const call of productionUnconfiguredCalls) {
    await assert.rejects(
      call,
      (err: unknown) =>
        err instanceof ApiError && err.code === 'BACKEND_UNCONFIGURED'
    );
  }
});


