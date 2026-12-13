# DharRide Admin Panel – Account Security & Two-Factor Authentication Architecture

This document outlines the frontend-only **Account Settings**, **Security Management**, and **Mandatory 2FA Login** architecture implemented in the DharRide React + Vite Admin Panel (`admin-panel/`).

> **Security Status:** Frontend UI, validation, two-step login flow, and backend integration contracts are complete. Actual password hashing, SMS OTP generation/delivery, session revocation, and login audit logs are **pending backend and SMS gateway integration**. No fake OTPs, fake password updates, or localStorage credential storage exist in frontend code.

---

## 1. Account Settings UI (`admin-panel/src/pages/AccountSettingsPage.tsx`)

Accessible via the **Account Settings** (`/account-settings`) sidebar item in `AdminLayout.tsx`:
- **Profile Information:** Displays and edits Admin Name, Email, Profile Avatar, and shows the Registered Mobile Number (which can only be changed through the OTP-verified modal).
- **Change Password:** Current Password, New Password, and Confirm New Password fields with visibility toggles, password strength indicator (`Weak`, `Fair`, `Good`, `Strong`), and client-side validation. Never stores passwords in `localStorage` and never fakes a password change without `POST /api/admin/auth/change-password`.
- **Two-Factor Authentication (2FA):** Displays Enabled (Mandatory) status, masked registered mobile number, SMS OTP method, and Last Security Verification placeholder. Disabling 2FA is not permitted.
- **Sessions & Login Activity:** Active Sessions card, Recent Login Activity card, and Logout From All Devices action (`POST /api/admin/auth/logout-all`) clearly marked as pending backend integration.

---

## 2. Mandatory Two-Factor Authentication (2FA) Login Flow

Implemented in `admin-panel/src/pages/LoginPage.tsx`, `AuthContext.tsx`, and `adminService.ts`:

1. **Step 1 — Password Authentication:**
   - Admin enters Email/Mobile and Password.
   - Calls `adminService.requestLoginChallenge(identifier, password)` (`POST /api/admin/auth/login-step1`).
   - Backend validates the password hash and issues a short-lived `challengeToken` while dispatching a fresh SMS OTP to the Admin's registered mobile number.
2. **Step 2 — Mandatory SMS OTP Verification:**
   - Displays masked mobile number, 6-digit OTP input, expiry countdown, attempt counter, and Resend OTP cooldown.
   - Calls `adminService.verifyLoginOtp(challengeToken, otp)` (`POST /api/admin/auth/verify-otp`).
   - **No "Remember This Device" or "Skip OTP" option** exists—every new login requires a fresh OTP.
   - Protected routes (`ProtectedAdminRoute` in `App.tsx`) remain inaccessible until `AuthContext.admin` is populated.
   - In standalone development mode (`isLiveBackend === false`), the UI explicitly identifies the flow as a **Development-Only Flow (Not Production-Secure)** and never generates or displays fake OTPs.

---

## 3. Secure Mobile Number Registration & Change Flow

- Clicking **Change** / **Update Registered Mobile Number** opens a verification modal requiring:
  1. New 10-digit Indian mobile number.
  2. Current password confirmation.
  3. Backend SMS OTP verification sent to the **new** mobile number (`POST /api/admin/auth/change-mobile/request-otp` + `verify-otp`).
- The existing registered mobile number is never replaced in frontend state before backend verification succeeds.

---

## 4. Future Backend & SMS Gateway Requirements

1. **Password Security:** Hash passwords with Argon2id or bcrypt (cost >= 12) on the backend; verify current password before updating (`POST /api/admin/auth/change-password`).
2. **OTP Generation & Storage:** Generate cryptographically random 6-digit OTPs on the backend, store only a salted hash with a 5-minute TTL, and enforce max 3–5 retry attempts before invalidating the `challengeToken`.
3. **SMS Gateway Integration:** Connect MSG91 / Twilio / AWS SNS on the backend only—never expose SMS API keys or secrets in `admin-panel/`.
4. **Rate Limiting & Lockout:** Apply IP + account rate limits on `/login-step1`, `/verify-otp`, and `/resend-otp`.
5. **Session & Audit Management:** Issue HTTP-only `Secure`, `SameSite=Strict` cookies or short-lived Bearer JWTs; store active sessions and login audit logs in MongoDB; implement `POST /api/admin/auth/logout-all`.
6. **Cookie-Based CSRF & Origin Protection (Required When HTTP-Only Cookies Are Used):**
   - Set session cookies with `HttpOnly`, `Secure` (HTTPS), and `SameSite=Strict` (or `SameSite=Lax` if required across subdomains).
   - Generate and validate cryptographically random per-session CSRF tokens on all state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) once the backend CSRF endpoint/cookie contract is active—never hardcode or simulate CSRF tokens in frontend code.
   - Enforce strict `Origin` and `Referer` header validation on the backend for all Admin Portal requests.

