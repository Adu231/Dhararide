import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext.tsx';
import { LoginPage } from '../src/pages/LoginPage.tsx';
import { adminService } from '../src/services/adminService.ts';
import { isDevelopmentMode } from '../src/services/apiClient.ts';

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

