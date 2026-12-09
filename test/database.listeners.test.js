// Its own file: node --test runs each file in a fresh process, so the module's
// connection state starts disconnected (database.lib.test.js leaves it connected).
import "./helpers/env.js";
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import mongoose from "mongoose";

import { connectDatabase } from "#lib/database.lib.js";
import { logger } from "#lib/logger.lib.js";

const sigintBefore = process.listeners("SIGINT");

afterEach(() => {
  mock.restoreAll();
  for (const listener of process.listeners("SIGINT")) {
    if (!sigintBefore.includes(listener)) process.off("SIGINT", listener);
  }
  mongoose.connection.removeAllListeners("error");
  mongoose.connection.removeAllListeners("disconnected");
});

test("connectDatabase lets a connection failure through without logging it", async () => {
  mock.method(mongoose, "connect", async () => {
    throw new Error("no server");
  });
  const error = mock.method(logger, "error", () => {});
  mongoose.connection.emit("disconnected");

  await assert.rejects(connectDatabase(), /no server/);
  assert.equal(
    error.mock.calls.filter((c) => /Async handler/.test(String(c.arguments[0])))
      .length,
    0,
  );
});

test("connectDatabase adds its listeners once, however often it reconnects", async () => {
  mock.method(mongoose, "connect", async () => ({
    connections: [{ readyState: 1 }],
  }));
  mock.method(logger, "warn", () => {});
  const error = mock.method(logger, "error", () => {});
  const sigintCount = process.listenerCount("SIGINT");

  await connectDatabase();
  mongoose.connection.emit("disconnected");
  await connectDatabase();
  mongoose.connection.emit("disconnected");
  await connectDatabase();

  assert.equal(mongoose.connection.listenerCount("disconnected"), 1);
  assert.equal(mongoose.connection.listenerCount("error"), 1);
  assert.equal(process.listenerCount("SIGINT"), sigintCount + 1);

  error.mock.resetCalls();
  mongoose.connection.emit("error", new Error("boom"));
  assert.equal(error.mock.callCount(), 1);
});
