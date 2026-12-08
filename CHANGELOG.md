# Changelog

## Unreleased

Nothing yet.

## 2.0.0 (2026-12-08)

- **Breaking:** limited who can read user records. `GET /api/v1/users` now requires the `admin` role (others get 403). `GET /api/v1/users/{id}` returns the signed-in user's own record, or any user for an admin; other users get 403. A user's email and `role` are no longer visible to other regular users. New middleware `requireOwnerOrRole(param, role)`. **Action needed:** frontends that listed users or showed other users' profiles for regular users must change, or call these endpoints as an admin.
- Added access-token revocation. Users have a `tokenVersion` (hidden from API responses), and access tokens carry the value they were issued with (`tv`). `verifyAccessToken` now loads the user on every request and returns 401 "Your session has ended. Please sign in again." when the user was deleted or the version changed. Sign-out raises the version, so it ends every session of that user on all devices, not just the current cookie. A password reset raises it in the same update as the new password. **Action needed:** access tokens issued before this change carry no version and are rejected, so every user signs in once after the deploy. Protected routes now make one extra database read per request.
- Added per-route rate limits on top of the global limit. `POST /auth/forgot-password`, `POST /otp/send`, and `POST /email/send-verification-email` allow 5 requests per 15 minutes per IP and email; `POST /auth/signin`, `PATCH /auth/reset-password`, and `POST /otp/verify` allow 10 per 15 minutes per IP. Over the limit they return 429 with a JSON message, `RateLimit`/`RateLimit-Policy` headers, and `Retry-After`. New optional settings: `RATE_LIMIT_WINDOW_MINUTES`, `RATE_LIMIT_EMAIL_MAX`, `RATE_LIMIT_ATTEMPT_MAX`, and `TRUST_PROXY` (Express `trust proxy` hop count, default 0). Counts are kept in memory per process. **Action needed:** behind a load balancer or reverse proxy, set `TRUST_PROXY` (usually 1), or all clients share one limit.
- Renamed the repository and package to `mern-backend-starter` (was `mern-backend-starter-javascript`). Updated `package.json` (`name`, `repository`, `bugs`, `homepage`), `package-lock.json`, README links and badges, and the issue templates. GitHub redirects the old URLs.

## 1.0.0 (2026-12-08)

- Restricted credentialed CORS to trusted origins and added CSRF protection (#58, #59). New optional `CORS_ORIGINS` setting (comma-separated; defaults to `FRONTEND_URL`). Only those origins get CORS headers, and Socket.io uses the same list. `POST`, `PUT`, `PATCH`, and `DELETE` requests from any other `Origin` get 403 (`BACKEND_URL` is also trusted, for Swagger UI). Requests without `Origin` (curl, Postman, server-to-server) still work. **Action needed:** if a frontend is not at `FRONTEND_URL`, list it in `CORS_ORIGINS`.
- Fixed a flaky metrics test: it read `/metrics` before the previous response's `finish` event had recorded the 500, which failed on slow CI runners. It now polls briefly.
- Password reset links now work once (#60). A reset token carries a keyed fingerprint of the stored password hash, so after it is used, or after any other password change, it and every older link return 400. The update is a compare-and-set on the old hash, so two concurrent uses of one link cannot both succeed. Reset links sent before this change no longer work; request a new one. `updateUserPasswordByEmail` is replaced by `replacePasswordIfUnchanged`.
- Fixed user deletion being impossible: `verifyAuthRole("admin")` checked a role that access tokens never carried, so every request got 403 (#61). Users now have a `role` field (`user` by default, or `admin`), and `verifyAuthRole` reads it from the database on each request, so demotions apply immediately. No API route sets a role; the README shows how to promote a user in MongoDB. User responses now include `role`.
- Moved from Node.js 20 (end of life since April 2026) to Node.js 24 LTS: `.nvmrc` 24.23.0 (used by CI), Docker image `node:24.23-alpine`, `engines.node` `>=24.0.0`, and `@types/node` 24. README, CONTRIBUTING, CLAUDE.md, and the bug report form are updated.
- Upgraded mongoose from 8.24.12 to 9.13.2 (9.0.0 to 9.12.1 have high-severity `sanitizeFilter` and `sanitizeProjection` bypasses). Repository updates now pass `returnDocument: "after"` instead of the deprecated `new: true` (same result, no deprecation warning; also supported by mongoose 8).
- Upgraded nodemailer from 9.1.1 to 10.1.4. Its only breaking change is requiring Node.js 20 or newer; the transport settings in `src/lib/email.lib.js` need no changes.
- Upgraded bcryptjs from 2.4.3 to 3.0.3. New hashes use the `$2b$` prefix; existing `$2a$` password hashes still verify (new test), and 2.4.3 can verify `$2b$` hashes if you roll back.
- Upgraded mongodb-memory-server from 10.4.1 to 11.3.0 (dev only). The integration test now runs against MongoDB 8.2.6 by default; set `MONGOMS_SYSTEM_BINARY` to use a local `mongod`.
- Upgraded eslint from 9.39.4 to 10.13.0 (dev only). The existing flat config works unchanged.
- Updated dependencies with `npm audit fix` to clear high and critical advisories: mongoose 8.24.1 to 8.24.12 (`sanitizeFilter` bypasses, prototype pollution), ws 8.21.0 to 8.23.1 (memory exhaustion DoS), socket.io-adapter 2.5.8 to 2.5.9, and nodemon 3.1.14 to 3.1.11 to drop a vulnerable minimatch. Five moderate minimatch advisories in dev-only tooling (c8, glob) remain; fixing them needs a breaking c8 downgrade.
- Added a Code of Conduct (Contributor Covenant 2.1), bug report and feature request issue forms, and a pull request template. The README now has CI, license, and contributing badges plus Contributing and License sections, and CONTRIBUTING explains how to find work.
- Renamed the package to `mern-backend-starter-javascript` and set its `license` field to MIT to match `LICENSE` (it said ISC). Added `description`, `repository`, `bugs`, `homepage`, and `keywords`.
- Fixed `validateDto` letting requests without a parsed JSON body through to controllers, which answered 500; they now get 400 (`Validation failed: ...`). Swagger documents the 400 on sign-in.
- Fixed a latent `TypeError` in `connectDatabase`: the "already connected" and "disconnected" log messages use `colors` string getters, but `colors` was never imported.
- Removed the `sendTimeout` nodemailer option, which nodemailer does not support and ignored.
- Added an optional error reporter hook (`setErrorReporter` in `src/lib/errorReporter.lib.js`) invoked for HTTP 5xx responses, plus the optional `ERROR_TRACKING_DSN` setting passed to it. Nothing is sent unless a reporter is registered.
- Added `npm run typecheck` (`jsconfig.json`, `checkJs`, non-strict) with JSDoc signatures for the auth and user services, and a CI step.
- CI now reads the Node version from `.nvmrc` (20.19.0), caches by `package-lock.json`, and a weekly `dep-check` workflow reports outdated packages and audit results.
- Raised the coverage gate to 80% line coverage and added unit tests for the notification, OTP, and user repositories, `file`, `token`, `cookie`, `otp`, `metrics`, `database`, and `errorReporter` libs, the validation middleware, and the health and email services.
- Documented in SECURITY.md what a registered error reporter receives.
- Added a CONTRIBUTING section on pull requests and review.
- Added restricted in-process request and error metrics with operator access documentation.
- Expanded tests for notification service behavior, OTP verification, user controllers, global request validation, and metrics.
- Added contributor setup and verification guidance.
- Corrected the API description, security notes, Swagger operations, and Postman examples to match current routes and validation.
