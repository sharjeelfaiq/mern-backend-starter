import "./helpers/env.js";
import assert from "node:assert/strict";
import { test } from "node:test";

import { getCookieOptions, getRefreshCookieOptions } from "#lib/cookie.lib.js";

test("short-lived cookies use the short expiry and configured attributes", () => {
  assert.deepEqual(getCookieOptions(), {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    maxAge: 900000,
    path: "/",
  });
});

test("the refresh cookie is HTTP-only and sent only to the auth routes", () => {
  const options = getRefreshCookieOptions({ isRemembered: false });
  assert.equal(options.httpOnly, true);
  assert.equal(options.path, "/api/v1/auth");
  // A browser-session cookie: no Max-Age.
  assert.equal("maxAge" in options, false);
});

test("a remembered refresh cookie lasts until the session expires", () => {
  const expiresAt = new Date(Date.now() + 60_000);
  const { maxAge } = getRefreshCookieOptions({ isRemembered: true, expiresAt });
  assert.equal(maxAge > 59_000 && maxAge <= 60_000, true);
});
