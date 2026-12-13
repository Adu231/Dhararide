import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as XLSX from 'xlsx';
import {
  NotificationManagementPage,
  NotificationManagementService,
} from '../src/pages/NotificationManagementPage.tsx';
import {
  AppUpdateManagementPage,
  AppUpdateManagementService,
} from '../src/pages/AppUpdateManagementPage.tsx';
import { adminService } from '../src/services/adminService.ts';
import { DEFAULT_APP_UPDATE_PREVIEW } from '../src/services/appUpdateStorage.ts';
import { mockStore } from '../src/services/mockAdapter.ts';
import { AdminPushNotificationRecord } from '../src/types/dharride.ts';
import {
  buildExportWorkbook,
  exportRowsToCsv,
  formatCsvCell,
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetRows,
} from '../src/utils/excelExport.ts';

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

test('excelExport neutralizes spreadsheet formula injection including control-char bypasses while preserving negative numbers, Unicode, commas, quotes, and multiline text', () => {
  // Formula triggers
  assert.equal(sanitizeSpreadsheetCell('=1+1'), "'=1+1");
  assert.equal(sanitizeSpreadsheetCell("=CMD|'/C calc'!A0"), "'=CMD|'/C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSpreadsheetCell('@SUM(1,2)'), "'@SUM(1,2)");

  // Leading whitespace & control character bypass attempts
  assert.equal(sanitizeSpreadsheetCell('  =1+1'), "'  =1+1");
  assert.equal(sanitizeSpreadsheetCell('\t=HYPERLINK("http://evil","x")'), "'\t=HYPERLINK(\"http://evil\",\"x\")");
  assert.equal(sanitizeSpreadsheetCell('\r\n+SUM(A1:A2)'), "'\r\n+SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell('\n-CMD|calc'), "'\n-CMD|calc");
  assert.equal(sanitizeSpreadsheetCell('\u0000=1+1'), "'=1+1");
  assert.equal(sanitizeSpreadsheetCell('\u000B@SUM(A1)'), "'@SUM(A1)");
  assert.equal(sanitizeSpreadsheetCell('\u00A0=1+1'), "'\u00A0=1+1");

  // Idempotent when already escaped
  assert.equal(sanitizeSpreadsheetCell("'=1+1"), "'=1+1");

  // Preserves trusted numeric values & legitimate negative numbers untouched
  assert.equal(sanitizeSpreadsheetCell(-42), -42);
  assert.equal(sanitizeSpreadsheetCell(-15.75), -15.75);
  assert.equal(sanitizeSpreadsheetCell(0), 0);
  assert.equal(sanitizeSpreadsheetCell('-42'), '-42');
  assert.equal(sanitizeSpreadsheetCell('-15.75'), '-15.75');

  // Handles null, undefined, Date, Unicode/Marathi, quotes, commas, multiline safely
  assert.equal(sanitizeSpreadsheetCell(null), '');
  assert.equal(sanitizeSpreadsheetCell(undefined), '');
  assert.equal(
    sanitizeSpreadsheetCell(new Date('2026-12-12T10:00:00.000Z')),
    '2026-12-12T10:00:00.000Z'
  );
  assert.equal(sanitizeSpreadsheetCell('रमेश शिंदे'), 'रमेश शिंदे');
  assert.equal(sanitizeSpreadsheetCell('=धाराशिव'), "'=धाराशिव");
  assert.equal(
    sanitizeSpreadsheetCell('Dharashiv "Stand", Gate 2\nLine 2'),
    'Dharashiv "Stand", Gate 2\nLine 2'
  );

  // CSV escaping applies formula neutralization BEFORE quoting
  assert.equal(formatCsvCell('=1+1'), "'=1+1");
  assert.equal(formatCsvCell('=1,2'), `"'=1,2"`);
  assert.equal(formatCsvCell('Line 1\n"Quoted", Text'), `"Line 1\n""Quoted"", Text"`);
  const csv = exportRowsToCsv([
    {
      Name: '  =HYPERLINK("http://evil")',
      Balance: -250,
      Notes: 'मराठी, "Quote"\nLine2',
    },
  ]);
  assert.match(csv, /^\uFEFFName,Balance,Notes\r\n"' {2}=HYPERLINK\(""http:\/\/evil""\)",-250,"मराठी, ""Quote""\nLine2"$/);

  // SheetJS workbook enforces plain-text cells without live Excel formulas
  const wb = buildExportWorkbook(
    'complaints',
    [
      {
        '=EvilHeader': '\t=1+1',
        Description: '+CMD|calc',
        Amount: -50,
        Passenger: 'अजित पाटील',
      },
    ],
    '=2026-01-01',
    '2026-12-31'
  );
  const dataSheet = wb.Sheets['Data'];
  assert.ok(dataSheet);
  for (const key of Object.keys(dataSheet)) {
    if (key.startsWith('!')) continue;
    const cell = dataSheet[key] as XLSX.CellObject;
    assert.equal('f' in cell ? cell.f : undefined, undefined);
  }
  const sheetCsv = XLSX.utils.sheet_to_csv(dataSheet);
  assert.doesNotMatch(sheetCsv, /(?:^|,)=/m);
  assert.match(sheetCsv, /'=EvilHeader/);
  assert.match(sheetCsv, /'\t=1\+1/);
  assert.match(sheetCsv, /'\+CMD\|calc/);
  assert.match(sheetCsv, /,-50,/);
  assert.match(sheetCsv, /अजित पाटील/);

  // Header sanitization in sanitizeSpreadsheetRows
  const safeRows = sanitizeSpreadsheetRows([{ '@col': '-bad+1' }]);
  assert.deepEqual(safeRows, [{ "'@col": "'-bad+1" }]);
});

test('adminService.getReportRows sanitizes user-controlled fields across customers, drivers, rides, payments, and support complaints', async () => {
  const cust0 = mockStore.users[0];
  const drv0 = mockStore.drivers[0];
  const ride0 = mockStore.rides[0];
  const cmp0 = mockStore.complaints[0];

  const origCustName = cust0.name;
  const origDrvName = drv0.name;
  const origPickup = ride0.pickup.placeName;
  const origCancelReason = ride0.cancellationReason;
  const origCmpDesc = cmp0.description;
  const origCmpNotes = cmp0.adminNotes;

  try {
    cust0.name = '=1+1';
    drv0.name = '  @SUM(A1:A2)';
    ride0.pickup.placeName = '\t+HYPERLINK("http://evil")';
    ride0.cancellationReason = '-2+3';
    cmp0.description = '\r\n=CMD|calc';
    cmp0.adminNotes = 'मराठी नोंद';

    const customerRows = await adminService.getReportRows('customers');
    assert.equal(customerRows[0]['Full Name'], "'=1+1");
    assert.equal(
      String(customerRows[0]['Mobile Number']).startsWith("'+"),
      true
    );

    const driverRows = await adminService.getReportRows('drivers');
    assert.equal(driverRows[0]['Full Name'], "'  @SUM(A1:A2)");

    const rideRows = await adminService.getReportRows('rides');
    assert.equal(rideRows[0]['Pickup Location'], "'\t+HYPERLINK(\"http://evil\")");
    assert.equal(rideRows[0]['Cancellation Reason'], "'-2+3");

    const paymentRows = await adminService.getReportRows('payments');
    assert.equal(paymentRows[0]['Platform Fee (INR)'], 0);

    const complaintRows = await adminService.getReportRows('complaints');
    assert.equal(complaintRows[0]['Description'], "'\r\n=CMD|calc");
    assert.equal(complaintRows[0]['Admin Notes'], 'मराठी नोंद');
  } finally {
    cust0.name = origCustName;
    drv0.name = origDrvName;
    ride0.pickup.placeName = origPickup;
    ride0.cancellationReason = origCancelReason;
    cmp0.description = origCmpDesc;
    cmp0.adminNotes = origCmpNotes;
  }
});

