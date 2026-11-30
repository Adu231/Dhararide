# DharRide — Complete Project Audit Report

**Date:** 2026-11-30  
**Scope:** Flutter Android/iOS Mobile Application (`lib/`, `assets/`, `test/`, `pubspec.yaml`) + Independent React/Vite Admin Panel (`admin-panel/`)

---

## 1. Complete Project Structure

```text
riksha wala_flutter/
├── android/                         # Android native project (Manifest, Gradle, mipmap icons)
├── ios/                             # iOS native project (preserved for future release)
├── assets/images/                   # Brand logos and launcher assets
├── lib/
│   ├── main.dart                    # App entry, Notification init, FlutterSecureStorage session restore
│   ├── core/
│   │   ├── brand/brand_config.dart  # DharRide palette (#FFFFFF, #111111, #FFC107) & asset paths
│   │   ├── localization/            # Bilingual English/Marathi strings (app_strings.dart)
│   │   ├── map/map_config.dart      # OpenStreetMap tile configuration & Dharashiv bounds
│   │   ├── router/app_router.dart   # GoRouter with role-based Customer/Driver guards (Admin UI removed)
│   │   ├── services/                # AuthSessionService, H3, Routing (OSRM), PlaceSearch, Fare, Notifications
│   │   ├── theme/                   # AppColors & AppTheme
│   │   └── widgets/                 # Reusable UI widgets (AutoRickshawIcon, PrimaryButton, DharashivMapWidget, StatCard, etc.)
│   ├── data/
│   │   ├── demo/demo_data.dart      # Seeded Dharashiv landmarks, demo users, drivers, rides, complaints
│   │   ├── models/                  # UserModel, DriverModel, RideModel, LocationModel, NotificationModel, ComplaintModel, AnnouncementModel
│   │   ├── repositories/            # Riverpod Notifier repositories (User, Driver, Ride, Notification, Admin)
│   │   └── session/session_manager.dart # CurrentUser, CurrentDriver, Language, Onboarding Riverpod providers
│   └── features/
│       ├── splash/                  # Animated splash & persistent auto-login redirect
│       ├── onboarding/              # First-launch onboarding slides
│       ├── auth/                    # LoginScreen (OTP), CustomerRegisterScreen (Name + Lang), RegisterScreen (Driver KYC)
│       ├── customer/                # CustomerShell, Home, FarePreview, Searching, ActiveRide, Payment, Rating, Rides, Notifications, Profile
│       ├── driver/                  # DriverShell, Home, Rides, ActiveRide, Profile, PendingApproval
│       ├── notifications/           # NotificationSettingsScreen & custom notification preview cards
│       └── common/                  # RideDetailScreen
├── test/                            # 12 unit & widget test suites (67 passing tests)
└── admin-panel/                     # Independent React + Vite + TypeScript Admin Website
    ├── BACKEND_API_SPEC.md          # REST API contract for live backend integration
    ├── package.json
    └── src/
        ├── App.tsx                  # Protected Admin routes
        ├── context/AuthContext.tsx  # Session verification & in-memory token management
        ├── components/              # AdminLayout (collapsible sidebar) & CommonUI (badges, skeletons, pagination)
        ├── pages/                   # Login, Dashboard, Customers, Drivers (KYC Vault), Rides, Support, Backup & Reports, Notifications, Settings
        ├── services/                # apiClient.ts, adminService.ts, mockAdapter.ts
        ├── types/dharride.ts        # Exact TypeScript mirrors of Flutter data models
        └── utils/excelExport.ts     # Sanitized SheetJS (.xlsx) report generator
```

---

## 2. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Mobile App** | Flutter (Dart `^3.13.5`), Riverpod `^3.4.3`, GoRouter `^18.1.0`, `flutter_localizations`, `intl` |
| **Mobile Maps & Geo** | `flutter_map ^8.3.2`, `latlong2`, `h3_flutter ^0.7.1`, `geolocator ^14.1.2` |
| **Mobile Storage & Media** | `flutter_secure_storage ^11.2.0`, `image_picker ^1.2.4`, `flutter_local_notifications ^22.3.3` |
| **Admin Website** | React `^19.0.0`, Vite `^6.2.0`, TypeScript `~5.7.2`, Tailwind CSS `^4.0.9`, React Router `^7.2.0` |
| **Admin Charts & Export** | `recharts ^2.15.1`, `lucide-react ^0.475.0`, `xlsx` (SheetJS) |

---

## 3. Existing Architecture Explanation

- **Clean Frontend Separation:** The Flutter app is strictly scoped to **Customer** and **Driver** experiences. All Admin UI, screens, routes, and entry points were removed from Flutter and isolated in `admin-panel/`.
- **State Management:** Flutter uses Riverpod `NotifierProvider`s in `lib/data/repositories/` and `lib/data/session/session_manager.dart`. The Admin Panel uses React Context (`AuthContext`) + service-layer async state.
- **Persistent Mobile Authentication:** Password authentication is completely removed. Mobile login uses `+91` phone + OTP (`LoginScreen`), minimal new customer onboarding (`CustomerRegisterScreen`), and encrypted token persistence via `AuthSessionService` (`flutter_secure_storage`).
- **Zero-Commission Business Model:** Base fare (first 1.5 km = ₹20) + distance fare (₹12/km), cash-rounded, with **₹0 (0% platform commission)** across both Customer/Driver apps and the Admin Panel.

---

## 4. Flutter Application Analysis

- **Auth & Onboarding:** `SplashScreen` restores the `UserModel` loaded in `main.dart` from `FlutterSecureStorage` and routes directly to `/customer/home`, `/driver/home`, or `/driver/pending` without re-prompting for login.
- **Customer Flow:** Interactive OpenStreetMap + Photon/Nominatim search -> `FarePreviewScreen` (road route via OSRM, passenger count 1–4, Cash/UPI selector) -> `SearchingDriverScreen` -> `ActiveRideCustomerScreen` -> `PaymentScreen` -> `RatingScreen`.
- **Driver Flow:** `RegisterScreen` collects full name, OTP-verified phone, manual vehicle number, optional UPI ID, 6 KYC document images, and mandatory general document consent -> `PendingApprovalScreen` -> `DriverHomeScreen` (online/offline, incoming requests with passenger count, H3 proximity) -> `ActiveRideDriverScreen`.

---

## 5. Admin Panel Analysis

- **Independent Deployment:** Hosted separately in `admin-panel/` with `vite build` output in `dist/`.
- **Security Posture:** Auth tokens are held strictly in memory (`apiClient.ts`) alongside HTTP-only cookie support (`credentials: 'include'`) — never written to `localStorage`.
- **Modules:** Dashboard (9 KPI cards + Recharts), Customers (search/filter/suspend/history), Drivers & KYC (tabbed status, 6-document secure vault preview, approve/reject with mandatory reason, suspend/reactivate), Rides (filters + detail drawer), Feedback & Support, Data Backup & Reports (7 sanitized `.xlsx` exports + backend-controlled MongoDB Atlas backup/restore UI), Notifications, and Settings.

---

## 6. Unused & Duplicate Files Identified

| Item | Classification | Disposition |
| :--- | :--- | :--- |
| `lib/core/widgets/location_field.dart` | **Safe to remove** (0 imports across `lib/` and `test/`) | **Removed** |
| `_CancelledRickshawPainter.build()` in `notification_graphics.dart` | **Dead code** (unused `build` inside `CustomPainter`) | **Removed** |
| `getPayments()` & `PaymentTransaction` in `admin-panel/` | **Safe to remove** (leftover after user removed `PaymentsPage.tsx`) | **Removed** |
| `lib/core/services/notification_card_image_renderer.dart` | **Preserved** (referenced by `test/notification_card_image_renderer_test.dart`) | Kept intact |
| `assets/images/ic_launcher_foreground.png` | **Requires investigation** (superseded in `pubspec.yaml` by `ic_launcher_adaptive_fg.png`) | Preserved (verify Android mipmap before deleting) |
| `lib/data/repositories/admin_repository.dart`, `complaint_model.dart`, `announcement_model.dart` | **Must be preserved** (shared data models & repository definitions) | Preserved |

---

## 7. Files Removed & Reasons

1. `lib/core/widgets/location_field.dart` — Unused widget with zero references in the project.
2. Unused platform directories (`web/`, `windows/`, `macos/`, `linux/`) and Flutter `lib/features/admin/` — Previously cleaned up per project separation requirements.
3. Dead `getPayments()` method & `PaymentTransaction` interface in `admin-panel/` — Obsolete after `PaymentsPage` removal (`BackupReportsPage` uses `getReportRows('payments')` directly).

---

## 8. Code Refactoring Performed

- Fixed all 8 `flutter analyze` diagnostics to achieve **0 analysis issues**:
  - Removed redundant `package:flutter/foundation.dart` import and unnecessary `!= null` check in `lib/core/services/auth_session_service.dart`.
  - Removed dead `build()` method from `_CancelledRickshawPainter` in `lib/features/notifications/widgets/notification_graphics.dart`.
  - Standardized wildcard parameters (`_`) in `customer_notifications_screen.dart`, `driver_rides_screen.dart`, and `notification_card.dart`.
- Verified `admin-panel` with `tsc --noEmit --noUnusedLocals --noUnusedParameters` (**0 errors**).

---

## 9. Dependency Audit

### Flutter (`pubspec.yaml`)
- All production dependencies (`flutter_riverpod`, `go_router`, `intl`, `url_launcher`, `flutter_map`, `latlong2`, `h3_flutter`, `geolocator`, `http`, `flutter_local_notifications`, `image_picker`, `flutter_secure_storage`, `cupertino_icons`) are actively used or required by platform/framework defaults.
- `flutter_launcher_icons` (`dev_dependencies`) is configured for icon generation and safe to retain.
- **No exposed secrets or credentials** in `pubspec.yaml` or `lib/`.

### Admin Panel (`admin-panel/package.json`)
- All runtime dependencies (`react`, `react-dom`, `react-router-dom`, `lucide-react`, `recharts`, `xlsx`) are actively imported by pages/utilities.
- Note: `recharts` `2.15.x` has a standard npm deprecation notice recommending v3 in future major upgrades; `xlsx` has a known npm advisory for untrusted workbook parsing (here `xlsx` is used solely for *writing* sanitized exports, never parsing untrusted user uploads).

---

## 10. Security Concerns Identified

1. **Client-Side Demo Auth / OTP:** Current Flutter OTP (`1234`) and Admin login (`mockStore`) are simulated in-memory until the live backend is built.
2. **Client-Side Authorization Only:** Role isolation in `RideRepository` and `app_router.dart` currently enforces ownership in Flutter memory; server-side JWT/cookie verification and MongoDB ownership checks are mandatory for production.
3. **KYC Document Storage:** Driver documents currently store local `Uint8List` bytes in memory; production requires private object storage (S3/R2/GCS) with short-lived signed URLs restricted to Admin sessions.
4. **No `localStorage` Token Leakage:** Confirmed `admin-panel` uses in-memory token + `credentials: 'include'`, and Flutter uses `flutter_secure_storage`.

---

## 11. Existing API Integrations

- **OpenStreetMap Tiles** (`tile.openstreetmap.org`) — Map rendering (`map_config.dart`).
- **Photon Geocoding** (`photon.komoot.io/api/`) & **Nominatim** (`nominatim.openstreetmap.org`) — Address search & reverse geocoding (`place_search_service.dart`, `location_service.dart`).
- **OSRM** (`router.project-osrm.org`) — Road route distance & duration (`routing_service.dart`).
- **Google Maps Deep Link** (`google.com/maps/dir/`) — External turn-by-turn navigation (`customer_driver_location_service.dart`).

---

## 12. Missing Backend Requirements

**No custom DharRide backend server exists yet.** Every feature below currently relies on local `DemoData` / Riverpod / `mockAdapter.ts` state:
- Real SMS OTP provider (MSG91 / Twilio / Firebase Auth) + JWT + Refresh Token rotation.
- MongoDB Atlas persistence for Users, Drivers, KYC Documents, Rides, Complaints, Notifications, Backups, and Audit Logs.
- Real-time ride dispatch & live driver GPS streaming (WebSockets / Socket.IO or SSE).
- Private encrypted object storage (AWS S3 / Cloudflare R2 / GCS) for Driver KYC images and `mongodump` backup archives.
- Backend `0 2 * * *` (`Asia/Kolkata`) cron scheduler for automated daily backups.

---

## 13. Recommended Backend Architecture

- **Runtime:** Node.js + TypeScript (Fastify or Express) with Zod request validation.
- **Database:** MongoDB Atlas with Mongoose/Prisma-Mongo schemas and 2dsphere + H3 indexes.
- **Real-Time:** Socket.IO (authenticated handshake) for ride requests, acceptance, status updates, and live driver coordinates.
- **Storage:** Private S3/R2 bucket with AES-256 server-side encryption and pre-signed URLs (5-minute TTL) for Admin KYC viewing & backup downloads.

---

## 14. Database Planning Requirements

Core MongoDB collections: `users`, `drivers`, `driver_documents`, `rides`, `complaints`, `notifications`, `backups`, `backup_audit_logs`, and `otp_sessions` (TTL-indexed). Detailed schemas and relationships are documented in `BACKEND_IMPLEMENTATION_PLAN.md`.

---

## 15. Remaining Technical Issues

- `admin-panel` Vite production bundle JS chunk is `1,083 kB` due to `recharts` + `xlsx` bundled in a single chunk; dynamic `import('xlsx')` / route-level `React.lazy()` code-splitting can be added later if faster initial load is desired.
- Live backend integration requires setting `VITE_API_BASE_URL` in `admin-panel/.env` and replacing Flutter repository mock fallbacks with HTTP/WebSocket repository implementations.

---

## 16. Final Project Readiness Assessment

| Component | Status | Readiness |
| :--- | :--- | :--- |
| **Flutter Customer & Driver App** | Clean, 0 `flutter analyze` issues, 67/67 tests passing | **Frontend Ready for Backend Integration** |
| **Admin Panel (`admin-panel/`)** | Clean, 0 TypeScript errors, production `vite build` passes | **Frontend Ready for Backend Integration** |
| **Backend Server & Database** | Not yet implemented (`BACKEND_API_SPEC.md` defined) | **Next Phase (See `BACKEND_IMPLEMENTATION_PLAN.md`)** |

