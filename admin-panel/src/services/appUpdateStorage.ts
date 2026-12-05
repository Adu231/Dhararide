import { AppUpdateConfig } from '../types/dharride';

/**
 * TEMPORARY FRONTEND PREVIEW STORAGE
 *
 * Isolates local Admin Panel update configuration from future backend integration.
 * When the backend is ready, replace these functions with REST calls to:
 *   GET  /api/admin/app-update
 *   PUT  /api/admin/app-update
 */
const STORAGE_KEY = 'dharride_admin_app_update_preview_v1';

export const DEFAULT_APP_UPDATE_PREVIEW: AppUpdateConfig = {
  latestVersionName: '1.0.2',
  latestVersionCode: 3,
  minSupportedVersionCode: 2,
  updateType: 'optional',
  title: 'New Update Available',
  description:
    'A newer version of DharRide is available with smoother live map tracking, faster ride alerts, and stability improvements.',
  releaseNotes:
    '• Faster pickup & drop route rendering\n• Custom DharRide auto-rickshaw notification horn\n• Improved ride status updates and bug fixes',
  enabled: false,
  updatedAt: new Date().toISOString(),
  source: 'local_preview',
};

export function loadLocalAppUpdateConfig(): AppUpdateConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APP_UPDATE_PREVIEW;
    const parsed = JSON.parse(raw) as Partial<AppUpdateConfig>;
    return {
      ...DEFAULT_APP_UPDATE_PREVIEW,
      ...parsed,
      source: 'local_preview',
    };
  } catch {
    return DEFAULT_APP_UPDATE_PREVIEW;
  }
}

export function saveLocalAppUpdateConfig(
  config: Omit<AppUpdateConfig, 'updatedAt' | 'source'>
): AppUpdateConfig {
  const next: AppUpdateConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
    source: 'local_preview',
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in preview mode
  }
  return next;
}

export function resetLocalAppUpdateConfig(): AppUpdateConfig {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return {
    ...DEFAULT_APP_UPDATE_PREVIEW,
    updatedAt: new Date().toISOString(),
  };
}

