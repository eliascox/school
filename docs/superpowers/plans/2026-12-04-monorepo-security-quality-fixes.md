# Monorepo Security Hardening, Quality & Git Hygiene Fix Plan (Phase 2)

> **For agentic workers:** Implementing via strict Superpowers TDD (`RED -> Verify FAIL -> minimal GREEN -> Verify PASS -> Commit`) grounded in Context7 official NestJS & Firebase documentation.

**Goal:** Resolve all P0 security vulnerabilities, P1 ESLint/Git hygiene errors, and P2 React hook/UI bugs discovered during Phase 1 across `storage.rules`, `apps/web` Web API routes + `server.js`, `apps/api` NestJS backend, and `apps/desktop` SQLite tracking.

**Architecture & Workgroups:**
1. **Workgroup 1 (`storage.rules` + `.gitignore` + `offline_sync.db*` untracking):**
   - Harden `storage.rules` `/public_applications/{appId}/{fileName}` with strict `appId` format (`^APP-[A-Za-z0-9_-]{4,64}$`), strict safe filename & image MIME (`image/(jpeg|jpg|png|webp)`, dropping SVG/GIF surface on anonymous upload, `< 2MB`), and commit aligned `isEmailVerifiedWhenPresent()`, `isAuthenticated()`, designated admin UID, and `isStaff()` helpers.
   - Untrack binary SQLite files (`apps/desktop/offline_sync.db`, `offline_sync.db-shm`, `offline_sync.db-wal`) via `git rm --cached` and add `*.db`, `*.db-wal`, `*.db-shm`, `.keys/`, and `cloud_vault_backups/` to `.gitignore`.
2. **Workgroup 2 (Web API Routes & `server.js` Security Hardening — TDD):**
   - Create pure testable server security module `apps/web/src/lib/webApiSecurity.ts` (+ CJS mirror in `apps/web/server.js`) providing:
     - `timingSafeEqualString(a, b)` via `node:crypto` SHA-256 digest comparison.
     - `authenticateBiometricRequest(req)` — fail-closed unless `ZKTECO_PUSH_TOKEN` matches (`503` if unconfigured) OR `GET` bears verified Firebase Staff/Admin ID token; `?clear=1` strictly requires Admin/Staff auth or device token.
     - `validateCallbackOrigin(origin, fallbackOrigin)` — allowlists only explicit trusted origins (no arbitrary `startsWith('http')` open redirect).
     - `authorizePaymentVerify(...)` & fail-closed `PAYMENT_GATEWAY_SECRET` enforcement (zero hardcoded `'sms-local-gateway-verify-2026'` literal fallback). Plus real SSLCommerz Order Validation check when live credentials exist instead of falling through to sandbox!
     - `authorizeSmsProxyRequest(...)` — disables unauthenticated HTTP `GET`, forbids injecting server-managed gateway API keys (`BULKSMSBD_API_KEY` / `BULKSMSDHAKA_API_KEY`) unless caller passes verified Firebase Staff/Admin ID token or valid `SMS_PROXY_SECRET` (`timingSafeEqual`).
     - Update `paymentGatewayService.ts`, `smsService.ts`, and `QrAndBiometricAttendancePanel.tsx` to automatically send the current Firebase user's ID token (`Authorization: Bearer <idToken>`) when signed in.
3. **Workgroup 3 (`apps/api` NestJS P0 Security Hardening — TDD):**
   - Create `apps/api/src/auth/jwt-secret.util.ts` removing `'super-secret'` fallback across `auth.module.ts` & `jwt.strategy.ts` (requires explicit `JWT_SECRET` in non-test environments and uses ephemeral CSPRNG secret only under `NODE_ENV === 'test'` if `JWT_SECRET` wasn't passed in unit specs).
   - Add `AuthGuard('jwt')`, `RolesGuard`, `@Roles(...)`, and strict `tenantId` ownership checks to `BackupController`, `SyncController`, `HrController`, `FinanceController`, `CommunicationController`, and `AcademicController` (fixing Cross-Tenant IDOR in `AcademicService.createSection` & `findSectionsByClass`, plus tenant verification in `BackupService` & `SyncService`).
   - Protect `SchoolsController.getSchoolStatus` & `LicenseController.heartbeat` against cross-tenant enumeration while keeping Desktop client hardware-fingerprint flow operational (bind status/heartbeat validation to `deviceFingerprint` / strip sensitive `signedToken` unless matching registered device or Super Admin).
   - Fix `HrService`: hash passwords with `bcrypt` (`12` rounds), generate random initial password via `crypto.randomBytes`, and strip `passwordHash` from ALL returned Prisma objects (`createStaff`, `findAllStaff`, `processPayroll`).
   - Add global `StrictBodySanitizationPipe` (`apps/api/src/common/pipes/strict-body-sanitization.pipe.ts`) in `apps/api/src/main.ts` blocking prototype pollution keys (`__proto__`, `constructor`, `prototype`), trimming oversized inputs, and rejecting invalid JSON payloads.
4. **Workgroup 4 (P1 `apps/api` ESLint `0` Errors & P2 `apps/web` Fixes):**
   - Resolve all `407` ESLint errors in `apps/api` (`prettier/prettier` + explicit typed `AuthenticatedRequest` interface so zero `no-unsafe-*` / `no-unused-vars` errors remain).
   - Fix P2 bug in `apps/web/src/app/dashboard/academic/attendance/page.tsx:209` (`allAbsenteesList` memo dependency on `students`) and clean highest-impact `react-hooks/set-state-in-effect` warnings without breaking runtime behavior.
5. **Phase 3 (Full Verification):**
   - Run all test suites (`apps/web` Vitest, `apps/api` Jest, `packages/crypto-utils`), `tsc --noEmit` across all TS workspaces, ESLint across `apps/web` & `apps/api`, `prisma validate`, `nest build`, `node scripts/build.mjs`, rebuild `BHS APP`, and re-verify live UI at Desktop `1440x900` & Mobile `390x844`.
