import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import bcrypt from "bcryptjs";

import { authService, REFRESH_REUSE_GRACE_MS } from "#api/auth/auth.service.js";
import { setTestEmailSender } from "#lib/email.lib.js";
import {
  generateToken,
  passwordFingerprint,
  verifyToken,
} from "#lib/token.lib.js";
import { userRepository } from "#api/user/user.repository.js";
import { sessionRepository } from "#api/auth/session.repository.js";

const signup = () =>
  authService.signup({
    firstName: "Ada",
    lastName: "L",
    email: "a@test.dev",
    password: "Passw0rd!",
  });

afterEach(() => mock.restoreAll());

const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);

const refreshToken = (gen, sid = "s1", userId = "u1") =>
  generateToken(userId, "refresh", { sid, gen });

const storedSession = (overrides = {}) => ({
  _id: "s1",
  user: "u1",
  generation: 1,
  tokenVersion: 2,
  isRemembered: true,
  rotatedAt: new Date(),
  expiresAt: inOneHour(),
  ...overrides,
});

// Stands in for the sessions collection: createSession returns a stored
// session the way Mongoose would.
const mockCreateSession = () =>
  mock.method(sessionRepository, "createSession", async (input) => ({
    _id: "s1",
    user: input.userId,
    generation: 0,
    tokenVersion: input.tokenVersion,
    isRemembered: input.isRemembered,
    expiresAt: input.expiresAt,
  }));

test("signup rejects a duplicate email", async () => {
  mock.method(userRepository, "findUserByEmail", async () => ({}));
  await assert.rejects(signup(), { status: 400 });
});

test("signup hashes the password and emails a verification token", async () => {
  const sent = [];
  setTestEmailSender(async (type, options) => {
    sent.push({ type, options });
    return true;
  });
  mock.method(userRepository, "findUserByEmail", async () => null);
  const create = mock.method(userRepository, "createUser", async () => ({
    _id: "u1",
  }));

  await signup();

  const storedHash = create.mock.calls[0].arguments[3];
  assert.equal(await bcrypt.compare("Passw0rd!", storedHash), true);
  assert.equal(sent[0].type, "verification-email");
  assert.equal(
    verifyToken(sent[0].options.verificationToken, "email-verification").id,
    "u1",
  );
});

test("signup deletes the new user when the email is not delivered", async () => {
  mock.method(userRepository, "findUserByEmail", async () => null);
  mock.method(userRepository, "createUser", async () => ({ _id: "u1" }));
  const del = mock.method(userRepository, "deleteUserById", async () => null);

  setTestEmailSender(async () => false);
  await assert.rejects(signup(), {
    status: 500,
    message: "Failed to send the verification email. Please try again later.",
  });
  setTestEmailSender(async () => {
    throw new Error("smtp down");
  });
  await assert.rejects(signup(), /smtp down/);

  assert.equal(del.mock.callCount(), 2);
});

test("signup deletes the new user when the token cannot be generated", async () => {
  let emailSent = false;
  setTestEmailSender(async () => {
    emailSent = true;
    return true;
  });
  mock.method(userRepository, "findUserByEmail", async () => null);
  // A BigInt id cannot be serialized into a JWT, so generateToken throws.
  mock.method(userRepository, "createUser", async () => ({ _id: 1n }));
  const del = mock.method(userRepository, "deleteUserById", async () => null);

  await assert.rejects(signup(), { status: 500 });

  assert.equal(del.mock.callCount(), 1);
  assert.equal(del.mock.calls[0].arguments[0], 1n);
  assert.equal(emailSent, false);
});

test("signup fails when the user cannot be created", async () => {
  mock.method(userRepository, "findUserByEmail", async () => null);
  mock.method(userRepository, "createUser", async () => null);
  await assert.rejects(signup(), { status: 500 });
});

test("signin enforces credentials and email verification", async () => {
  const password = await bcrypt.hash("Passw0rd!", 4);
  const find = mock.method(
    userRepository,
    "findUserByEmailOrUsername",
    async () => null,
  );
  const signin = (p) =>
    authService.signin({ email: "a@test.dev", password: p });

  await assert.rejects(signin("Passw0rd!"), { status: 401 }); // unknown user

  find.mock.mockImplementation(async () => ({ _id: "u1", password }));
  await assert.rejects(signin("wrong"), { status: 401 });
  await assert.rejects(signin("Passw0rd!"), { status: 403 }); // unverified
});

test("signin issues an access token and starts a session", async () => {
  const password = await bcrypt.hash("Passw0rd!", 4);
  mock.method(userRepository, "findUserByEmailOrUsername", async () => ({
    _id: "u1",
    password,
    firstName: "Ada",
    lastName: "L",
    isEmailVerified: true,
    tokenVersion: 3,
  }));
  const create = mockCreateSession();

  const result = await authService.signin({
    email: "a@test.dev",
    password: "Passw0rd!",
    isRemembered: true,
  });

  assert.equal(result.data.name, "Ada L");
  assert.equal(verifyToken(result.token).id, "u1");
  assert.equal(verifyToken(result.token).tv, 3);

  const stored = create.mock.calls[0].arguments[0];
  assert.equal(stored.userId, "u1");
  assert.equal(stored.tokenVersion, 3);
  assert.equal(stored.isRemembered, true);
  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  assert.equal(
    Math.abs(stored.expiresAt - Date.now() - sevenDays) < 5000,
    true,
  );

  const refresh = verifyToken(result.refresh.token, "refresh");
  assert.equal(refresh.id, "u1");
  assert.equal(refresh.sid, "s1");
  assert.equal(refresh.gen, 0);
  assert.equal(result.refresh.isRemembered, true);
  // The refresh token cannot be used as an access token.
  assert.throws(() => verifyToken(result.refresh.token), { status: 401 });
});

test("signin accepts a $2a$ hash stored by bcryptjs 2.x", async () => {
  // Generated with bcryptjs 2.4.3; users created before the 3.x upgrade
  // have hashes in this format and must still be able to sign in.
  const legacyHash =
    "$2a$04$RplQfoeEa2SQHQKinm0cq.y71vIrzcT4fGhZu4vLm5MbY9zPd.Q4.";
  mock.method(userRepository, "findUserByEmailOrUsername", async () => ({
    _id: "u1",
    password: legacyHash,
    firstName: "Ada",
    lastName: "L",
    isEmailVerified: true,
  }));
  mockCreateSession();
  const signin = (p) =>
    authService.signin({ email: "a@test.dev", password: p });

  assert.equal(verifyToken((await signin("Passw0rd!")).token).id, "u1");
  await assert.rejects(signin("wrong"), { status: 401 });
});

test("signOut requires a valid access token", async () => {
  await assert.rejects(authService.signOut(), { status: 400 });
  await assert.rejects(authService.signOut("garbage"), { status: 401 });
  await assert.rejects(
    authService.signOut(generateToken("u1", "password-reset")),
    { status: 401 },
  );
  const revoke = mock.method(
    userRepository,
    "revokeAccessTokens",
    async () => ({}),
  );
  // Issued before tokens carried a version: nothing to revoke.
  const ok = await authService.signOut(generateToken("u1"));
  assert.equal(ok.message, "Sign-out successful.");
  assert.equal(revoke.mock.callCount(), 0);

  await authService.signOut(generateToken("u1", "access", { tv: 4 }));
  assert.deepEqual(revoke.mock.calls[0].arguments, ["u1", 4]);
});

test("signOut uses the refresh token when the access token has expired", async () => {
  const revoke = mock.method(
    userRepository,
    "revokeAccessTokens",
    async () => ({}),
  );
  const find = mock.method(sessionRepository, "findSessionById", async () => ({
    _id: "s1",
    user: "u1",
    tokenVersion: 6,
  }));
  const refresh = refreshToken(0);

  await authService.signOut(undefined, refresh);
  assert.deepEqual(find.mock.calls[0].arguments, ["s1"]);
  assert.deepEqual(revoke.mock.calls[0].arguments, ["u1", 6]);

  // An unusable refresh token falls back to the access token.
  await authService.signOut(
    generateToken("u1", "access", { tv: 7 }),
    "garbage",
  );
  assert.deepEqual(revoke.mock.calls[1].arguments, ["u1", 7]);

  // With no access token, an unusable refresh token is refused.
  await assert.rejects(authService.signOut(undefined, "garbage"), {
    status: 401,
  });

  // A session that is already gone has nothing left to revoke.
  find.mock.mockImplementation(async () => null);
  const ok = await authService.signOut(undefined, refresh);
  assert.equal(ok.message, "Sign-out successful.");
  assert.equal(revoke.mock.callCount(), 2);
});

test("refresh requires a refresh token", async () => {
  await assert.rejects(authService.refresh(undefined), {
    status: 401,
    message: "Refresh token is missing.",
  });
  await assert.rejects(authService.refresh("garbage"), { status: 401 });
  // An access token is not a refresh token.
  await assert.rejects(
    authService.refresh(generateToken("u1", "access", { tv: 0 })),
    { status: 401 },
  );
});

test("refresh rotates the session and issues new tokens", async () => {
  const rotate = mock.method(sessionRepository, "rotateSession", async () =>
    storedSession(),
  );
  mock.method(userRepository, "findUserForAuth", async () => ({
    tokenVersion: 2,
  }));

  const result = await authService.refresh(refreshToken(0));

  const [sid, userId, gen, now] = rotate.mock.calls[0].arguments;
  assert.deepEqual([sid, userId, gen], ["s1", "u1", 0]);
  assert.equal(now instanceof Date, true);
  assert.equal(verifyToken(result.token).tv, 2);
  const next = verifyToken(result.refresh.token, "refresh");
  assert.deepEqual([next.sid, next.gen], ["s1", 1]);
  assert.equal(result.refresh.isRemembered, true);
});

test("refresh fails once the user has signed out or been deleted", async () => {
  mock.method(sessionRepository, "rotateSession", async () => storedSession());
  const user = mock.method(userRepository, "findUserForAuth", async () => ({
    tokenVersion: 3,
  }));
  await assert.rejects(authService.refresh(refreshToken(0)), {
    status: 401,
    message: /sign in again/,
  });
  user.mock.mockImplementation(async () => null);
  await assert.rejects(authService.refresh(refreshToken(0)), { status: 401 });
});

test("refresh ends every session when an old refresh token is reused", async () => {
  mock.method(sessionRepository, "rotateSession", async () => null);
  mock.method(sessionRepository, "findSessionById", async () =>
    storedSession({ generation: 3 }),
  );
  const revoke = mock.method(
    userRepository,
    "revokeAccessTokens",
    async () => ({ modifiedCount: 1 }),
  );

  await assert.rejects(authService.refresh(refreshToken(1)), {
    status: 401,
    message: /sign in again/,
  });
  assert.deepEqual(revoke.mock.calls[0].arguments, ["u1", 2]);
});

test("refresh lets a request that lost a race keep the session", async () => {
  mock.method(sessionRepository, "rotateSession", async () => null);
  const find = mock.method(sessionRepository, "findSessionById", async () =>
    storedSession({ generation: 1, rotatedAt: new Date() }),
  );
  mock.method(userRepository, "findUserForAuth", async () => ({
    tokenVersion: 2,
  }));
  const revoke = mock.method(
    userRepository,
    "revokeAccessTokens",
    async () => ({}),
  );

  // Moments after another request rotated generation 0: a new access token,
  // and no refresh token, so the browser keeps the newer one.
  const result = await authService.refresh(refreshToken(0));
  assert.equal(verifyToken(result.token).tv, 2);
  assert.equal(result.refresh, undefined);
  assert.equal(revoke.mock.callCount(), 0);

  // After the grace period, the same token counts as reused.
  find.mock.mockImplementation(async () =>
    storedSession({
      generation: 1,
      rotatedAt: new Date(Date.now() - REFRESH_REUSE_GRACE_MS - 1000),
    }),
  );
  await assert.rejects(authService.refresh(refreshToken(0)), { status: 401 });
  assert.equal(revoke.mock.callCount(), 1);
});

test("refresh refuses a session that is gone, expired, or someone else's", async () => {
  mock.method(sessionRepository, "rotateSession", async () => null);
  const find = mock.method(
    sessionRepository,
    "findSessionById",
    async () => null,
  );
  const revoke = mock.method(
    userRepository,
    "revokeAccessTokens",
    async () => ({}),
  );

  for (const session of [
    null,
    storedSession({ expiresAt: new Date(Date.now() - 1000) }),
    storedSession({ user: "someone-else" }),
  ]) {
    find.mock.mockImplementation(async () => session);
    await assert.rejects(authService.refresh(refreshToken(0)), {
      status: 401,
    });
  }
  // None of these proves a stolen token, so no sessions are ended.
  assert.equal(revoke.mock.callCount(), 0);
});

test("forgotPassword mails a password-reset token", async () => {
  const sent = [];
  setTestEmailSender(async (type, options) => {
    sent.push({ type, options });
    return true;
  });
  const find = mock.method(userRepository, "findUserByEmail", async () => null);

  await assert.rejects(authService.forgotPassword({ email: "a@test.dev" }), {
    status: 404,
  });

  find.mock.mockImplementation(async () => ({ _id: "u1", password: "hash-1" }));
  await authService.forgotPassword({ email: "a@test.dev" });
  const decoded = verifyToken(sent[0].options.resetToken, "password-reset");
  assert.equal(decoded.id, "u1");
  assert.equal(decoded.pwd, passwordFingerprint("hash-1"));

  setTestEmailSender(async () => false);
  await assert.rejects(authService.forgotPassword({ email: "a@test.dev" }), {
    status: 500,
  });
});

test("resetPassword only accepts password-reset tokens and stores a hash", async () => {
  const currentHash = await bcrypt.hash("OldPassw0rd!", 4);
  const resetToken = (hash = currentHash) =>
    generateToken("u1", "password-reset", {
      pwd: passwordFingerprint(hash),
    });

  await assert.rejects(
    authService.resetPassword({
      token: generateToken("u1"),
      password: "NewPassw0rd!",
    }),
    { status: 401 },
  );

  const find = mock.method(
    userRepository,
    "findUserWithPasswordById",
    async () => null,
  );
  await assert.rejects(
    authService.resetPassword({
      token: resetToken(),
      password: "NewPassw0rd!",
    }),
    { status: 404 },
  );

  find.mock.mockImplementation(async () => ({
    _id: "u1",
    password: currentHash,
  }));
  const update = mock.method(
    userRepository,
    "replacePasswordIfUnchanged",
    async () => ({}),
  );
  await authService.resetPassword({
    token: resetToken(),
    password: "NewPassw0rd!",
  });
  const [id, oldHash, newHash] = update.mock.calls[0].arguments;
  assert.equal(id, "u1");
  assert.equal(oldHash, currentHash);
  assert.equal(await bcrypt.compare("NewPassw0rd!", newHash), true);
});

test("resetPassword refuses used, stale, and pre-fingerprint tokens", async () => {
  const currentHash = await bcrypt.hash("OldPassw0rd!", 4);
  mock.method(userRepository, "findUserWithPasswordById", async () => ({
    _id: "u1",
    password: currentHash,
  }));
  const update = mock.method(
    userRepository,
    "replacePasswordIfUnchanged",
    async () => ({}),
  );
  const reset = (token) =>
    authService.resetPassword({ token, password: "NewPassw0rd!" });

  // Issued for an earlier password, so it was used or the password changed.
  const stale = generateToken("u1", "password-reset", {
    pwd: passwordFingerprint("$2b$04$an-earlier-password-hash"),
  });
  await assert.rejects(reset(stale), {
    status: 400,
    message: /already been used/,
  });

  // Issued before reset tokens carried a fingerprint.
  await assert.rejects(reset(generateToken("u1", "password-reset")), {
    status: 400,
  });
  assert.equal(update.mock.callCount(), 0);

  // Valid fingerprint, but another request changed the password first.
  update.mock.mockImplementation(async () => null);
  const fresh = generateToken("u1", "password-reset", {
    pwd: passwordFingerprint(currentHash),
  });
  await assert.rejects(reset(fresh), { status: 400 });
});