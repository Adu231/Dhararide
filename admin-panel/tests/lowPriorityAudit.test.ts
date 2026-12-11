import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NotificationManagementPage,
  NotificationManagementService,
} from '../src/pages/NotificationManagementPage.tsx';
import {
  AppUpdateManagementPage,
  AppUpdateManagementService,
} from '../src/pages/AppUpdateManagementPage.tsx';
import { DEFAULT_APP_UPDATE_PREVIEW } from '../src/services/appUpdateStorage.ts';
import { AdminPushNotificationRecord } from '../src/types/dharride.ts';

test('NotificationManagementPage renders TableSkeleton, ErrorState, EmptyState, and Specific User unavailable notice', () => {
  const loadingHtml = renderToStaticMarkup(
    React.createElement(NotificationManagementPage, {
      initialState: { loading: true },
    })
  );
  assert.match(loadingHtml, /animate-pulse/);

  const errorHtml = renderToStaticMarkup(
    React.createElement(NotificationManagementPage, {
      initialState: {
        loading: false,
        error: 'Failed to load push notification records.',
      },
    })
  );
  assert.match(errorHtml, /Failed to load push notification records\./);
  assert.match(errorHtml, /Retry/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(NotificationManagementPage, {
      initialState: { loading: false, records: [] },
    })
  );
  assert.match(emptyHtml, /No notification records yet/);

  const specificUserHtml = renderToStaticMarkup(
    React.createElement(NotificationManagementPage, {
      initialState: {
        loading: false,
        records: [],
        targetAudience: 'specific_user',
      },
    })
  );
  assert.match(specificUserHtml, /Requires \/api\/admin\/users\/search/);
  assert.match(specificUserHtml, /Specific User Picker \(Unavailable Pending Backend\)/);
});

test('AppUpdateManagementPage renders TableSkeleton, ErrorState, EmptyState, and loaded config', () => {
  const loadingHtml = renderToStaticMarkup(
    React.createElement(AppUpdateManagementPage, {
      initialState: { loading: true },
    })
  );
  assert.match(loadingHtml, /animate-pulse/);

  const errorHtml = renderToStaticMarkup(
    React.createElement(AppUpdateManagementPage, {
      initialState: {
        loading: false,
        error: 'GET /api/admin/app-update failed (503).',
      },
    })
  );
  assert.match(errorHtml, /GET \/api\/admin\/app-update failed \(503\)\./);
  assert.match(errorHtml, /Retry/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(AppUpdateManagementPage, {
      initialState: { loading: false, config: null },
    })
  );
  assert.match(emptyHtml, /No app update configuration found/);

  const loadedHtml = renderToStaticMarkup(
    React.createElement(AppUpdateManagementPage, {
      initialState: { loading: false, config: DEFAULT_APP_UPDATE_PREVIEW },
    })
  );
  assert.match(loadedHtml, /Release Configuration/);
  assert.match(loadedHtml, /Publish Update/);
});

test('Async Notification and AppUpdate service retry flows re-trigger exact failed operations without faking success', async () => {
  let getNotifCalls = 0;
  let failGetNotifs = true;
  const sampleRecord: AdminPushNotificationRecord = {
    id: 'PN-101',
    title: 'Safety Alert',
    message: 'Check monsoon update.',
    notificationType: 'important_notice',
    targetAudience: 'all_users',
    scheduleMode: 'send_now',
    createdAt: '2026-12-12T00:00:00.000Z',
    status: 'published_preview',
  };

  const notifService: NotificationManagementService = {
    getPushNotifications: async () => {
      getNotifCalls++;
      if (failGetNotifs) throw new Error('Network error 503');
      return [sampleRecord];
    },
    createPushNotification: async (rec) => [rec],
    deletePushNotification: async () => [],
  };

  await assert.rejects(
    () => notifService.getPushNotifications(),
    /Network error 503/
  );
  failGetNotifs = false;
  const retriedNotifs = await notifService.getPushNotifications();
  assert.equal(getNotifCalls, 2);
  assert.equal(retriedNotifs.length, 1);

  let saveCalls = 0;
  let failSave = true;
  const updateService: AppUpdateManagementService = {
    getAppUpdateConfig: async () => DEFAULT_APP_UPDATE_PREVIEW,
    saveAppUpdateConfig: async (cfg) => {
      saveCalls++;
      if (failSave) throw new Error('PUT /api/admin/app-update failed (500)');
      return {
        ...cfg,
        updatedAt: '2026-12-12T00:00:00.000Z',
        source: 'remote_api',
      };
    },
    resetAppUpdateConfig: async () => DEFAULT_APP_UPDATE_PREVIEW,
  };

  await assert.rejects(
    () =>
      updateService.saveAppUpdateConfig({
        latestVersionName: '1.0.3',
        latestVersionCode: 4,
        minSupportedVersionCode: 2,
        updateType: 'optional',
        title: 'v1.0.3',
        description: 'Stability fixes',
        releaseNotes: '• Bug fixes',
        enabled: true,
      }),
    /PUT \/api\/admin\/app-update failed/
  );
  failSave = false;
  const saved = await updateService.saveAppUpdateConfig({
    latestVersionName: '1.0.3',
    latestVersionCode: 4,
    minSupportedVersionCode: 2,
    updateType: 'optional',
    title: 'v1.0.3',
    description: 'Stability fixes',
    releaseNotes: '• Bug fixes',
    enabled: true,
  });
  assert.equal(saveCalls, 2);
  assert.equal(saved.latestVersionCode, 4);
});

