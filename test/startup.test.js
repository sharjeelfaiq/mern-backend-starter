import "./helpers/env.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { after, before, test } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";

// Runs the real entrypoint (src/app.js) in a child process. helpers/env.js
// has filled process.env, and each case overrides what it needs.
const runApp = (env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ["src/app.js"], {
      env: { ...process.env, ...env },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    // A start that wrongly succeeds keeps running; stop it.
    const timer = setTimeout(() => child.kill(), 30_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });

let mongo;
before(async () => {
  mongo = await MongoMemoryServer.create();
});
after(async () => {
  await mongo?.stop();
});

test("startup exits with code 1 when the database cannot be reached", async () => {
  const { code, output } = await runApp({
    DATABASE_URI: "not-a-mongodb-uri",
    PORT: "8765",
  });
  assert.equal(code, 1);
  assert.match(output, /Startup failed:/);
});

test("startup exits with code 1 when the port is already in use", async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, resolve));
  const { port } = /** @type {net.AddressInfo} */ (blocker.address());
  try {
    const { code, output } = await runApp({
      DATABASE_URI: mongo.getUri(),
      PORT: String(port),
    });
    assert.equal(code, 1);
    assert.match(output, /Startup failed: listen EADDRINUSE/);
  } finally {
    blocker.close();
  }
});
