# DharRide — Backend Implementation Plan

This roadmap defines the step-by-step backend implementation required to connect both the **DharRide Flutter App** (Customer & Driver) and the **Independent React Admin Panel** (`admin-panel/`) to a shared MongoDB Atlas database and secure API server.

---

## 1. Existing vs. Missing Backend Inventory

| Area | Current State | Required Action |
| :--- | :--- | :--- |
| **Map Tiles & Geocoding** | Live (OSM, Photon, Nominatim, OSRM) | Keep as-is; optionally add backend caching for Nominatim rate limits. |
| **OTP & Session Auth** | Simulated (`1234` in Flutter, `mockAdapter.ts` in Admin) | Build SMS OTP service, JWT access + refresh tokens (mobile), HTTP-only cookies (Admin web). |
| **Database** | In-memory Riverpod + `DemoData` | Provision MongoDB Atlas + Mongoose schemas. |
| **KYC & Backup Storage** | In-memory `Uint8List` / SVG mock | Provision private S3 / Cloudflare R2 / GCS bucket with signed URLs. |
| **Ride Dispatch & GPS** | Local state in `RideRepository` | Build REST + Socket.IO real-time matching & location channel. |

---

## 2. Database Collections & Relationships (MongoDB Atlas)

1. **`users`**: `_id`, `name`, `phone` (unique index), `email` (sparse), `role` (`customer` | `driver` | `admin`), `language` (`en` | `mr`), `isSuspended`, `createdAt`, `updatedAt`.
2. **`otp_sessions`**: `_id`, `phone`, `otpHash`, `expiresAt` (TTL index: 5 mins), `attempts`, `verified`.
3. **`drivers`**: `_id`, `userId` (ref `users`, unique), `autoNumber` (unique), `upiId`, `verificationStatus` (`pending` | `approved` | `rejected` | `suspended`), `rejectionReason`, `availability` (`online` | `offline`), `rating`, `totalRides`, `totalEarnings`, `location` (GeoJSON Point + `2dsphere` index), `h3Index` (indexed).
4. **`driver_documents`**: `_id`, `driverId` (ref `drivers`, unique), `aadhaarFrontKey`, `aadhaarBackKey`, `drivingLicenceFrontKey`, `drivingLicenceBackKey`, `rcBookKey`, `driverPhotoKey`, `documentConsentGiven`, `consentTimestamp`. *(Private object keys only—never public URLs.)*
5. **`rides`**: `_id`, `rideCode` (`RIDE-XXXX`), `customerId` (ref `users`), `driverId` (ref `drivers`), `pickup` (`placeName`, `address`, `lat`, `lng`), `destination` (`placeName`, `address`, `lat`, `lng`), `passengerCount` (1–4), `suggestedFare`, `finalFare`, `status`, `paymentMethod` (`cash` | `onlineUpi`), `paymentStatus`, `transactionId`, `cancelReason`, `ratingGiven`, `ratingComment`, `acceptedAt`, `completedAt`, `createdAt`.
6. **`complaints`**: `_id`, `userId` (ref `users`), `userRole`, `rideId` (ref `rides`), `category`, `description`, `status` (`open` | `inProgress` | `resolved`), `adminNotes`, `createdAt`.
7. **`notifications`**: `_id`, `recipientUserId` / `targetRole`, `type`, `titleEn`, `titleMr`, `bodyEn`, `bodyMr`, `rideId`, `isRead`, `createdAt`.
8. **`backups` & `backup_audit_logs`**: `_id`, `backupId`, `type` (`manual` | `scheduled`), `sizeBytes`, `status`, `storageKey`, `encrypted`, `createdAt`; audit logs track `backup_created`, `backup_downloaded`, `restore_initiated`, `restore_completed`, `restore_failed` with `adminId`.

---

## 3. Required REST API Endpoints

### A. Mobile Auth (Customer & Driver)
- `POST /api/auth/otp/send` — Rate-limited SMS OTP dispatch.
- `POST /api/auth/otp/verify` — Verifies OTP, looks up `users` by `phone`, returns `{ exists, user, accessToken, refreshToken }` (or `{ exists: false, verifiedPhoneToken }` for new customers).
- `POST /api/auth/customer/register` — Consumes `verifiedPhoneToken`, creates `customer` with `name` + `language`, returns tokens.
- `POST /api/auth/token/refresh` & `POST /api/auth/logout` — Token rotation and revocation.

### B. Customer & Driver Operations
- `GET /api/customer/rides` & `POST /api/rides` — Enforces `customerId === req.user.id`.
- `GET /api/rides/:id` & `PATCH /api/rides/:id/cancel` — Ownership check (`customerId` or assigned `driverId`).
- `POST /api/rides/:id/rate` — Customer submits rating/feedback on completed ride.
- `POST /api/driver/register` — Upgrades existing customer or creates driver record + pre-signed upload URLs for the 6 KYC documents.
- `PATCH /api/driver/availability` & `PATCH /api/driver/location` — Approved drivers only (`verificationStatus === 'approved'`).
- `GET /api/driver/requests`, `POST /api/driver/rides/:id/accept`, `PATCH /api/driver/rides/:id/status` — Enforces state machine (`driverAccepted -> driverArriving -> driverArrived -> rideStarted -> rideCompleted`).
- `GET /api/driver/earnings` — Aggregates completed rides for `req.user.driverId` (0% platform commission).

### C. Admin Panel APIs (Strict `req.user.role === 'admin'` Middleware)
- `POST /api/admin/auth/login`, `GET /api/admin/auth/me`, `POST /api/admin/auth/logout`, `POST /api/admin/auth/change-pin` (HTTP-only `SameSite=Strict; Secure` cookies).
- `GET /api/admin/dashboard/stats`
- `GET /api/admin/customers`, `PATCH /api/admin/customers/:id/toggle-suspension`
- `GET /api/admin/drivers`, `GET /api/admin/drivers/:id/documents/sign`, `POST /api/admin/drivers/:id/approve`, `POST /api/admin/drivers/:id/reject`, `PATCH /api/admin/drivers/:id/suspend`, `PATCH /api/admin/drivers/:id/reactivate`
- `GET /api/admin/rides`
- `GET /api/admin/complaints`, `PATCH /api/admin/complaints/:id`
- `GET /api/admin/notifications`, `PATCH /api/admin/notifications/:id/read`, `PATCH /api/admin/notifications/read-all`
- `GET /api/admin/reports/export` (sanitized JSON/rows excluding Aadhaar, OTPs, passwords, tokens, private URLs)
- `GET /api/admin/backups`, `GET /api/admin/backups/schedule`, `POST /api/admin/backups/manual`, `GET /api/admin/backups/:id/download`, `POST /api/admin/backups/:id/restore`, `GET /api/admin/backups/audit-logs`

---

## 4. Step-by-Step Implementation Phases

1. **Phase 1 — Core Server & MongoDB Setup:** Initialize Node.js + TypeScript (Fastify/Express), connect MongoDB Atlas, configure Zod validation, Helmet, CORS (restricted to Admin domain), and rate limiting.
2. **Phase 2 — Authentication & RBAC Middleware:** Implement OTP SMS integration, JWT signing/refresh, HTTP-only cookie Admin auth, and `requireRole(...)` + resource ownership guards.
3. **Phase 3 — Driver KYC & Private Object Storage:** Configure private S3/R2 bucket, authenticated upload endpoints for 6 KYC docs, and Admin-only signed preview URLs.
4. **Phase 4 — Ride Dispatch, Fare & Real-Time Socket.IO:** Implement server-side fare verification (`FareCalculationService` parity), H3 nearby driver query, and Socket.IO ride lifecycle + FCM push notifications.
5. **Phase 5 — Automated Backups & Reporting:** Implement `0 2 * * *` (`Asia/Kolkata`) `mongodump` cron with distributed lock, AES-256 encrypted upload to separate bucket, pre-restore safety snapshot + audit logging, and Admin alerts on success/failure.
6. **Phase 6 — Frontend Integration:** Point `admin-panel/.env` (`VITE_API_BASE_URL`) to the deployed API and swap Flutter Riverpod repositories from `DemoData` to live HTTP/Socket repositories.

---

## 5. Required Environment Variables (Backend Only)

- `PORT`, `NODE_ENV`, `CORS_ORIGIN`
- `MONGODB_URI`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_COOKIE_SECRET`
- `SMS_OTP_PROVIDER_API_KEY`, `SMS_OTP_SENDER_ID`
- `STORAGE_ENDPOINT`, `STORAGE_BUCKET_KYC`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`
- `BACKUP_STORAGE_BUCKET`, `BACKUP_ENCRYPTION_KEY`, `TZ=Asia/Kolkata`
- `FIREBASE_SERVICE_ACCOUNT_JSON` (for FCM push notifications)

