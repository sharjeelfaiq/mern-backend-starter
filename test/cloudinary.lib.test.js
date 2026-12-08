import "./helpers/env.js";
import assert from "node:assert/strict";
import { test } from "node:test";

import { AVATAR_FORMATS, avatarUploadParams } from "#lib/cloudinary.lib.js";

test("avatar uploads go to the signed-in user's folder, not one named in the body", () => {
  const params = avatarUploadParams({
    user: { id: "owner-id" },
    body: { user: "victim-id" },
  });

  assert.equal(params.folder, "users/owner-id/avatar");
  assert.equal(params.public_id, "avatar");
});

test("avatar uploads accept only image formats and replace the old avatar", () => {
  const params = avatarUploadParams({ user: { id: "owner-id" } });

  assert.equal(params.resource_type, "image");
  assert.deepEqual(params.allowed_formats, AVATAR_FORMATS);
  assert.ok(!AVATAR_FORMATS.includes("svg"));
  assert.equal(params.overwrite, true);
  assert.equal(params.invalidate, true);
});

test("avatar uploads are refused without a signed-in user", () => {
  for (const req of [{}, { user: {} }, { body: { user: "victim-id" } }]) {
    assert.throws(() => avatarUploadParams(req), { status: 401 });
  }
});
