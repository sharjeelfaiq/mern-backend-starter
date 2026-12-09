# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Requires Node.js 24+ and npm 10+. Copy `.env.example` to `.env` before running the API; `src/config/env.config.js` validates required variables with envalid and exits the process if any is missing or invalid. `METRICS_TOKEN` and `ERROR_TRACKING_DSN` are optional.

```bash
npm run dev              # nodemon src/app.js
npm start                # node src/app.js (connects to MongoDB before listening)
npm run lint             # eslint
npm run format:check     # prettier --check (npm run format to fix)
npm run typecheck        # tsc --noEmit -p jsconfig.json (checkJs, non-strict)
npm test                 # node scripts/run-tests.mjs
npm run test:coverage    # same under c8; fails below the line-coverage threshold in .c8rc.json
docker compose up --build  # API + MongoDB + MailDev (fake SMTP), no external accounts
```

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm audit --audit-level=high`, lint, format:check, typecheck, and test:coverage on the Node version in `.nvmrc` (24.23.0). `.github/workflows/dep-check.yml` runs weekly (and on demand) to report `npm outdated` and `npm audit`.

Tests use the built-in `node:test` runner. `scripts/run-tests.mjs` runs every `test/*.test.js` and fails if zero tests pass. `test/integration.test.js` drives the HTTP API with `mongodb-memory-server` (downloads a MongoDB binary on first run, or uses `MONGOMS_SYSTEM_BINARY`); other test files need no database and may stub repositories or models with `mock.method` or run an isolated HTTP app. `test/rateLimit.redis.test.js` runs against a real Redis only when `TEST_REDIS_URL` is set (CI starts a Redis service); otherwise those tests are skipped. Unit test files must `import "./helpers/env.js"` first, because env is parsed at import time. To run a subset, bypass the wrapper: `node --test --test-name-pattern="<pattern>" test/<file>.test.js`.

## Architecture

ESM-only Express 5 + Mongoose API. Internal imports use the `imports` map in `package.json` (`#api/*`, `#config/*`, `#lib/*`, `#middlewares/*`, `#server/*`) — use these rather than long relative paths across top-level folders.

**Startup is split so tests can reuse it.** `src/server/app.js` only creates the `express()` app and `http` server. `src/app.js` is the entrypoint: it connects to the DB, calls `applyGlobalMiddleware(app, router)` (`src/middlewares/global.middleware.js`: helmet, CORS, rate limit, cookie parser, body/query unsafe-key and HTML rejection, restricted metrics, Swagger UI, the API router, 404 and error handlers), then listens. Any startup failure (database, port in use) goes to `exitOnStartupError`, which logs and exits with code 1: the logger handles uncaught exceptions without exiting (`exitOnError: false`), so a thrown error alone would not. `test/startup.test.js` runs `src/app.js` in a child process to check this. The integration test imports the same pieces, sets `process.env` _before_ dynamically importing them (env is parsed at import time), and listens on port 0.

**Feature modules** live in `src/api/<feature>/` (auth, email, health, notification, otp, user) and layer as `routes → controller → service → repository → model`, with optional `*.dto.js` Joi schemas applied via `validateDto` (`src/middlewares/validation.middleware.js`, validates `req.body` only). `src/api/index.js` wires them: `/health` is at the root; feature routes otherwise sit under `/api/v1`. `/users` and `/notifications` are behind `verifyAccessToken`; `/auth`, `/email`, and `/otp` are public except for sign-out's token check. Global middleware also mounts `/metrics` and `/api-docs` at the root.

**Conventions to follow:**

- Browser origins come from `src/config/origins.config.js`: `allowedOrigins` (`CORS_ORIGINS`, or `FRONTEND_URL` when empty) for CORS and Socket.io, and `trustedWriteOrigins` (adds `BACKEND_URL`) for the CSRF check `rejectUntrustedWrites` in global middleware, which returns 403 for `POST`/`PUT`/`PATCH`/`DELETE` from any other `Origin`.

- Controllers and middleware wrap async handlers in `handlePromise` (`src/lib/promise.lib.js`), which logs and forwards errors to `next`. Throw `http-errors` (`createError(status, msg)`); the global error handler serializes them (stack included outside production).
- Express 5's `req.query` is read-only — validate in place, never assign to it. Global validation runs before route matching, so it does not inspect `req.params` values.
- Ownership/authorization uses `requireOwner("<param>")`, `requireOwnerOrRole("<param>", "<role>")`, and `verifyAuthRole(...)` from `src/middlewares/auth.middleware.js`. `verifyAuthRole` loads the user and checks the stored `role` (`user` or `admin`) on every request; access tokens carry no role. No API route sets `role`. `GET /users` is admin only and `GET /users/:id` is owner or admin, so user records (email, `role`) are never shown to other regular users.
- Access tokens carry `tv`, the user's `tokenVersion` when issued (`select: false` on the model; read it with `findUserForAuth`). `verifyAccessToken` loads the user on every request and returns 401 when the user is gone or the version differs. Sign-out (`revokeAccessTokens`) and password reset (`replacePasswordIfUnchanged`) raise it, ending all of the user's sessions. Tests that build an access cookie must pass `{ tv: user.tokenVersion ?? 0 }` to `generateToken`.
- JWTs have distinct purposes (access, email verification, password reset) — see `src/lib/token.lib.js`. Password reset tokens carry a `pwd` claim (`passwordFingerprint` of the stored hash) and `resetPassword` updates with `replacePasswordIfUnchanged`, so each link works once. The access token (15 minutes) goes in an HTTP-only cookie (`COOKIE_NAME`). Sign-in also creates a session (`src/api/auth/session.model.js`) and sets a refresh cookie (`REFRESH_COOKIE_NAME`, path `/api/v1/auth`, persistent only with `isRemembered`). `POST /auth/refresh` rotates it: the refresh JWT carries `sid` and `gen`, `rotateSession` compare-and-sets the generation, and reusing an older generation ends every session (except within `REFRESH_REUSE_GRACE_MS` of the rotation). Sessions carry the user's `tokenVersion`, so raising it ends them too. The signature is `generateToken(userId, purpose, claims, expiresIn)`.
- Per-route rate limits come from `src/middlewares/rateLimit.middleware.js`: `emailSendLimit(name)` (per IP and lowercased `req.body.email`), `attemptLimit(name)` (per IP), and `globalLimit()`. Give each route its own name (creating a second limiter with a name throws), so each route counts separately; the name is part of the Redis key (`rl:<name>:`). Counts live in memory, or in Redis when `REDIS_URL` is set (`src/lib/redis.lib.js` connects with top-level await at import). Route limits fail closed when Redis errors; the global limit passes. Tests call `resetRateLimits()`, and `test/integration.test.js` raises the limits through `RATE_LIMIT_*` env. `TRUST_PROXY` sets Express `trust proxy`, which decides `req.ip`.
- Email goes through `src/lib/email.lib.js`, which exposes `setTestEmailSender` so tests stub delivery; HTML templates are in `src/views/`. `sendEmail` fills `${APP_NAME}` (env, default "Express MongoDB Starter") and `${YEAR}` in every template; `test/email.lib.test.js` fails if a template keeps an unfilled `${...}` or its OTP text disagrees with `generateOtp`.
- File uploads: multer + Cloudinary (`upload.middleware.js`, `cloudinary.lib.js`). `avatarUploadParams` takes the upload folder from `req.user`, never from the request body. Global validation runs before multer parses multipart bodies, so `uploadFile` runs `rejectUnsafeKeys` (`validation.middleware.js`) on the parsed fields; any new multipart route needs the same.
- `src/lib/errorReporter.lib.js` lets a deployment register a 5xx error reporter (`setErrorReporter`); the global error handler calls it, and nothing is sent without one.
- `src/server/sockets.js` holds the Socket.io setup. `src/app.js` calls `createSocketServer(httpServer)`; connections are authenticated with `authenticateAccessToken` (shared with `verifyAccessToken`) and refused for disallowed `Origin`s. Each socket joins the room `user:<id>`. Use `emitToUser`/`disconnectUser` (no-ops when Socket.io is not running, as in most tests); `notificationService.notify` saves and pushes a notification. Tests use `socket.io-client` (`test/sockets.test.js`) and stop the server with `closeSocketServer()`.

API docs: `swagger/api.swagger.yaml` (served at `/api-docs/`) and the Postman collection; update both when changing endpoints. Operator routes (`/metrics`, `/health/details`) use `requireOperatorToken` from `src/lib/metrics.lib.js`: the `METRICS_TOKEN` bearer token rather than the access cookie (404 when it is not configured, 401 when it is wrong). Metrics return in-memory aggregate counts only.

## Known gaps (documented in README.md / SECURITY.md)

If you find one, document it in README.md and SECURITY.md, list it here, and keep the three in sync. Remove it from all three when fixed.

- **User enumeration.** `forgotPassword` (`auth.service.js`) and `emailService.send` return 404 "User not found", `otpService.send`/`verify` return 400 "A user with this email does not exist.", and `signup` returns 400 "A user with this email already exists.", so registered emails are discoverable. `emailSendLimit` counts per IP and email, so it does not slow checks across many addresses; only `globalLimit` does. Fixing it means the same response whether or not the email exists (a client-visible change).

## CodeGraph and Graphify

Use CodeGraph and Graphify as complementary tools.

- CodeGraph: Primary tool for code navigation, symbol discovery, dependency tracing, implementation, debugging, refactoring, and change impact analysis.
- Graphify: Primary tool for architectural understanding, documentation, business requirements, and cross-domain project knowledge.

1. Prefer CodeGraph for routine coding tasks.
2. Consult Graphify when broader project context is required.
3. Use both for complex tasks involving architectural or cross-component changes.
4. Avoid querying both tools for equivalent information.
5. Verify graph-derived information against actual source files before modifying code.
6. Ensure relevant indexes are current.
7. Fall back to native search and file-reading tools when graph information is incomplete.
8. Never treat graph output as a substitute for testing or source-code verification.
