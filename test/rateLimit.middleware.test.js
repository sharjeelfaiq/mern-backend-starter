import "./helpers/env.js";
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";
import express from "express";
import createError from "http-errors";

import { applyGlobalMiddleware } from "#middlewares/global.middleware.js";
import {
  attemptLimit,
  resetRateLimits,
} from "#middlewares/rateLimit.middleware.js";
import { router } from "#api/index.js";
import { authService } from "#api/auth/auth.service.js";
import { otpService } from "#api/otp/otp.service.js";
import { emailService } from "#api/email/email.service.js";

// helpers/env.js sets no RATE_LIMIT_* values, so the defaults apply:
// 5 per window on email-sending routes, 10 on sign-in, reset, and OTP verify.
const EMAIL_MAX = 5;
const ATTEMPT_MAX = 10;

let server;
let base;

before(async () => {
  const app = express();
  applyGlobalMiddleware(app, router);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await resetRateLimits();
  const ok = async () => ({ success: true });
  mock.method(authService, "signin", async () => {
    throw createError(401, "Invalid credentials");
  });
  mock.method(authService, "forgotPassword", ok);
  mock.method(authService, "resetPassword", ok);
  mock.method(otpService, "send", ok);
  mock.method(otpService, "verify", ok);
  mock.method(emailService, "send", ok);
});

afterEach(() => mock.restoreAll());

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
});

const send = (path, { method = "POST", body = {}, headers = {} } = {}) =>
  fetch(`${base}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const sendTimes = async (count, path, options) => {
  const statuses = [];
  for (let i = 0; i < count; i += 1) {
    statuses.push((await send(path, options)).status);
  }
  return statuses;
};

const signin = { email: "someone@example.com", password: "password123" };

const attemptRoutes = [
  ["/auth/signin", { body: signin }, 401],
  ["/auth/reset-password", { method: "PATCH", body: { token: "t" } }, 200],
  ["/otp/verify", { body: { email: "a@example.com", otp: "123456" } }, 200],
];

const emailRoutes = [
  "/auth/forgot-password",
  "/otp/send",
  "/email/send-verification-email",
];

for (const [path, options, allowedStatus] of attemptRoutes) {
  test(`${path} allows ${ATTEMPT_MAX} requests per IP, then answers 429`, async () => {
    const statuses = await sendTimes(ATTEMPT_MAX, path, options);
    assert.deepEqual(statuses, Array(ATTEMPT_MAX).fill(allowedStatus));

    const blocked = await send(path, options);
    assert.equal(blocked.status, 429);
    assert.match(blocked.headers.get("content-type"), /application\/json/);
    assert.equal(
      (await blocked.json()).message,
      "Too many requests. Try again later.",
    );
    assert.match(blocked.headers.get("ratelimit"), /r=0/);
    assert.match(blocked.headers.get("ratelimit-policy"), /q=10/);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  });
}

for (const path of emailRoutes) {
  test(`${path} allows ${EMAIL_MAX} requests per IP and email, then answers 429`, async () => {
    const body = { email: "victim@example.com" };
    const statuses = await sendTimes(EMAIL_MAX, path, { body });
    assert.deepEqual(statuses, Array(EMAIL_MAX).fill(200));

    const blocked = await send(path, { body });
    assert.equal(blocked.status, 429);
    assert.match(blocked.headers.get("ratelimit-policy"), /q=5/);
  });
}

test("email limits count each address separately, ignoring case and spaces", async () => {
  const path = "/auth/forgot-password";
  await sendTimes(EMAIL_MAX, path, { body: { email: "first@example.com" } });

  const sameAddress = await send(path, {
    body: { email: "  FIRST@Example.com " },
  });
  assert.equal(sameAddress.status, 429);

  const otherAddress = await send(path, {
    body: { email: "second@example.com" },
  });
  assert.equal(otherAddress.status, 200);
});

test("hitting one limit leaves other routes working", async () => {
  await sendTimes(ATTEMPT_MAX + 1, "/auth/signin", { body: signin });
  assert.equal((await send("/auth/signin", { body: signin })).status, 429);

  assert.equal(
    (await send("/auth/forgot-password", { body: { email: "a@example.com" } }))
      .status,
    200,
  );
  assert.equal(
    (
      await send("/auth/reset-password", {
        method: "PATCH",
        body: { token: "t" },
      })
    ).status,
    200,
  );
  // No database in this test, so /health reports 503; it must not be 429.
  assert.notEqual((await fetch(`${base}/health`)).status, 429);
});

test("X-Forwarded-For is ignored by default, so it cannot reset the count", async () => {
  for (let i = 0; i < ATTEMPT_MAX; i += 1) {
    await send("/auth/signin", {
      body: signin,
      headers: { "x-forwarded-for": `203.0.113.${i}` },
    });
  }
  const blocked = await send("/auth/signin", {
    body: signin,
    headers: { "x-forwarded-for": "198.51.100.7" },
  });
  assert.equal(blocked.status, 429);
});

test("the global limit defaults to 100 requests per 15 minutes per IP", async () => {
  const response = await fetch(`${base}/health`);
  assert.equal(response.headers.get("x-ratelimit-limit"), "100");
});

test("each rate limiter needs its own name", () => {
  // The sign-in route already created a limiter named "signin". Sharing a
  // name would make two routes share one count in Redis.
  assert.throws(() => attemptLimit("signin"), /named "signin" already exists/);
});
