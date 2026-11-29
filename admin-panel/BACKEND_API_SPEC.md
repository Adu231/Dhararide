# DharRide Backend API Specification (Required for Live Integration)

The DharRide Flutter mobile app currently runs on local Riverpod repositories (`lib/data/repositories/`) and `DemoData` (`lib/data/demo/demo_data.dart`). No live backend server exists in the repository yet.

To connect `admin-panel` to the shared production backend, configure `VITE_API_BASE_URL` in `.env` and implement the following authenticated Admin endpoints:

## Authentication (HTTP-Only Secure Cookies + Role Guard)
- `POST /api/admin/auth/login` — Verifies Admin identifier & OTP/PIN; enforces `role === 'admin'`.
- `GET /api/admin/auth/me` — Returns current authenticated Admin session.
- `POST /api/admin/auth/logout` — Clears server session & HTTP-only cookie.
- `POST /api/admin/auth/change-pin` — Updates Admin PIN/credentials.

## Dashboard & Metrics
- `GET /api/admin/dashboard/stats` — Returns live `DashboardStats` counts.

## Customers
- `GET /api/admin/customers` — Lists registered customer accounts.
- `PATCH /api/admin/customers/:id/toggle-suspension` — Suspends or reactivates a customer account.

## Drivers & Secure KYC Document Vault
- `GET /api/admin/drivers` — Lists all drivers with verification status & document metadata.
- `GET /api/admin/drivers/:id/documents/sign?key=...` — Returns a short-lived signed URL for private KYC documents (Admin role required; never public).
- `POST /api/admin/drivers/:id/approve` — Approves driver KYC (reflects in Flutter app).
- `POST /api/admin/drivers/:id/reject` — Rejects driver KYC with mandatory `{ reason }`.
- `PATCH /api/admin/drivers/:id/suspend` & `/reactivate` — Suspends or reactivates an approved driver.

## Rides & Payments (0% Commission Model)
- `GET /api/admin/rides` — Lists all rides (`RideModel`).
- `GET /api/admin/payments` — Lists cash/UPI fare transactions (`platformFee` is always `0`).

## Support & Notifications
- `GET /api/admin/complaints` — Lists customer/driver complaints.
- `PATCH /api/admin/complaints/:id` — Updates complaint `status` and `adminNotes`.
- `GET /api/admin/notifications` — Lists Admin platform alerts.
- `PATCH /api/admin/notifications/:id/read` & `/read-all` — Marks alerts as read.

## Data Backup & Reports (MongoDB Atlas + Encrypted External Storage)
Required backend environment variables (never exposed to frontend):
- `MONGODB_URI` — MongoDB Atlas connection string
- `BACKUP_STORAGE_BUCKET` — External S3 / R2 / GCS bucket separate from primary DB
- `BACKUP_ENCRYPTION_KEY` — AES-256 encryption key for at-rest backup archives
- `TZ=Asia/Kolkata` — Server timezone for `0 2 * * *` (02:00 AM IST) daily cron with distributed lock

Endpoints:
- `GET /api/admin/reports/export?type=...&startDate=...&endDate=...` — Returns sanitized rows for `.xlsx` export (excludes Aadhaar, OTPs, passwords, tokens, private KYC URLs).
- `GET /api/admin/backups` — Lists backup history (`BackupRecord[]`).
- `GET /api/admin/backups/schedule` — Returns automated 02:00 AM IST schedule status (`BackupScheduleConfig`).
- `POST /api/admin/backups/manual` — Triggers `mongodump` archive, encrypts, uploads to external storage, returns `BackupRecord`.
- `GET /api/admin/backups/:id/download` — Returns short-lived pre-signed URL (`{ signedUrl }`).
- `POST /api/admin/backups/:id/restore` — Requires `{ confirmationPhrase: 'RESTORE' }`, creates pre-restore safety snapshot, restores DB, logs to audit log.
- `GET /api/admin/backups/audit-logs` — Lists `BackupAuditLog[]`.

