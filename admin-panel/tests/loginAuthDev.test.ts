import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext.tsx';
import { LoginPage } from '../src/pages/LoginPage.tsx';
import { adminService } from '../src/services/adminService.ts';
import { isDevelopmentMode } from '../src/services/apiClient.ts';

test('Development mode preserves dev challenge & completeDevelopmentDemoLogin without leaking demo creds in UI errors', async () => {
  assert.equal(isDevelopmentMode(), true);

  await assert.rejects(
    () => adminService.requestLoginChallenge('wrong@dharride.in', 'bad'),
    (err: Error) => {
      assert.doesNotMatch(err.message, /9999900000/);
      assert.doesNotMatch(err.message, /1234/);
      assert.match(err.message, /Invalid Admin credentials/);
      return true;
    }
  );

  const challenge = await adminService.requestLoginChallenge('9999900000', '1234');
  assert.equal(challenge.mode, 'development_demo');
  assert.equal(challenge.maxAttempts, 3);

  const session = await adminService.completeDevelopmentDemoLogin('9999900000');
  assert.equal(session.admin.role, 'admin');
});

test('Development LoginPage keeps fields empty while showing gated dev notice cleanly', () => {
  const html = renderToStaticMarkup(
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

  assert.doesNotMatch(html, /9999900000/);
  assert.doesNotMatch(html, /value="1234"/);
  assert.doesNotMatch(html, /admin@dharride\.in/);
  assert.match(html, /Development Mode \(Not Production-Secure\)/);
});

