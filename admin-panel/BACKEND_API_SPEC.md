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

