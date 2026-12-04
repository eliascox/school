# Admin-Approved SMS-Only PIN Reset, Permanent Cloud Gateway & Vercel + Firebase Bridge Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans and superpowers:test-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist SMS Gateway configuration permanently in Admin-only Cloud Firestore + Vercel env, bridge Firebase Hosting (`bhsedu-e0906.web.app`) cleanly to the Vercel `/api/*` backend with CORS & optional static-IP relay, and enforce strict SMS-only 6-digit OTP PIN/password setup & reset strictly for Admin-pre-entered Teachers and Admin (zero auto-PIN / zero `demoOtp`).

**Architecture:**
- `firestore.rules` (authored via `firestore-rules-author`) locks `sms_gateway/{docId}` to `isAdmin()` only, locks `otp_challenges/{docId}` to `false` (server Service Account only), and permits an optional HTTPS `apiBackendUrl` in `settings/general`.
- Server-side Next.js API routes (`/api/auth/otp-reset`, `/api/auth/teacher-login`, `/api/sms-gateway`, `/api/sms-proxy`) plus local `server.js` parity use pure Node `node:crypto` Google Service Account RS256 OAuth2 REST calls (zero `firebase-admin` bundle bloat) to verify pre-entered teachers/admin in Firestore, dispatch live SMS OTPs (optionally via static-IP relay `SMS_OUTBOUND_PROXY_URL`), seal OTP challenges with HMAC-SHA256 + attempt lockouts, and update teacher PBKDF2 hashes / Admin Firebase Auth passwords.
- Client services (`apiOrigin.ts`, `smsService.ts`, `firebaseSyncService.ts`, `teacherAuthService.ts`) and UI (`TeacherOtpResetModal.tsx`, `login/page.tsx`, `AcademicAndSmsTabs.tsx`, `dashboard/sms/page.tsx`) remove all `demoOtp` / auto-PIN paths and add live Outbound IP + Cloud Persistence status diagnostics.

**Tech Stack:** Next.js 16 (App Router + Static Export), React 19, TypeScript, Firebase 13 Modular SDK, Node `node:crypto`, Vitest 5.

**Spec:** [2026-12-04-vercel-firebase-sms-otp-design.md](file:///C:/Users/QC/.gemini/antigravity/scratch/school-management-system/docs/superpowers/specs/2026-12-04-vercel-firebase-sms-otp-design.md)

## Global Constraints
- Never expose or auto-fill `demoOtp` or allow `demo_mode` in OTP / password recovery (`sendOTP`, `sendAdminResetOTP`, `sendTeacherResetOTP`, `TeacherOtpResetModal.tsx`).
- Only pre-entered, active Teachers (in Admin's teacher list / Firestore `teachers`) and Admin's registered recovery phone can request or complete SMS OTP reset.
- Never store plaintext SMS API keys inside public-read `settings/general` or `landing_page/published` Firestore docs.
- Never attach Firebase Bearer ID tokens to unvalidated/arbitrary external hosts (`apiOrigin.ts` restricts cross-origin backend calls strictly to configured `NEXT_PUBLIC_API_BACKEND_URL`, explicit HTTPS `settings.apiBackendUrl`, or same-origin).
- Always build `apps/web` using `node scripts/build.mjs` inside `apps/web` (never raw `next build`).

## Review Focus
- Unlisted or inactive teacher phone attempts SMS OTP reset -> must be rejected cleanly with zero SMS dispatched.
- `demo_mode` active or missing SMS API key during password reset -> must fail closed with error, never return or display an OTP/PIN.
- Cross-origin request from `https://bhsedu-e0906.web.app` to Vercel `/api/*` -> `OPTIONS` preflight & CORS headers allow `bhsedu-e0906.web.app` while rejecting untrusted third-party origins.
- Tampered, expired (>5 min), mismatched-phone, or >5-attempt OTP challenge token -> rejected cleanly without changing any password.
- Private/loopback `outboundProxyUrl` (SSRF attempt like `http://127.0.0.1` or `http://169.254.169.254`) -> blocked strictly before outbound fetch.

---

### Task 1: Firestore Security Rules (`firestore-rules-author`)
**Files:**
- Modify: `firestore.rules` (delegated exclusively to `firestore-rules-author`)
- Test: `apps/web/test/smsGatewayPersistence.test.ts` (assert rules contain `match /sms_gateway/{docId}`, `match /otp_challenges/{docId}`, and `apiBackendUrl` validation)

- [ ] Delegate `firestore.rules` update to `firestore-rules-author` subagent.
- [ ] Verify rules structure in unit test.

---

### Task 2: Cross-Origin API Resolver (`apiOrigin.ts`) & CORS Helpers (`webApiSecurity.ts`)
**Files:**
- Create: `apps/web/src/lib/apiOrigin.ts`
- Modify: `apps/web/src/lib/webApiSecurity.ts` (add `buildCorsHeaders(origin)` allowlisting `bhsedu-e0906.web.app`, `bhsedu-e0906.firebaseapp.com`, `NEXT_PUBLIC_APP_URL`, `localhost`)
- Test: `apps/web/test/apiOriginAndCors.test.ts`

- [ ] Write failing unit tests for `resolveApiBaseUrl`, `buildApiUrl`, `isTrustedApiBackendUrl`, and `buildCorsHeaders`.
- [ ] Run Vitest -> confirm RED.
- [ ] Implement `apiOrigin.ts` and `buildCorsHeaders` in `webApiSecurity.ts`.
- [ ] Run Vitest -> confirm GREEN.

---

### Task 3: Server Firebase Admin REST Helper & SMS OTP / Relay Engine
**Files:**
- Create: `apps/web/src/lib/firebaseServerAdmin.ts` (RS256 JWT Service Account OAuth2 token, Firestore REST doc/collection read/write, Identity Toolkit `accounts:update` password reset, PBKDF2 password hashing/verification matching `teacherAuthService`)
- Create: `apps/web/src/lib/smsGatewayServer.ts` (config priority Firestore -> Env -> local vault, SSRF-safe `outboundProxyUrl` relay forwarder, live outbound IP inspector, cryptographic 6-digit OTP generator + HMAC-SHA256 sealed challenge + per-IP/phone rate limit & Firestore/memory attempt cap)
- Create: `deploy/sms-relay-worker.js` (minimal static-IP HTTPS relay script matching `{ targetUrl, method }` + `x-relay-secret`)
- Test: `apps/web/test/smsOtpServerEngine.test.ts`

- [ ] Write failing unit tests covering:
  - Strict rejection of `demo_mode` / missing gateway config (zero auto-PIN)
  - 6-digit OTP sealed HMAC challenge generation/verification, tamper rejection, expiry rejection, phone mismatch rejection, 5-attempt lockout
  - SSRF block on private/loopback `outboundProxyUrl` and valid relay forwarding
  - PBKDF2 hash compatibility with client `teacherAuthService`
  - Pre-entered active teacher & admin phone enforcement (rejects unknown / inactive phones)
- [ ] Run Vitest -> confirm RED.
- [ ] Implement `firebaseServerAdmin.ts`, `smsGatewayServer.ts`, and `deploy/sms-relay-worker.js`.
- [ ] Run Vitest -> confirm GREEN.

---

### Task 4: Vercel API Routes & Local `server.js` Parity
**Files:**
- Create: `apps/web/src/app/api/auth/otp-reset/route.ts` (`POST` `request` + `verify_reset`, `GET` status/readiness without secrets, `OPTIONS` CORS)
- Create: `apps/web/src/app/api/auth/teacher-login/route.ts` (`POST` cross-device PBKDF2 verification against Firestore `teachers`, `OPTIONS` CORS)
- Create: `apps/web/src/app/api/sms-gateway/route.ts` (Admin-authenticated `GET` status + live outbound IP, `POST` save to server/Firestore + test relay, `OPTIONS` CORS)
- Modify: `apps/web/src/app/api/sms-proxy/route.ts` (add CORS `OPTIONS` + headers, `outboundProxyUrl` relay forwarding)
- Modify: `apps/web/server.js` (CORS allowlist + `/api/sms-gateway`, `/api/auth/otp-reset`, `/api/auth/teacher-login` parity & local `.sms-gateway-vault.json` gitignored persistence)
- Modify: `.gitignore` (ignore `.sms-gateway-vault.json`)
- Modify: `apps/web/.env.example` (document `NEXT_PUBLIC_API_BACKEND_URL`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `OTP_SIGNING_SECRET`, `SMS_OUTBOUND_PROXY_URL`, `SMS_OUTBOUND_PROXY_SECRET`, `ADMIN_RECOVERY_PHONE`)
- Test: `apps/web/test/webApiSecurity.test.ts` & `apps/web/test/smsOtpRoutes.test.ts`

- [ ] Write failing route tests -> confirm RED.
- [ ] Implement routes + `server.js` parity -> confirm GREEN.

---

### Task 5: Client Services (`smsService`, `firebaseSyncService`, `teacherAuthService`, `settingsService`)
**Files:**
- Modify: `apps/web/src/services/settingsService.ts` (add optional `apiBackendUrl?: string`)
- Modify: `apps/web/src/services/smsService.ts` (use `buildApiUrl('/api/sms-proxy')`, persist/pull Admin-only Cloud Firestore `sms_gateway/config` on save/sync, store optional `outboundProxyUrl`, block `demo_mode` in `sendOTP`, never generate fake OTP when unconfigured)
- Modify: `apps/web/src/services/firebaseSyncService.ts` (pull/push `sms_gateway/config` automatically for Admin sessions, include `apiBackendUrl` in `ALLOWED_SETTINGS_KEYS`)
- Modify: `apps/web/src/services/teacherAuthService.ts` (route `sendAdminResetOTP` / `verifyAdminResetOTP` / `resetAdminPasswordWithOTP` and `sendTeacherResetOTP` / `verifyTeacherResetOTP` / `resetTeacherPasswordWithOTP` through server `/api/auth/otp-reset` with zero `demoOtp` leakage; fallback cross-device teacher login via `/api/auth/teacher-login` when localStorage has no teacher record)
- Test: `apps/web/test/adminAndTeacherOtpRecovery.test.ts` (update & expand for zero-auto-PIN strict SMS-only enforcement + server OTP flow) & `apps/web/test/smsGatewayPersistence.test.ts`

- [ ] Update & add failing tests -> confirm RED.
- [ ] Implement service updates -> confirm GREEN.

---

### Task 6: UI Updates (`login/page.tsx`, `TeacherOtpResetModal.tsx`, `AcademicAndSmsTabs.tsx`, `dashboard/sms/page.tsx`)
**Files:**
- Modify: `apps/web/src/components/TeacherOtpResetModal.tsx` (remove `demoOtp` state & amber auto-fill box completely, 6-digit SMS OTP for both Admin & Teacher, clear "শুধুমাত্র অ্যাডমিন কর্তৃক নিবন্ধিত নম্বরে আসল SMS OTP যাবে" copy, wire `challengeToken` to `verify_reset`, optional Admin email fallback link only if server reports Service Account unconfigured)
- Modify: `apps/web/src/app/login/page.tsx` (Admin & Teacher clicking `"পাসওয়ার্ড ভুলে গেছেন? / নতুন পিন সেট"` BOTH open `TeacherOtpResetModal` in their active role mode!)
- Modify: `apps/web/src/components/settings/AcademicAndSmsTabs.tsx` & `apps/web/src/app/dashboard/sms/page.tsx` (remove `demo_mode` from password-reset-capable gateways or clearly mark disabled for OTP; add Cloud Sync Saved indicator, Vercel Backend URL input for Firebase Hosting bridge, Fixed-IP Outbound Relay URL + Secret inputs, and live **"বর্তমান সার্ভার IP চেক করুন"** button)

- [ ] Implement UI edits cleanly with accessible Bengali labels & zero `demoOtp` rendering.
- [ ] Add UI wiring assertions in `apps/web/test/smsGatewayPersistence.test.ts`.

---

### Task 7: Final Full Verification, Static Build, Signed APK & Live Audit
- [ ] Run `npx vitest run`, `npx tsc --noEmit`, `npm run lint -- --quiet`, and `$env:BUILD_STALL_TIMEOUT_MS="420000"; $env:BUILD_MAX_TIMEOUT_MS="600000"; node scripts/build.mjs` in `apps/web`.
- [ ] Rebuild signed `BHS APP` APK via `android_apk_build/build_apk.ps1`.
- [ ] Restart `node server.js` daemon and verify live `/api/auth/otp-reset`, `/api/sms-gateway`, `/login/`, and `/dashboard/settings` behavior + 0 JS console errors.
- [ ] Commit cleanly and report verified results in Bengali.
