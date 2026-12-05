# DharRide – App Update Management System (Frontend Architecture)

This document describes the frontend-only App Update Management System implemented for DharRide across the React + Vite Admin Panel and the Flutter Android application.

> **Status:** Frontend UI, data models, evaluation logic, and Google Play integration hooks are complete. Backend APIs and Google Play In-App Updates SDK integration are **pending** and intentionally separated so they can be connected later without rewriting UI components.

---

## 1. Frontend Components Created

### Admin Panel (`admin-panel/`)
- **Sidebar Navigation & Route:**
  - `admin-panel/src/components/layout/AdminLayout.tsx`: Added **App Update Management** (`/app-updates`) to the Admin sidebar.
  - `admin-panel/src/App.tsx`: Registered `<Route path="app-updates" element={<AppUpdateManagementPage />} />`.
- **Page & Local Preview Storage:**
  - `admin-panel/src/pages/AppUpdateManagementPage.tsx`: Full responsive management page with:
    - Summary cards (Current Configured Version, Minimum Supported Version, Update Type, Configuration Status).
    - Validated release form (Latest Version Name, Latest Version Code, Minimum Supported Version Code, Mandatory/Optional type selector, Title, Description, What's New, Enable/Disable toggle, Publish Update button, Reset Preview button).
    - Confirmation modal before publishing.
    - Live mobile prompt preview card.
  - `admin-panel/src/services/appUpdateStorage.ts`: Isolated `localStorage` adapter (`dharride_admin_app_update_preview_v1`) for frontend demonstration only.
  - `admin-panel/src/types/dharride.ts`: Added `AppUpdateType` and `AppUpdateConfig`.

### Flutter Android App (`lib/` & `android/`)
- **Configuration Model:** `lib/data/models/app_update_config.dart`
- **Update Service:** `lib/core/services/app_update_service.dart`
- **Reusable Popup UI:** `lib/core/widgets/app_update_dialog.dart`
- **Native Version Bridge:** `android/app/src/main/kotlin/com/example/dharride/dharride/MainActivity.kt` (`MethodChannel("com.dharride/app_update")` -> `getInstalledAppVersion`)
- **Controlled Preview Entry Point:** `lib/features/notifications/notification_settings_screen.dart` (Optional & Mandatory Update preview buttons inside the existing preview card).
- **Tests:** `test/app_update_test.dart`

---

## 2. Update Configuration Model

`AppUpdateConfig` (`lib/data/models/app_update_config.dart` & `admin-panel/src/types/dharride.ts`):

| Field | Type | Description |
| :--- | :--- | :--- |
| `latestVersionName` | `String` | Human-readable semantic version (e.g. `1.0.2`). |
| `latestVersionCode` | `int` | Android integer `versionCode` of the newest Play Store release (e.g. `3`). |
| `minSupportedVersionCode` | `int` | Lowest allowed `versionCode`. Builds below this trigger a mandatory update. |
| `updateType` | `'mandatory' \| 'optional'` | Admin-configured prompt behavior when `installedVersionCode < latestVersionCode`. |
| `title` | `String` | Heading shown in the update dialog. |
| `description` | `String` | Summary explaining why the user should update. |
| `releaseNotes` | `String` | "What's New" bullet points shown in the dialog. |
| `enabled` | `bool` | Master switch; when `false`, no update prompt is triggered. |

---

## 3. Mandatory and Optional Update Logic

Implemented in `AppUpdateService.evaluateUpdate(InstalledAppVersion installed, AppUpdateConfig config)` using integer `versionCode` comparisons:

1. **Disabled (`!config.enabled`)** → `AppUpdateRequirement.none` (no prompt).
2. **Below Minimum Supported (`installed.versionCode < config.minSupportedVersionCode`)** → `AppUpdateRequirement.mandatory` (always mandatory, even if `updateType` was set to `optional`).
3. **Outdated (`installed.versionCode < config.latestVersionCode`)** → `AppUpdateRequirement.mandatory` or `AppUpdateRequirement.optional` depending on `config.updateType`.
4. **Up-to-date (`installed.versionCode >= config.latestVersionCode`)** → `AppUpdateRequirement.none`.

### UI Behavior (`AppUpdateDialog`)
- **Mandatory Update:** Displays DharRide logo, `"New Update Available"` heading, description, latest version badge, What's New card, and yellow (`#FFC107`) **Update Now** button. Has **no** Later or Close button and blocks system back-navigation (`PopScope(canPop: false)` in production mode).
- **Optional Update:** Displays the same branded layout plus an outlined **Later** button (`barrierDismissible: true`) so users can dismiss it.

---

## 4. Temporary Preview Configuration

- **Admin Panel:** Configurations are saved locally in `localStorage` via `admin-panel/src/services/appUpdateStorage.ts` and clearly labeled **Frontend Preview Mode (Local Only)**.
- **Flutter App:** `LocalNoOpAppUpdateSource` returns `null` on startup so users are **never** blocked by hardcoded sample data. Developers can preview both states on demand using `AppUpdateService.sampleOptionalPreviewConfig()` and `AppUpdateService.sampleMandatoryPreviewConfig()` from **Notification Settings → Notification Preview & Simulation**.

---

## 5. Future Backend Integration Requirements

1. **Database / Backend Endpoint:**
   - Store a single `AppUpdateConfig` document in MongoDB.
   - Admin endpoints (authenticated):
     - `GET /api/admin/app-update` — load current update configuration.
     - `PUT /api/admin/app-update` — validate and persist changes from `AppUpdateManagementPage.tsx` (replacing `appUpdateStorage.ts`).
   - Public app endpoint:
     - `GET /api/app-update/check` — return the active `AppUpdateConfig` JSON.
2. **Flutter Wiring:**
   - Implement `AppUpdateConfigSource` (e.g. `RemoteAppUpdateConfigSource`) calling `GET /api/app-update/check` and provide it to `appUpdateServiceProvider`.
   - Call `AppUpdateService.checkForUpdate()` on app startup and show `AppUpdateDialog.show(...)` when `evaluation.shouldPrompt` is `true`.

---

## 6. Future Google Play In-App Updates Integration Requirements

- No APK downloads or unofficial installation flows are used.
- `AppUpdateService.triggerGooglePlayUpdate(config)` currently returns `PlayUpdateTriggerStatus.integrationPending` and displays a pending-integration notice.
- When publishing on Google Play:
  1. Add the official Google Play In-App Updates package (`in_app_update` / Play Core).
  2. Inside `AppUpdateService.triggerGooglePlayUpdate(config)`:
     - Use **Immediate Update** (`performImmediateUpdate`) for `AppUpdateType.mandatory`.
     - Use **Flexible Update** (`startFlexibleUpdate` + `completeFlexibleUpdate`) for `AppUpdateType.optional`.
  3. Optionally fall back to the Play Store listing URL (`https://play.google.com/store/apps/details?id=com.example.dharride.dharride`) if Play Core is unavailable.

