import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { userRepository } from "#api/user/user.repository.js";
import { userService } from "#api/user/user.service.js";
import { serializeError } from "#middlewares/global.middleware.js";

afterEach(() => mock.restoreAll());

test("getAll returns users and an empty list when there are none", async () => {
  const find = mock.method(userRepository, "findAllUsers", async () => [
    { _id: "1" },
  ]);
  assert.equal((await userService.getAll()).data.length, 1);

  find.mock.mockImplementation(async () => []);
  assert.deepEqual((await userService.getAll()).data, []);
});

test("getById returns the user or 404s", async () => {
  const find = mock.method(userRepository, "findUserById", async () => ({
    _id: "1",
  }));
  assert.equal((await userService.getById({ id: "1" })).data._id, "1");

  find.mock.mockImplementation(async () => null);
  await assert.rejects(userService.getById({ id: "1" }), { status: 404 });
});

test("updateById rejects protected fields before touching the database", async () => {
  const find = mock.method(userRepository, "findUserById", async () => ({}));
  const update = mock.method(
    userRepository,
    "updateUserById",
    async () => ({}),
  );
  for (const field of ["password", "email", "isEmailVerified"]) {
    await assert.rejects(userService.updateById("1", { [field]: "x" }), {
      status: 400,
    });
  }
  assert.equal(find.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
});

test("updateById 404s for a missing user", async () => {
  const find = mock.method(userRepository, "findUserById", async () => ({
    _id: "1",
  }));
  mock.method(userRepository, "updateUserById", async () => null);
  await assert.rejects(userService.updateById("1", { firstName: "A" }), {
    status: 404,
    message: "User not found",
  });
  assert.equal(find.mock.callCount(), 0);
});

test("updateById persists only editable fields and the uploaded avatar", async () => {
  const update = mock.method(
    userRepository,
    "updateUserById",
    async (_, data) => data,
  );

  const result = await userService.updateById(
    "1",
    { firstName: "Ada", lastName: undefined },
    { avatar: [{ path: "https://cdn.test/a.png" }] },
  );

  assert.deepEqual(update.mock.calls[0].arguments, [
    "1",
    { firstName: "Ada", profilePicture: "https://cdn.test/a.png" },
  ]);
  assert.equal(result.message, "User updated successfully");
});

test("updateById leaves a failed write to the error handler", async () => {
  const failure = new Error("database unavailable");
  mock.method(userRepository, "updateUserById", async () => {
    throw failure;
  });
  await assert.rejects(
    userService.updateById("1", { firstName: "A" }),
    (error) => error === failure,
  );
  // A write that throws is not a missing user: no status means the global
  // error handler answers 500, as it did before.
  assert.equal(serializeError(failure).status, 500);
});

test("deleteById returns the deleted user or 404s", async () => {
  const del = mock.method(userRepository, "deleteUserById", async () => ({
    _id: "1",
  }));
  assert.equal((await userService.deleteById("1")).data._id, "1");

  del.mock.mockImplementation(async () => null);
  await assert.rejects(userService.deleteById("1"), { status: 404 });
});
