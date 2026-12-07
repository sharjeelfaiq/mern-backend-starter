import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { verifyAuthRole } from "#middlewares/auth.middleware.js";
import { userRepository } from "#api/user/user.repository.js";

afterEach(() => mock.restoreAll());

// Runs the middleware and returns what it passed to next().
const run = async (req) => {
  const next = mock.fn();
  await verifyAuthRole("admin")(req, {}, next);
  assert.equal(next.mock.callCount(), 1);
  return next.mock.calls[0].arguments[0];
};

test("verifyAuthRole rejects a request without a signed-in user", async () => {
  const find = mock.method(userRepository, "findUserById", async () => null);
  assert.equal((await run({})).status, 401);
  assert.equal(find.mock.callCount(), 0);
});

test("verifyAuthRole rejects a token whose user no longer exists", async () => {
  mock.method(userRepository, "findUserById", async () => null);
  assert.equal((await run({ user: { id: "gone" } })).status, 401);
});

test("verifyAuthRole rejects a user without the required role", async () => {
  mock.method(userRepository, "findUserById", async () => ({
    _id: "u1",
    role: "user",
  }));
  const error = await run({ user: { id: "u1" } });
  assert.equal(error.status, 403);
  assert.match(error.message, /admin role required/);
});

test("verifyAuthRole uses the stored role, not a role claim in the token", async () => {
  mock.method(userRepository, "findUserById", async () => ({
    _id: "u1",
    role: "user",
  }));
  assert.equal((await run({ user: { id: "u1", role: "admin" } })).status, 403);
});

test("verifyAuthRole lets an admin through", async () => {
  const find = mock.method(userRepository, "findUserById", async () => ({
    _id: "a1",
    role: "admin",
  }));
  assert.equal(await run({ user: { id: "a1" } }), undefined);
  assert.equal(find.mock.calls[0].arguments[0], "a1");
});
