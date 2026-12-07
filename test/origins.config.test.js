import "./helpers/env.js";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  allowedOrigins,
  parseOrigins,
  toOrigin,
  trustedWriteOrigins,
} from "#config/origins.config.js";

test("toOrigin keeps scheme, host and port only", () => {
  assert.equal(toOrigin("https://app.example.com/"), "https://app.example.com");
  assert.equal(
    toOrigin(" https://app.example.com:8443/some/path?x=1 "),
    "https://app.example.com:8443",
  );
});

test("toOrigin rejects values that are not http(s) URLs", () => {
  for (const value of ["app.example.com", "*", "ftp://example.com", ""]) {
    assert.throws(() => toOrigin(value), undefined, value);
  }
});

test("parseOrigins splits, trims, dedupes, and falls back when empty", () => {
  assert.deepEqual(
    parseOrigins(
      "https://a.example.com, https://b.example.com/,https://a.example.com",
      "http://fallback.test",
    ),
    ["https://a.example.com", "https://b.example.com"],
  );
  assert.deepEqual(parseOrigins("", "http://fallback.test/"), [
    "http://fallback.test",
  ]);
  assert.deepEqual(parseOrigins(" , ", "http://fallback.test"), [
    "http://fallback.test",
  ]);
});

test("defaults: browsers may call from FRONTEND_URL; writes also from BACKEND_URL", () => {
  assert.deepEqual(allowedOrigins, ["http://localhost:3000"]);
  assert.deepEqual(trustedWriteOrigins, [
    "http://localhost:3000",
    "http://localhost:8000",
  ]);
});
