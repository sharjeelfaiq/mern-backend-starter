import "./helpers/env.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, beforeEach, mock, test } from "node:test";

// Runs against a real Redis when TEST_REDIS_URL is set (CI starts one).
// env.config.js reads REDIS_URL at import time, so it is set before any
// module under src/ is imported.
const TEST_REDIS_URL = process.env.TEST_REDIS_URL;
if (TEST_REDIS_URL) process.env.REDIS_URL = TEST_REDIS_URL;

const ATTEMPT_MAX = 10;

test("startup fails with a clear error when Redis cannot be reached", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "./test/helpers/env.js",
      "--input-type=module",
      "-e",
      "await import('./src/lib/redis.lib.js');",
    ],
    {
      env: {
        ...process.env,
        REDIS_URL: "redis://user:secret-password@127.0.0.1:1",
      },
      encoding: "utf8",
      timeout: 30_000,
    },
  );
  const output = result.stdout + result.stderr;
  assert.equal(result.status, 1);
  assert.match(output, /Could not connect to Redis \(REDIS_URL\)/);
  assert.doesNotMatch(output, /secret-password/);
});

if (!TEST_REDIS_URL) {
  test("rate limits shared through Redis", {
    skip: "set TEST_REDIS_URL to run against a real Redis",
  });
} else {
  const express = (await import("express")).default;
  const createError = (await import("http-errors")).default;
  const { RedisStore } = await import("rate-limit-redis");
  const { applyGlobalMiddleware } =
    await import("#middlewares/global.middleware.js");
  const { KEY_PREFIX, resetRateLimits } =
    await import("#middlewares/rateLimit.middleware.js");
  const { closeRedis, redisClient } = await import("#lib/redis.lib.js");
  const { router } = await import("#api/index.js");
  const { authService } = await import("#api/auth/auth.service.js");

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
    mock.method(authService, "signin", async () => {
      throw createError(401, "Invalid credentials");
    });
  });

  after(async () => {
    mock.restoreAll();
    await resetRateLimits().catch(() => {});
    await closeRedis();
    if (server?.listening)
      await new Promise((resolve) => server.close(resolve));
  });

  const signin = async () =>
    (
      await fetch(`${base}/api/v1/auth/signin`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "a@test.dev", password: "password123" }),
      })
    ).status;

  const keysOf = (name) => redisClient.keys(`${KEY_PREFIX}${name}:*`);

  test("counts are kept in Redis, where every instance reads them", async () => {
    const statuses = [];
    for (let i = 0; i < ATTEMPT_MAX + 1; i += 1) statuses.push(await signin());
    assert.deepEqual(
      statuses.slice(0, ATTEMPT_MAX),
      Array(ATTEMPT_MAX).fill(401),
    );
    assert.equal(statuses.at(-1), 429);

    const [key] = await keysOf("signin");
    assert.ok(key, "the sign-in count is stored in Redis");
    assert.equal((await keysOf("global")).length, 1);

    // A second API instance has its own store with the same name. It sees
    // the count this instance made.
    const other = new RedisStore({
      prefix: `${KEY_PREFIX}signin:`,
      sendCommand: (...args) => redisClient.sendCommand(args),
    });
    await other.init({ windowMs: 15 * 60 * 1000 });
    const seen = await other.get(key.slice(`${KEY_PREFIX}signin:`.length));
    assert.equal(seen?.totalHits, ATTEMPT_MAX + 1);
  });

  test("resetRateLimits clears the Redis counts", async () => {
    for (let i = 0; i < ATTEMPT_MAX; i += 1) await signin();
    await resetRateLimits();
    assert.equal((await keysOf("signin")).length, 0);
    assert.equal(await signin(), 401);
  });

  // Runs last: it closes the connection.
  test("without Redis, route limits refuse requests and the global limit lets them through", async () => {
    await closeRedis();
    // Sign-in is never left unlimited: the request fails instead.
    assert.equal(await signin(), 500);
    // Routes without their own limit keep working.
    assert.equal((await fetch(`${base}/api-docs/`)).status, 200);
  });
}
