import "./helpers/env.js";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, beforeEach, mock, test } from "node:test";
import { io as connectClient } from "socket.io-client";

import {
  closeSocketServer,
  createSocketServer,
  disconnectUser,
  emitToUser,
} from "#server/sockets.js";
import { userRepository } from "#api/user/user.repository.js";
import { authService } from "#api/auth/auth.service.js";
import { notificationService } from "#api/notification/notification.service.js";
import { notificationRepository } from "#api/notification/notification.repository.js";
import { generateToken } from "#lib/token.lib.js";

// helpers/env.js: FRONTEND_URL is the only allowed browser origin.
const ALLOWED_ORIGIN = "http://localhost:3000";

// Stored token versions by user id; tests change them to revoke sessions.
let versions;
let url;
const clients = [];

beforeEach(async () => {
  versions = { u1: 0, u2: 0 };
  mock.method(userRepository, "findUserForAuth", async (id) =>
    id in versions ? { _id: id, tokenVersion: versions[id] } : null,
  );
  const httpServer = createServer();
  createSocketServer(httpServer);
  httpServer.listen(0, "127.0.0.1");
  await once(httpServer, "listening");
  url = `http://127.0.0.1:${httpServer.address().port}`;
});

afterEach(async () => {
  for (const client of clients.splice(0)) client.close();
  await closeSocketServer();
  mock.restoreAll();
});

const cookieFor = (userId, tv = 0) =>
  `access_token=${generateToken(userId, false, "access", { tv })}`;

const connect = (headers = {}) => {
  const client = connectClient(url, {
    transports: ["websocket"],
    reconnection: false,
    extraHeaders: headers,
  });
  clients.push(client);
  return client;
};

// Resolves with "connected" or the connect_error message.
const outcome = (client) =>
  new Promise((resolve) => {
    client.once("connect", () => resolve("connected"));
    client.once("connect_error", (error) => resolve(error.message));
  });

const connected = async (headers) => {
  const client = connect(headers);
  assert.equal(await outcome(client), "connected");
  return client;
};

// Resolves true if the event arrives within the wait, else false.
const receives = (client, event, ms = 200) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    client.once(event, () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

test("a signed-in user can connect", async () => {
  await connected({ cookie: cookieFor("u1") });
});

test("connections without a valid session are refused", async () => {
  assert.match(await outcome(connect()), /Token is missing/);
  assert.match(
    await outcome(connect({ cookie: "access_token=not-a-jwt" })),
    /decoding the token/,
  );
  assert.match(
    await outcome(
      connect({
        cookie: `access_token=${generateToken("u1", false, "password-reset")}`,
      }),
    ),
    /decoding the token/,
  );

  versions.u1 = 1; // the user signed out after this token was issued
  assert.match(
    await outcome(connect({ cookie: cookieFor("u1", 0) })),
    /session has ended/,
  );
  assert.match(
    await outcome(connect({ cookie: cookieFor("deleted-user") })),
    /session has ended/,
  );
});

test("browser connections from other sites are refused", async () => {
  const cookie = cookieFor("u1");
  assert.notEqual(
    await outcome(connect({ cookie, origin: "https://evil.example" })),
    "connected",
  );
  await connected({ cookie, origin: ALLOWED_ORIGIN });
});

test("emitToUser reaches only that user's sockets", async () => {
  const laptop = await connected({ cookie: cookieFor("u1") });
  const phone = await connected({ cookie: cookieFor("u1") });
  const stranger = await connected({ cookie: cookieFor("u2") });

  const arrivals = Promise.all([
    receives(laptop, "ping-test"),
    receives(phone, "ping-test"),
    receives(stranger, "ping-test"),
  ]);
  emitToUser("u1", "ping-test", { ok: true });
  assert.deepEqual(await arrivals, [true, true, false]);
});

test("notify saves the notification and pushes it to the user", async () => {
  const saved = { _id: "n1", user: "u1", message: "Hello", read: false };
  const create = mock.method(
    notificationRepository,
    "create",
    async () => saved,
  );
  const client = await connected({ cookie: cookieFor("u1") });

  const pushed = once(client, "notification");
  assert.deepEqual(await notificationService.notify("u1", "Hello"), saved);
  assert.deepEqual(create.mock.calls[0].arguments[0], {
    userId: "u1",
    message: "Hello",
  });
  assert.deepEqual((await pushed)[0], saved);
});

test("sign-out closes the user's open sockets", async () => {
  mock.method(userRepository, "revokeAccessTokens", async () => {
    versions.u1 += 1;
    return { modifiedCount: 1 };
  });
  const client = await connected({ cookie: cookieFor("u1") });
  const other = await connected({ cookie: cookieFor("u2") });

  const closed = once(client, "disconnect");
  await authService.signOut(generateToken("u1", false, "access", { tv: 0 }));
  await closed;
  assert.equal(client.connected, false);
  assert.equal(other.connected, true);

  // The revoked cookie cannot reconnect.
  assert.match(
    await outcome(connect({ cookie: cookieFor("u1", 0) })),
    /session has ended/,
  );
});

test("disconnectUser and emitToUser do nothing when Socket.io is not running", async () => {
  await closeSocketServer();
  emitToUser("u1", "ping-test", {});
  disconnectUser("u1");
});
