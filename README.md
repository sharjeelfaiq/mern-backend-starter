# Express MongoDB Starter

[![CI](https://github.com/sharjeelfaiq/express-mongodb-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/sharjeelfaiq/express-mongodb-starter/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

Express 5 and MongoDB starter API with cookie based JWT authentication, email verification, password recovery, notifications, Cloudinary avatar uploads, and Swagger UI.

## Setup

Use Node.js 24 or later (`.nvmrc` pins 24.23.0, which CI uses and the Docker image matches) and npm 10 or later. Copy `.env.example` to `.env`, set MongoDB, SMTP, Cloudinary, a strong JWT secret, and `APP_NAME` (your product name in emails), then run:

```bash
npm ci
npm start
```

The server connects to MongoDB before listening. API routes are under `/api/v1`; health is at `/health` and Swagger UI at `/api-docs/`.

### Operator metrics

Set `METRICS_TOKEN` in `.env` to a strong random value to enable `GET /metrics` when running the API directly. Docker Compose loads `.env.example` for the API service and leaves metrics disabled unless its environment is overridden. The endpoint returns in-process request counts and total durations grouped by HTTP method, route template, and status, plus 4xx and 5xx totals. It requires an `Authorization: Bearer <METRICS_TOKEN>` header; without a configured token it returns 404, and without the correct token it returns 401. `GET /health/details` (database status, memory, URLs, and which services are configured) uses the same token and answers the same way; a signed-in user cannot read it. For example:

```bash
curl -H "Authorization: Bearer $METRICS_TOKEN" http://localhost:8000/metrics
```

Keep the token private and use HTTPS or a trusted private network. Counters reset when the process restarts and are per process; combine them externally if running multiple instances. The response contains no raw URLs, request bodies, or tokens.

### Error reporting

Server errors (HTTP 5xx) are logged and can also be forwarded to an error-tracking service. The API ships no vendor SDK: register a reporter with `setErrorReporter(fn)` from `src/lib/errorReporter.lib.js` (for example in `src/app.js`, wrapping Sentry) and it receives the error plus `{ status, method, path, dsn }` for every 5xx response. `dsn` is the optional `ERROR_TRACKING_DSN` setting, empty when unset. Without a registered reporter nothing is sent anywhere. A reporter that throws is logged and never changes the response. 4xx errors are not reported.

### Browser origins (CORS and CSRF)

Set `CORS_ORIGINS` to the comma-separated browser origins of your frontends, for example `https://app.example.com,https://admin.example.com`. When it is empty, only `FRONTEND_URL` is allowed. Each entry must be an `http` or `https` URL; anything else stops the API at startup.

- **CORS:** only listed origins get CORS headers with credentials, so other sites cannot read API responses with a signed-in user's cookie. Socket.io uses the same list.
- **CSRF:** `POST`, `PUT`, `PATCH`, and `DELETE` requests whose `Origin` header is not a listed origin or `BACKEND_URL` (so Swagger UI keeps working) get `403 Cross-site request blocked`. Requests without an `Origin` header, such as curl, Postman, and server-to-server calls, are allowed unless the browser marks them `Sec-Fetch-Site: cross-site`.

### Rate limits

Every request that reaches the global limiter counts toward 100 requests per 15 minutes per IP (`RATE_LIMIT_GLOBAL_MAX`). Six routes also have their own, stricter limits:

| Routes                                                                                | Default limit                                | Counted per               |
| ------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------- |
| `POST /auth/forgot-password`, `POST /otp/send`, `POST /email/send-verification-email` | 5 per 15 minutes (`RATE_LIMIT_EMAIL_MAX`)    | IP and email (lowercased) |
| `POST /auth/signin`, `PATCH /auth/reset-password`, `POST /otp/verify`                 | 10 per 15 minutes (`RATE_LIMIT_ATTEMPT_MAX`) | IP                        |

Each route counts on its own, and `RATE_LIMIT_WINDOW_MINUTES` sets the window for all six. Over the limit, the API answers 429 with a JSON `message`, `RateLimit` and `RateLimit-Policy` headers, and `Retry-After`.

- **Counts are kept in memory by default.** They reset when the process restarts, and each instance counts on its own. If you run more than one instance, set `REDIS_URL` (for example `redis://localhost:6379`). Then every instance keeps its counts in Redis, under keys that start with `rl:`, so a client gets the same limit whichever instance answers.
- **With Redis, startup waits for it.** If Redis cannot be reached after a few tries, the API logs "Could not connect to Redis (REDIS_URL)" and exits with code 1. If Redis goes down later, the routes in the table answer 500 instead of skipping their limit, and the global limit lets requests through, so the rest of the API keeps working.
- **Behind a proxy, set `TRUST_PROXY`** to the number of proxies in front of the API (usually 1). With the default 0, the API ignores `X-Forwarded-For`, so a client cannot fake its IP, but every client behind a proxy shares one IP and one limit. Never set it higher than the real number of proxies: clients could then pick their own IP.

### Docker (no external accounts)

```bash
docker compose up --build
curl http://localhost:8000/health
```

This starts the API, MongoDB, and [MailDev](https://github.com/maildev/maildev), a fake SMTP server. Verification and password reset emails appear in the MailDev inbox at http://localhost:1080. Settings come from `.env.example`; Cloudinary values are placeholders, so avatar uploads need real credentials.

## Checks

```bash
npm run lint
npm run format:check
npm run typecheck       # tsc checkJs over src/ using jsconfig.json (non-strict; JSDoc on the auth and user services)
npm test
npm run test:coverage   # runs the tests under c8 and fails below 80% line coverage (.c8rc.json)
```

Tests use `mongodb-memory-server` and may download a MongoDB binary on the first run. If the download is unavailable, set `MONGOMS_SYSTEM_BINARY` to the path of a compatible local `mongod` executable before running tests. They set their own test environment, use port 0, and stub email delivery. The test command fails if no test succeeds. Every test file except `test/integration.test.js` is a unit test that mocks repositories, models, or the database connection and needs no database; `test/integration.test.js` exercises the HTTP API against an in-memory MongoDB. CI runs `npm ci`, `npm audit --audit-level=high`, lint, format check, typecheck, and the tests with the coverage gate on the Node version in `.nvmrc`. A separate weekly workflow (`.github/workflows/dep-check.yml`, also runnable manually) writes `npm outdated` and `npm audit` summaries to the job log and fails when a high-severity advisory is found.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow and [CHANGELOG.md](CHANGELOG.md) for changes in this checkout.

## Contributing

Contributions are welcome. Issues labeled [good first issue](https://github.com/sharjeelfaiq/express-mongodb-starter/labels/good%20first%20issue) and [help wanted](https://github.com/sharjeelfaiq/express-mongodb-starter/labels/help%20wanted) are good places to start. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)

## Authentication and profile behavior

With the default settings in `.env.example`, sign-in sets two HTTP-only cookies:

- `access_token` lasts 15 minutes (`JWT_SHORT_EXPIRY`, `COOKIE_SHORT_EXPIRY`). Protected routes and Socket.io read it.
- `refresh_token` is sent only to `/api/v1/auth` routes. With `isRemembered: true` it lasts 7 days; otherwise the browser deletes it when it closes. Either way, a sign-in lasts at most 7 days (`COOKIE_LONG_EXPIRY`); refreshing does not extend it.

When a request returns 401, the frontend calls `POST /api/v1/auth/refresh` (with `credentials: "include"`) and retries once. A 200 sets new cookies. A 401 means the user must sign in again. Each refresh token works once: every refresh replaces it. If a used refresh token is sent again, someone may have copied it, so the API ends every session of that user. Two requests that send the same token within 10 seconds (for example, two tabs) both succeed. Sessions are stored in the `sessions` collection, and MongoDB deletes each one when it expires.

Access, verification, password reset, and refresh JWTs have separate purposes. Tokens issued without the current purpose claim are rejected and must be reissued. A password reset link works once: it is tied to the password at the time it was sent, so using it, or any other password change, makes it and every older link return 400.

Signing out ends every session of that user, on all devices: each user has a `tokenVersion`, access tokens and sessions carry the value they were issued with, and protected routes and refresh load the user on each request and reject a token whose version no longer matches (401 "Your session has ended. Please sign in again."). Sign-out and a password reset raise the version. Sign-out works with only the refresh cookie, so an expired access token does not block it. Deleting a user also ends their sessions. Access tokens issued before this change carry no version, so every user signs in once after upgrading.

`GET /api/v1/users` requires `admin`. `GET /api/v1/users/{id}` returns the signed-in user's own record, or any user for an admin; other users get 403. So a user's email and `role` are only shown to that user and to admins. `PATCH /api/v1/users/{id}` requires the signed-in user to own the ID. It accepts `firstName`, `lastName`, `username`, and an uploaded `avatar` (JPEG, PNG, or WebP, up to 5 MB; otherwise 400, or 413 when too large). Cloudinary stores the avatar in the signed-in user's folder (`users/<id>/avatar`), and a new upload replaces the old one. Protected fields such as `password`, `email`, and `isEmailVerified` are rejected. User list, detail, and update responses exclude password hashes. Notification listing requires ownership of `{userId}`; marking a notification read only succeeds for its owner.

Users have a `role` of `user` (the default) or `admin`. `DELETE /api/v1/users/{id}` requires `admin`. The role is read from the database on each request, so promoting or demoting a user takes effect immediately, even for access tokens issued earlier. No API route can set a role: signup and profile updates reject a `role` field with 400. To make an admin, update the user in MongoDB, for example with `mongosh`:

```js
db.users.updateOne({ email: "admin@example.com" }, { $set: { role: "admin" } });
```

OTP verification checks expiry immediately and atomically consumes a matching OTP. A code can be used once. Failed signup mail delivery removes the newly created user; failed OTP mail delivery removes the newly created OTP.

### Real-time notifications (Socket.io)

Socket.io runs on the same port as the API. Only signed-in users can connect: the browser sends the `access_token` cookie, and the server runs the same checks as protected routes, so a revoked session is refused. The cookie is checked only when the socket connects, so an open socket stays open after the access token expires. To reconnect after that, call `POST /api/v1/auth/refresh` first. A browser page from an origin outside `CORS_ORIGINS` (or `FRONTEND_URL`) is refused too. Each socket joins a private room for its user.

To send a user a notification, call `notificationService.notify(userId, message)` from your code. It saves the notification and sends a `notification` event to that user's open sockets. Sign-out and a password reset close the user's open sockets.

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:8000", { withCredentials: true });
socket.on("notification", (notification) => console.log(notification.message));
socket.on("connect_error", (error) => console.log(error.message)); // e.g. sign in again
```

Like the rate limits, rooms live in one process. If you run more than one instance, add a Socket.io adapter (for example the Redis adapter) so events reach users on every instance.

## Security notes

Global middleware rejects MongoDB operator, dotted, and prototype field names and HTML markup in request bodies and query strings without assigning to Express 5's read-only `req.query`. It runs before route matching, so route parameters are not covered by this global check. Clients must still encode output when rendering text.

Requests reaching the global rate limiter share a 100-request-per-15-minute IP limit, and sign-in, password recovery, OTP, and verification email routes have stricter limits (see [Rate limits](#rate-limits)); excess requests return 429. Before production, set `CORS_ORIGINS` and `TRUST_PROXY` (see above). Review [SECURITY.md](SECURITY.md) before deploying.

**Known gap: registered emails can be discovered.** Forgot-password, OTP, verification-email, and signup requests answer differently when an email has no account ("User not found", "A user with this email does not exist", "A user with this email already exists"), so anyone can check which addresses are registered. Rate limits slow this down but do not stop it, because the email-sending limits count per IP and email. See [SECURITY.md](SECURITY.md#known-gaps).

The API reference is in [swagger/api.swagger.yaml](swagger/api.swagger.yaml) and the [Postman collection](express-mongodb-starter.postman_collection.json).
