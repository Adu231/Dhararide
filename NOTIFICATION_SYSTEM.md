# DharRide – Role-Based Push Notification Management System (Frontend Architecture)

This document describes the frontend-only **Role-Based Push Notification Management System** implemented across the DharRide React + Vite Admin Panel and Flutter Android application.

> **Status:** Frontend UI, role-based targeting models, local preview records, and FCM/backend integration contracts are ready. Backend APIs and Firebase Cloud Messaging (FCM) push delivery are **pending**.

---

## 1. Admin Notification Management UI

Located in the separate `admin-panel/` web application:
- **Sidebar & Route:**
  - `admin-panel/src/components/layout/AdminLayout.tsx`: Added **Notification Management** (`/notification-management`).
  - `admin-panel/src/App.tsx`: Registered `<Route path="notification-management" element={<NotificationManagementPage />} />`.
- **Management Page (`admin-panel/src/pages/NotificationManagementPage.tsx`):**
  - **Summary Cards:** Total Notifications, Draft Notifications, Scheduled Notifications, and Published Records (local preview only).
  - **Compose Notification Form:** Title, Message, Notification Type, Target Audience, Optional Action / Deep Link (with route presets), and Send Now / Schedule timing selector.
  - **Actions:** Preview Notification (opens branded DharRide mobile preview modal), Send Now (saves local preview record only), Schedule Notification, Save as Draft, and Clear Form.
  - **Notification History Table:** Displays Title, Target Audience, Notification Type, Created Date, Status, and Preview/Delete actions, with filters for All, Customers, Drivers, All Users, Draft, Scheduled, and Published (Preview).
- **Local Preview Storage:** `admin-panel/src/services/pushNotificationStorage.ts` (`dharride_admin_push_notifications_v1`).

---

## 2. Target Audience & Role-Based Selection

Supported target audiences (`PushTargetAudience` in Admin Panel & `NotificationTargetRole` in Flutter):
- `all_users` (**All Users**): Customers and Drivers.
- `customers` (**Customers Only**): Passenger app role.
- `drivers` (**Drivers Only**): Auto driver app role.
- `specific_user` (**Specific User**): Includes a user lookup input (phone, name, or User ID) prepared for backend user search.

---

## 3. Notification Types

Supported predefined categories (`PushNotificationType` / `PushNotificationKind`):
1. `general_announcement` — General Announcement
2. `ride_booking_reminder` — Ride Booking Reminder
3. `important_notice` — Important Notice
4. `service_update` — Service Update
5. `promotional` — Promotional Notification
6. `maintenance_alert` — Maintenance Alert
7. `custom` — Custom Notification

---

## 4. Flutter Notification Model & Compatibility

Extended the existing [NotificationModel](lib/data/models/notification_model.dart) without duplicating models or breaking existing local notifications:
- Existing fields preserved: `id`, `titleEn`, `titleMr`, `bodyEn`, `bodyMr`, `timestamp`, `isRead`, `type`, `category`, `rideId`, etc.
- Added role-based push compatibility fields:
  - `targetRole` (`NotificationTargetRole?`)
  - `targetUserId` (`String?`)
  - `deepLink` (`String?`)
  - `pushKind` (`PushNotificationKind?`)
  - `createdAt` (`DateTime?`)
- Added helpers:
  - `NotificationModel.fromPushPayload(Map<String, dynamic>)` & `toPushJson()`
  - `isTargetedForUser({required UserRole role, String? userId})`
  - `resolveNavigationRoute(UserRole currentRole)`:
    - Explicit `deepLink` if provided
    - `rideBookingReminder` → `/customer/home` or `/driver/home`
    - Ride events (`type.isRideEvent` / `rideId != null`) → `/ride-detail`
    - Announcements & alerts → `/customer/notifications` or `/driver/notifications`

---

## 5. Frontend-Ready vs. Backend & FCM Requirements

### Frontend-Ready Now
- Admin Notification composer, role selector, history table, filters, and mobile preview modal.
- Flutter `NotificationModel` payload parsing, role filtering, deep-link route resolution, and `PushNotificationIntegrationBridge` contract (`lib/core/services/push_notification_bridge.dart`).
- Branded Android `RemoteViews` local notifications and custom auto-rickshaw horn sound (`dharride_auto_horn.wav`).

### Pending Backend & Firebase Cloud Messaging (FCM)
1. **Device Token Registration:** Flutter FCM token retrieval + `POST /api/notifications/device-token` storing `{ userId, role, fcmToken, platform }`.
2. **Backend Notification API:** `GET/POST/DELETE /api/admin/push-notifications` replacing `pushNotificationStorage.ts`.
3. **FCM Dispatch & Topics:** Send via Firebase Admin SDK to role topics (`customers`, `drivers`, `all_users`) or individual device tokens for `specific_user`.
4. **Scheduled Delivery:** Backend cron/queue worker dispatching `scheduled` notifications at `scheduledFor`.
5. **Delivery & Read Sync:** Track delivery counts and sync `isRead` via `PATCH /api/notifications/:id/read`.

