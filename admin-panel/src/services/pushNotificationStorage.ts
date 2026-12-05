import { AdminPushNotificationRecord } from '../types/dharride';

/**
 * TEMPORARY FRONTEND PREVIEW STORAGE
 *
 * Stores Admin-composed notification records locally in browser storage.
 * Replace with authenticated backend + FCM endpoints when ready:
 *   GET    /api/admin/push-notifications
 *   POST   /api/admin/push-notifications
 *   DELETE /api/admin/push-notifications/:id
 */
const STORAGE_KEY = 'dharride_admin_push_notifications_v1';

export function loadLocalPushNotifications(): AdminPushNotificationRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AdminPushNotificationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPushNotifications(
  records: AdminPushNotificationRecord[]
): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors in preview mode
  }
}

export function addLocalPushNotification(
  record: AdminPushNotificationRecord
): AdminPushNotificationRecord[] {
  const existing = loadLocalPushNotifications();
  const next = [record, ...existing];
  saveLocalPushNotifications(next);
  return next;
}

export function deleteLocalPushNotification(
  id: string
): AdminPushNotificationRecord[] {
  const next = loadLocalPushNotifications().filter((item) => item.id !== id);
  saveLocalPushNotifications(next);
  return next;
}

