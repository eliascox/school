# Design Spec: Admin-Approved SMS-Only PIN Set / Reset, Persistent Cloud Gateway & Vercel + Firebase Hosting Bridge

**Date:** 2026-12-04  
**Scope:** `apps/web` (Next.js 16 on Vercel & Static Export on Firebase Hosting `bhsedu-e0906.web.app`), `firestore.rules` (via `firestore-rules-author`), `apps/web/server.js`, and optional static-IP relay (`deploy/sms-relay-worker.js`).  
**Status:** Ready for User Approval (`brainstorming` Gate)

---

## 1. Intent & User Outcome
1. **Admin-Controlled Registration + SMS-Only PIN Setup/Reset:** Only individuals explicitly added by the Admin (with an active status and registered mobile number in Teachers/Staff management, plus Admin's own recovery number) can set their PIN for the first time or reset a forgotten password via **real SMS OTP** sent to their registered mobile number. Unlisted phone numbers or inactive accounts are strictly blocked.
2. **Zero Auto-PIN / Zero Demo OTP Fallback:** The system must NEVER auto-generate or display a PIN/OTP on screen (`demoOtp` / `demo_mode` OTP recovery completely disabled). If no live SMS Gateway is configured or delivery fails, recovery fails closed with an error instructing the Admin to configure a real SMS Gateway.
3. **Permanent Cloud-Persisted SMS Gateway API:** Once Admin saves SMS Gateway credentials (`provider`, `apiKey`, `senderId`, `brandName`, `customApiUrl`, optional `outboundProxyUrl`), they persist permanently in **Admin-only Cloud Firestore (`sms_gateway/config`)** plus optional Vercel server environment backup — never erased on logout, browser switch, or cache clear.
4. **Vercel Backend + Firebase Hosting Connection & Static-IP Readiness:**
   - Static Firebase Hosting (`bhsedu-e0906.web.app` / `bhsedu-e0906.firebaseapp.com`) connects cleanly to the configured Vercel backend API origin (`NEXT_PUBLIC_API_BACKEND_URL` or Admin-configured allowlisted HTTPS Vercel URL) with explicit CORS headers.
   - Because free Vercel serverless functions use rotating outbound AWS IPs, the system includes a live Outbound IP inspector and optional static-IP HTTPS relay forwarding (`SMS_OUTBOUND_PROXY_URL` + deployable `deploy/sms-relay-worker.js`) so IP-whitelisted BD SMS gateways work reliably when needed.

---

## 2. Settled Builder Decisions (Answering All Architecture Details)
- **Admin Auth & Cross-Device Teacher Flow:**
  - Admin accounts continue signing in with Firebase Auth (`email + password`), and when `FIREBASE_SERVICE_ACCOUNT_JSON` (or `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`) is configured in Vercel Env, the server reads Cloud Firestore `sms_gateway/config` & `teachers` directly via Node built-in `crypto` RS256 OAuth2 REST calls (zero `firebase-admin` dependency bloat).
  - Admin SMS OTP recovery (`DESIGNATED_FIREBASE_ADMIN_UID` or Admin UID configured in `sms_gateway/config`) resets the Firebase Auth password via Identity Toolkit REST API and returns the Admin email hint to `/login` when Service Account is active; if Service Account is absent on Vercel, UI falls back cleanly to Firebase Email reset link for Admin rather than silently writing ineffective local-only passwords.
  - Added/enabled Teachers (`teachers/{id}` in Firestore) log in cleanly across any brand-new or cleared device via `POST /api/auth/teacher-login` (which verifies PBKDF2 passwordHash server-side via Firestore and mints a scoped Firebase custom auth token or verified teacher session).
- **OTP & Auto-PIN Policy:**
  - Server generates cryptographic **6-digit numeric OTP** (`randomInt(100000, 1000000)`) with 5-minute expiry, per-IP and per-phone rate limiting, and max 5 verification attempts.
  - Password/PIN setting in Teacher/Admin OTP flow accepts either a 4+ digit numeric PIN (for teachers) or 6+ char password (for admin) chosen by the user after verifying the SMS OTP—never generated automatically by the system.
  - `demo_mode` is completely rejected for OTP/password setup & reset, and all `demoOtp` props/UI banners are removed from `TeacherOtpResetModal.tsx` and `teacherAuthService.ts`.
- **Host Allowlist & Token Safety:**
  - Cross-origin API calls from Firebase Hosting (`bhsedu-e0906.web.app` / `bhsedu-e0906.firebaseapp.com`) ONLY send Firebase Bearer tokens to same-origin `/api/*`, `NEXT_PUBLIC_API_BACKEND_URL`, or explicit Admin-configured `settings.apiBackendUrl` restricted strictly to `https://` URLs matching `NEXT_PUBLIC_API_BACKEND_URL` or allowlisted origin list configured in env/constants (`https://*.vercel.app` is NOT blindly trusted for sending Bearer tokens unless explicitly configured via `NEXT_PUBLIC_API_BACKEND_URL` or `allowedApiHost` prefix check).
  - *Builder refinement on `apiOrigin.ts` & CORS:* `vercel.json` / Next API route CORS allows `https://bhsedu-e0906.web.app`, `https://bhsedu-e0906.firebaseapp.com`, `NEXT_PUBLIC_APP_URL`, and `http://localhost:*`. Client `apiBackendUrl` validation in `apiOrigin.ts` and `firestore.rules` permits `https://` URLs up to 200 chars, while Bearer auth headers are only attached when targeting same-origin OR the configured `NEXT_PUBLIC_API_BACKEND_URL` / explicitly trusted backend host saved by Admin.
- **Static-IP Outbound Relay Wire Contract:**
  - `SMS_OUTBOUND_PROXY_URL` / `outboundProxyUrl` forwards requests as `POST <relayUrl>` with JSON `{ targetUrl, method: "GET" }` and `x-relay-secret: <secret>` header, expecting HTTP response `{ ok, status, text }` (or plain upstream response text), guarded by SSRF checks blocking private/loopback IPs. A ready-to-run `deploy/sms-relay-worker.js` script matching this exact protocol is included.

---

## 3. Core Flows

### Flow A: Admin Configures Persistent SMS Gateway & Adds Allowed Persons
1. Admin signs in -> opens `/dashboard/settings` (SMS Tab) or `/dashboard/sms`.
2. Admin selects live provider (`bulksmsdhaka`, `bulksmsbd`, `greenweb`, or `custom_api`), enters `apiKey`, `senderId`, `brandName`, optional `outboundProxyUrl` / `apiBackendUrl`, and saves.
3. App persists config immediately to:
   - **Cloud Firestore `sms_gateway/config`** (`isAdmin()` only in `firestore.rules`),
   - **Local browser cache** (so active Admin browser works seamlessly), and displays Vercel Env / Connection diagnostics (`Current Outbound IP`, `Firestore Cloud Sync: Active`, `Vercel Env Ready`).
4. Admin adds teachers/staff in HR/Teachers (`/dashboard/hr` or Teacher directory) with active phone numbers; records sync cleanly to Cloud Firestore `teachers/{id}`.

### Flow B: Registered Person Sets First-Time PIN or Resets Forgotten Password (SMS-Only)
1. On `/login/`, clicking **"নতুন পিন সেট / পাসওয়ার্ড ভুলে গেছেন?"** opens `TeacherOtpResetModal`.
2. User enters their registered 11-digit mobile number -> submits `POST <apiOrigin>/api/auth/otp-reset` (`action: 'request'`).
3. Server verifies:
   - Phone belongs to an Admin-added active person (in Cloud Firestore `teachers` or registered Admin phone),
   - Live SMS Gateway credentials exist (Firestore `sms_gateway/config` via Service Account, Vercel ENV, or local `server.js` secure vault),
   - Gateway is NOT `'demo_mode'`.
4. Server dispatches real 6-digit SMS OTP via configured gateway (using `SMS_OUTBOUND_PROXY_URL` if set), returns an HMAC-sealed `challengeToken` (zero plaintext OTP ever returned to client).
5. User checks phone SMS inbox, enters OTP + chooses new PIN/password -> submits `POST <apiOrigin>/api/auth/otp-reset` (`action: 'verify_reset'`).
6. Server verifies OTP & attempt limit -> hashes new PIN/password with PBKDF2 / updates Firebase Auth -> returns success; user logs in immediately on `/login/` across any device.

---

## 4. Files to Create / Modify
- `firestore.rules` (via mandatory `firestore-rules-author` subagent): add Admin-only `sms_gateway/{docId}` & `otp_challenges/{docId}` (deny all client access, server Service Account only!) + `apiBackendUrl` in `isValidSchoolSettings`.
- `apps/web/src/lib/apiOrigin.ts` (new): safe cross-origin backend resolver for Firebase Hosting <-> Vercel.
- `apps/web/src/lib/firebaseServerAdmin.ts` (new): pure Node `node:crypto` Google Service Account RS256 OAuth2 + Firestore REST + Identity Toolkit REST client.
- `apps/web/src/lib/smsGatewayServer.ts` (new): server-side config loader, SSRF-safe relay forwarder, outbound IP checker, sealed HMAC OTP engine.
- `apps/web/src/app/api/auth/otp-reset/route.ts` (new): logged-out SMS-only OTP request & verify/reset endpoint (`POST`, `OPTIONS`).
- `apps/web/src/app/api/auth/teacher-login/route.ts` (new): cross-device teacher login endpoint verifying PBKDF2 hash from Firestore (`POST`, `OPTIONS`).
- `apps/web/src/app/api/sms-gateway/route.ts` (new): Admin-authenticated config sync status & live outbound IP check (`GET`, `POST`, `OPTIONS`).
- `apps/web/src/app/api/sms-proxy/route.ts` & `apps/web/server.js`: CORS preflight + relay support + route parity.
- `apps/web/src/services/smsService.ts`, `firebaseSyncService.ts`, `teacherAuthService.ts`, `settingsService.ts`.
- `apps/web/src/components/TeacherOtpResetModal.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/components/settings/AcademicAndSmsTabs.tsx`, `apps/web/src/app/dashboard/sms/page.tsx`.
- `deploy/sms-relay-worker.js` (new): minimal static-IP HTTPS relay helper script matching our wire contract.
- Tests (`apps/web/test/`): Vitest unit tests covering every module, zero-demo-PIN assertions, SSRF/CORS safety, cross-device auth, and OTP lockouts.
