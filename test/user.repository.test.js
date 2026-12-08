import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { UserModel } from "#api/user/user.model.js";
import { userRepository } from "#api/user/user.repository.js";

afterEach(() => mock.restoreAll());

const withSelect = (result) => ({ select: mock.fn(async () => result) });

test("createUser omits username when it is not provided", async () => {
  const create = mock.method(UserModel, "create", async (doc) => doc);

  await userRepository.createUser("Ada", "Lovelace", "a@test.dev", "pw");
  await userRepository.createUser("Ada", "Lovelace", "a@test.dev", "pw", "ada");

  assert.equal("username" in create.mock.calls[0].arguments[0], false);
  assert.equal(create.mock.calls[1].arguments[0].username, "ada");
});

test("read queries exclude the password hash", async () => {
  const query = withSelect([]);
  mock.method(UserModel, "find", () => query);
  mock.method(UserModel, "findById", () => query);

  await userRepository.findAllUsers();
  await userRepository.findUserById("u1");

  assert.deepEqual(query.select.mock.calls[0].arguments, ["-password"]);
  assert.deepEqual(query.select.mock.calls[1].arguments, ["-password"]);
});

test("findUserByEmail looks up by email", async () => {
  const findOne = mock.method(UserModel, "findOne", async () => null);

  await userRepository.findUserByEmail("a@test.dev");

  assert.deepEqual(findOne.mock.calls[0].arguments, [{ email: "a@test.dev" }]);
});

test("findUserByEmailOrUsername only includes the supplied conditions", async () => {
  const query = withSelect(null);
  const findOne = mock.method(UserModel, "findOne", () => query);

  await userRepository.findUserByEmailOrUsername({ email: "a@test.dev" });
  await userRepository.findUserByEmailOrUsername({ username: "ada" });
  await userRepository.findUserByEmailOrUsername({
    email: "a@test.dev",
    username: "ada",
  });

  assert.deepEqual(findOne.mock.calls[0].arguments[0], {
    $or: [{ email: "a@test.dev" }],
  });
  assert.deepEqual(findOne.mock.calls[1].arguments[0], {
    $or: [{ username: "ada" }],
  });
  assert.equal(findOne.mock.calls[2].arguments[0].$or.length, 2);
  // Sign-in needs the token version to put in the access token.
  assert.deepEqual(query.select.mock.calls[0].arguments, ["+tokenVersion"]);
});

test("findUserForAuth adds tokenVersion and hides the password", async () => {
  const query = withSelect(null);
  const findById = mock.method(UserModel, "findById", () => query);

  await userRepository.findUserForAuth("u1");

  assert.deepEqual(findById.mock.calls[0].arguments, ["u1"]);
  assert.deepEqual(query.select.mock.calls[0].arguments, [
    "+tokenVersion -password",
  ]);
});

test("revokeAccessTokens raises only the version the token carries", async () => {
  const updateOne = mock.method(UserModel, "updateOne", async () => ({}));

  await userRepository.revokeAccessTokens("u1", 3);
  // Version 0 also matches users stored before tokenVersion existed.
  await userRepository.revokeAccessTokens("u1", 0);

  assert.deepEqual(updateOne.mock.calls[0].arguments, [
    { _id: "u1", tokenVersion: 3 },
    { $inc: { tokenVersion: 1 } },
  ]);
  assert.deepEqual(updateOne.mock.calls[1].arguments[0], {
    _id: "u1",
    tokenVersion: { $in: [0, null] },
  });
});

test("updateUserById validates, returns the new document and hides the password", async () => {
  const query = withSelect({ _id: "u1" });
  const update = mock.method(UserModel, "findByIdAndUpdate", () => query);

  await userRepository.updateUserById("u1", { firstName: "Ada" });

  assert.deepEqual(update.mock.calls[0].arguments, [
    "u1",
    { firstName: "Ada" },
    { returnDocument: "after", runValidators: true },
  ]);
  assert.deepEqual(query.select.mock.calls[0].arguments, ["-password"]);
});

test("email-keyed updates return the new document", async () => {
  const update = mock.method(UserModel, "findOneAndUpdate", async () => ({}));

  await userRepository.updateUserByEmail("a@test.dev", {
    isEmailVerified: true,
  });

  assert.deepEqual(update.mock.calls[0].arguments, [
    { email: "a@test.dev" },
    { isEmailVerified: true },
    { returnDocument: "after" },
  ]);
});

test("replacePasswordIfUnchanged only updates while the old hash is stored", async () => {
  const query = withSelect(null);
  const update = mock.method(UserModel, "findOneAndUpdate", () => query);

  const result = await userRepository.replacePasswordIfUnchanged(
    "u1",
    "old-hash",
    "new-hash",
  );

  assert.equal(result, null);
  assert.deepEqual(update.mock.calls[0].arguments, [
    { _id: "u1", password: "old-hash" },
    { $set: { password: "new-hash" }, $inc: { tokenVersion: 1 } },
    { returnDocument: "after" },
  ]);
  assert.deepEqual(query.select.mock.calls[0].arguments, ["-password"]);
});

test("findUserWithPasswordById keeps the password hash", async () => {
  const findById = mock.method(UserModel, "findById", async () => ({}));

  await userRepository.findUserWithPasswordById("u1");

  assert.deepEqual(findById.mock.calls[0].arguments, ["u1"]);
});

test("deleteUserById deletes by id", async () => {
  const del = mock.method(UserModel, "findByIdAndDelete", async () => null);

  await userRepository.deleteUserById("u1");

  assert.deepEqual(del.mock.calls[0].arguments, ["u1"]);
});
