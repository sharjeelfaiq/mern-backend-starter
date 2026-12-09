import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// helpers/env.js fills process.env with every required variable BEFORE
// anything under src/ is imported; the child processes inherit it, so the
// only difference between the two cases is the .env file in the cwd.
import "./helpers/env.js";

const envConfigUrl = new URL("../src/config/env.config.js", import.meta.url);

const runProbe = (cwd) =>
  new Promise((resolve, reject) => {
    // #config/... imports only work inside the project folder, so the child
    // imports env.config.js by its full URL; envalid resolves from the
    // project's node_modules because the importing module lives there.
    const script = `
      import { envFileLoaded } from "${envConfigUrl.href}";
      console.log("envFileLoaded=" + envFileLoaded);
    `;
    const child = spawn(
      process.execPath,
      ["--input-type=module", "--eval", script],
      {
        cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("exit", (code) => {
      if (code !== 0)
        reject(new Error(errors || `child exited with code ${code}`));
      else resolve(output.trim());
    });
  });

test("envFileLoaded is false when no .env file exists in the working directory", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-config-no-dotenv-"));
  try {
    assert.equal(await runProbe(tmp), "envFileLoaded=false");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("envFileLoaded is true when a .env file was loaded", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "env-config-with-dotenv-"));
  try {
    fs.writeFileSync(path.join(tmp, ".env"), "# loaded by the child process\n");
    assert.equal(await runProbe(tmp), "envFileLoaded=true");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
