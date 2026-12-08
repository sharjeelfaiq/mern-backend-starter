import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { PassThrough } from "node:stream";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { v2 as cloudinary } from "cloudinary";

let mongo;
let server;
let base;
let UserModel;
let NotificationModel;
let OtpModel;
let SessionModel;
let setTestEmailSender;
let generateToken;
let sent = [];

after(() => mock.restoreAll());

before(async () => {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URI: mongo.getUri(),
    FRONTEND_URL: "http://localhost:3000",
    BACKEND_URL: "http://localhost:8000",
    JWT_SECRET_KEY: "integration-test-secret",
    JWT_SHORT_EXPIRY: "15m",
    COOKIE_NAME: "access_token",
    COOKIE_HTTP_ONLY: "true",
    COOKIE_SAME_SITE: "lax",
    COOKIE_PATH: "/",
    COOKIE_SHORT_EXPIRY: "900000",
    COOKIE_LONG_EXPIRY: "604800000",
    EMAIL_HOST: "localhost",
    EMAIL_SERVICE: "test",
    EMAIL_PORT: "587",
    USER_EMAIL: "test@example.com",
    USER_PASSWORD: "test-password",
    CLOUDINARY_CLOUD_NAME: "test",
    CLOUDINARY_API_KEY: "test",
    CLOUDINARY_API_SECRET: "test",
    METRICS_TOKEN: "integration-metrics-secret",
    // Every request here comes from 127.0.0.1; rate limits have their own tests.
    RATE_LIMIT_GLOBAL_MAX: "1000",
    RATE_LIMIT_EMAIL_MAX: "1000",
    RATE_LIMIT_ATTEMPT_MAX: "1000",
  });
  const [
    { app, httpServer },
    { router },
    { applyGlobalMiddleware },
    email,
    token,
    user,
    notification,
    otp,
    session,
  ] = await Promise.all([
    import("../src/server/app.js"),
    import("../src/api/index.js"),
    import("../src/middlewares/global.middleware.js"),
    import("../src/lib/email.lib.js"),
    import("../src/lib/token.lib.js"),
    import("../src/api/user/user.model.js"),
    import("../src/api/notification/notification.model.js"),
    import("../src/api/otp/otp.model.js"),
    import("../src/api/auth/session.model.js"),
  ]);
  UserModel = user.UserModel;
  NotificationModel = notification.NotificationModel;
  OtpModel = otp.OtpModel;
  SessionModel = session.SessionModel;
  setTestEmailSender = email.setTestEmailSender;
  generateToken = token.generateToken;
  setTestEmailSender(async (type, options) => {
    sent.push({ type, options });
    return true;
  });
  await mongoose.connect(mongo.getUri());
  applyGlobalMiddleware(app, router);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  server = httpServer;
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

const request = async (
  path,
  { method = "GET", body, form, cookie, authorization } = {},
) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    // fetch sets the multipart content type and boundary for FormData.
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await response.text();
  return {
    status: response.status,
    body:
      text && response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text)
        : text,
    cookie: response.headers.get("set-cookie"),
    cookies: response.headers.getSetCookie(),
  };
};

// The "name=value" part of the Set-Cookie header for one cookie.
const cookiePair = (result, name) =>
  result.cookies.find((header) => header.startsWith(`${name}=`))?.split(";")[0];

const makeUser = async (email) =>
  UserModel.create({
    firstName: "Test",
    lastName: "Person",
    email,
    password: await bcrypt.hash("password123", 4),
    isEmailVerified: true,
  });

const authCookie = (user) =>
  `access_token=${generateToken(user._id, "access", { tv: user.tokenVersion ?? 0 })}`;

test("HTTP smoke, global validation, and access cookies", async (t) => {
  await t.test("health and docs", async () => {
    assert.equal((await request("/health")).status, 200);
    assert.equal((await request("/health/details")).status, 401);
    assert.equal(
      (
        await request("/health/details", {
          authorization: "Bearer integration-metrics-secret",
        })
      ).status,
      200,
    );
    assert.equal((await request("/api-docs/")).status, 200);
    assert.equal((await request("/health?%24where=x")).status, 400);
    assert.equal(
      (
        await request("/api/v1/auth/forgot-password", {
          method: "POST",
          body: { email: "<script>alert(1)</script>" },
        })
      ).status,
      400,
    );
  });
  await t.test(
    "metrics require the operator token and use route templates",
    async () => {
      assert.equal((await request("/metrics")).status, 401);
      assert.equal(
        (await request("/metrics", { authorization: "Bearer wrong" })).status,
        401,
      );
      const result = await request("/metrics", {
        authorization: "Bearer integration-metrics-secret",
      });
      assert.equal(result.status, 200);
      assert.equal(result.body.errors.client > 0, true);
      assert.equal(
        result.body.requests.some(
          (item) => item.route === "/health/" && item.status === 200,
        ),
        true,
      );
      assert.doesNotMatch(
        JSON.stringify(result.body),
        /integration-metrics-secret|access_token/,
      );
    },
  );
  const user = await makeUser("auth@example.com");
  await t.test("cookie lifetime and invalid credentials", async () => {
    assert.equal(
      (
        await request(`/api/v1/users/${user.id}`, {
          cookie: "access_token=invalid",
        })
      ).status,
      401,
    );
    for (const [remember, seconds] of [
      [false, null],
      [true, 604800],
    ]) {
      const result = await request("/api/v1/auth/signin", {
        method: "POST",
        body: {
          email: user.email,
          password: "password123",
          isRemembered: remember,
        },
      });
      assert.equal(result.status, 200);
      const [access, refresh] = ["access_token=", "refresh_token="].map(
        (name) => result.cookies.find((header) => header.startsWith(name)),
      );
      // The access cookie lasts 15 minutes either way.
      assert.match(access, /Max-Age=900;/);
      assert.match(refresh, /HttpOnly/);
      assert.match(refresh, /Path=\/api\/v1\/auth;/);
      if (seconds) assert.match(refresh, /Max-Age=60479[89];/);
      else assert.doesNotMatch(refresh, /Max-Age|Expires/);
      assert.equal(
        (
          await request(`/api/v1/users/${user.id}`, {
            cookie: cookiePair(result, "access_token"),
          })
        ).status,
        200,
      );
    }
  });
  await t.test(
    "ownership, editable fields, and public response hashes",
    async () => {
      const other = await makeUser("other@example.com");
      const notification = await NotificationModel.create({
        user: other._id,
        message: "private",
      });
      const cookie = authCookie(user);
      assert.equal(
        (
          await request(`/api/v1/users/${other.id}`, {
            method: "PATCH",
            body: { firstName: "Changed" },
            cookie,
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await request(`/api/v1/users/${user.id}`, {
            method: "PATCH",
            body: { password: "plaintext", isEmailVerified: false },
            cookie,
          })
        ).status,
        400,
      );
      const updated = await request(`/api/v1/users/${user.id}`, {
        method: "PATCH",
        body: { firstName: "Updated" },
        cookie,
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.body.data.firstName, "Updated");
      const lister = await makeUser("lister@example.com");
      await UserModel.updateOne({ _id: lister._id }, { role: "admin" });
      for (const [path, viewer] of [
        ["/api/v1/users", lister],
        [`/api/v1/users/${user.id}`, user],
      ]) {
        const result = await request(path, { cookie: authCookie(viewer) });
        assert.equal(result.status, 200);
        assert.doesNotMatch(JSON.stringify(result.body), /password/);
      }
      assert.equal(
        (await request(`/api/v1/notifications/${other.id}`, { cookie })).status,
        403,
      );
      const ownerList = await request(`/api/v1/notifications/${other.id}`, {
        cookie: authCookie(other),
      });
      assert.equal(ownerList.status, 200);
      assert.equal(ownerList.body.data.length, 1);
      assert.equal(
        (
          await request(`/api/v1/notifications/${notification.id}`, {
            method: "PATCH",
            cookie,
          })
        ).status,
        404,
      );
      assert.equal(
        (
          await request(`/api/v1/notifications/${notification.id}`, {
            method: "PATCH",
            cookie: authCookie(other),
          })
        ).status,
        200,
      );
    },
  );
});

test("multipart profile updates check the owner, the avatar, and the text fields", async () => {
  const owner = await makeUser("uploader@example.com");
  const other = await makeUser("bystander@example.com");
  const cookie = authCookie(owner);
  const png = (bytes = 16) =>
    new Blob([new Uint8Array(bytes)], { type: "image/png" });
  const form = (fields, file) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.append(key, value);
    if (file) data.append("avatar", file, "avatar.png");
    return data;
  };
  const patch = (id, data) =>
    request(`/api/v1/users/${id}`, { method: "PATCH", form: data, cookie });

  // The upload itself is mocked: the middleware may only call it after every
  // field check has passed, so a rejected request must never reach it.
  const uploads = mock.method(
    cloudinary.uploader,
    "upload_stream",
    (options, callback) => {
      const stream = new PassThrough();
      setImmediate(() =>
        callback(null, {
          secure_url: "https://res.cloudinary.com/test/users/avatar",
        }),
      );
      return stream;
    },
  );

  const updated = await patch(owner.id, form({ firstName: "Uploaded" }, png()));
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.firstName, "Uploaded");
  assert.equal(
    updated.body.data.profilePicture,
    "https://res.cloudinary.com/test/users/avatar",
    "the uploaded image is stored after validation passes",
  );

  // Uploading to someone else's profile is refused before the file is read.
  const foreign = await patch(other.id, form({ firstName: "X" }, png()));
  assert.equal(foreign.status, 403);

  // The old client-chosen upload folder field is not accepted.
  const named = await patch(owner.id, form({ user: other.id }, png()));
  assert.equal(named.status, 400);

  // Global validation cannot see multipart fields, so the upload
  // middleware applies the same rules.
  const html = await patch(owner.id, form({ firstName: "<b>bold</b>" }));
  assert.equal(html.status, 400);
  assert.match(html.body.message, /HTML markup/);
  const unsafe = await patch(owner.id, form({ $where: "1" }));
  assert.equal(unsafe.status, 400);
  assert.match(unsafe.body.message, /Unsafe request field name/);

  const svg = new Blob(["<svg/>"], { type: "image/svg+xml" });
  const wrongType = await patch(owner.id, form({}, svg));
  assert.equal(wrongType.status, 400);
  assert.match(wrongType.body.message, /JPEG, PNG, or WebP/);

  const tooLarge = await patch(owner.id, form({}, png(5 * 1024 * 1024 + 1)));
  assert.equal(tooLarge.status, 413);
  assert.match(tooLarge.body.message, /5 MB or smaller/);

  const extraFile = form({});
  extraFile.append("document", png(), "document.png");
  assert.equal((await patch(owner.id, extraFile)).status, 400);

  // A non-editable text field rejects the request before the avatar is
  // uploaded — whether the field comes before or after the file.
  const uploadCount = uploads.mock.callCount();
  const badLast = await patch(
    owner.id,
    form({ email: "spoof@example.com" }, png()),
  );
  assert.equal(badLast.status, 400);
  assert.match(badLast.body.message, /non-editable/);
  const avatarFirst = form({}, png());
  avatarFirst.append("email", "spoof@example.com");
  const badFirst = await patch(owner.id, avatarFirst);
  assert.equal(badFirst.status, 400);
  assert.match(badFirst.body.message, /non-editable/);
  assert.equal(
    uploads.mock.callCount(),
    uploadCount,
    "a rejected request never uploads, no matter the field order",
  );

  const stored = await UserModel.findById(owner._id);
  assert.equal(stored?.firstName, "Uploaded");
  const untouched = await UserModel.findById(other._id);
  assert.equal(untouched?.firstName, "Test");
});

test("health details are for operators with the metrics token, not for users", async () => {
  const admin = await makeUser("health-admin@example.com");
  await UserModel.updateOne({ _id: admin._id }, { role: "admin" });
  const details = (options) => request("/health/details", options);

  // A signed-in user, even an admin, cannot read deployment details.
  assert.equal((await details({ cookie: authCookie(admin) })).status, 401);
  assert.equal(
    (await details({ authorization: "Bearer wrong-token" })).status,
    401,
  );

  const allowed = await details({
    authorization: "Bearer integration-metrics-secret",
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.data.database.status, "healthy");
  assert.equal(allowed.body.data.configured.jwt, true);
});

test("user list is admin only; user details are for the owner or an admin", async () => {
  const member = await makeUser("reader@example.com");
  const other = await makeUser("readee@example.com");
  const admin = await makeUser("reads-all@example.com");
  await UserModel.updateOne({ _id: admin._id }, { role: "admin" });
  const read = (path, actor) =>
    request(`/api/v1/users${path}`, { cookie: authCookie(actor) });

  // A regular user cannot list users or read someone else.
  assert.equal((await read("", member)).status, 403);
  assert.equal((await read(`/${other.id}`, member)).status, 403);

  // A user reads their own record, including their role.
  const own = await read(`/${member.id}`, member);
  assert.equal(own.status, 200);
  assert.equal(own.body.data.email, member.email);
  assert.equal(own.body.data.role, "user");

  // An admin lists everyone and reads anyone, roles included.
  const list = await read("", admin);
  assert.equal(list.status, 200);
  const listed = list.body.data.find((u) => u.email === other.email);
  assert.equal(listed.role, "user");
  const detail = await read(`/${other.id}`, admin);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.role, "user");
  assert.equal(
    (await read(`/${new mongoose.Types.ObjectId()}`, admin)).status,
    404,
  );

  // A demoted admin loses access at once.
  await UserModel.updateOne({ _id: admin._id }, { role: "user" });
  assert.equal((await read("", admin)).status, 403);
  assert.equal((await read(`/${other.id}`, admin)).status, 403);
});

test("user deletion requires the stored admin role", async () => {
  const member = await makeUser("member@example.com");
  const admin = await makeUser("admin@example.com");
  const target = await makeUser("target@example.com");
  await UserModel.updateOne({ _id: admin._id }, { role: "admin" });
  const remove = (id, actor) =>
    request(`/api/v1/users/${id}`, {
      method: "DELETE",
      cookie: authCookie(actor),
    });

  assert.equal(member.role, "user");
  assert.equal((await remove(target.id, member)).status, 403);
  assert.ok(await UserModel.exists({ _id: target._id }));

  assert.equal((await remove(target.id, admin)).status, 204);
  assert.equal(await UserModel.exists({ _id: target._id }), null);

  // A demotion applies to tokens that were issued while the user was admin.
  const adminCookie = authCookie(admin);
  await UserModel.updateOne({ _id: admin._id }, { role: "user" });
  const afterDemotion = await request(`/api/v1/users/${member.id}`, {
    method: "DELETE",
    cookie: adminCookie,
  });
  assert.equal(afterDemotion.status, 403);

  // Signup and profile updates cannot set a role.
  const signup = await request("/api/v1/auth/signup", {
    method: "POST",
    body: {
      firstName: "Eve",
      lastName: "Person",
      email: "eve@example.com",
      password: "password123",
      role: "admin",
    },
  });
  assert.equal(signup.status, 400);
  assert.equal(await UserModel.exists({ email: "eve@example.com" }), null);
  const promote = await request(`/api/v1/users/${member.id}`, {
    method: "PATCH",
    body: { role: "admin" },
    cookie: authCookie(member),
  });
  assert.equal(promote.status, 400);
  assert.equal((await UserModel.findById(member._id)).role, "user");
});

test("password reset links work once", async () => {
  const owner = await makeUser("reset-once@example.com");
  const requestLink = async () => {
    const forgot = await request("/api/v1/auth/forgot-password", {
      method: "POST",
      body: { email: owner.email },
    });
    assert.equal(forgot.status, 200);
    return sent.at(-1).options.resetToken;
  };
  const reset = (token, password) =>
    request("/api/v1/auth/reset-password", {
      method: "PATCH",
      body: { token, password },
    });
  const signin = (password) =>
    request("/api/v1/auth/signin", {
      method: "POST",
      body: { email: owner.email, password },
    });

  // Two links requested before either is used.
  const first = await requestLink();
  const second = await requestLink();

  assert.equal((await reset(first, "first-new-pass")).status, 200);
  assert.equal((await signin("first-new-pass")).status, 200);

  // Reusing the link, or using the older unused one, fails.
  const reused = await reset(first, "attacker-pass");
  assert.equal(reused.status, 400);
  assert.match(reused.body.message, /already been used/);
  assert.equal((await reset(second, "attacker-pass")).status, 400);
  assert.equal((await signin("first-new-pass")).status, 200);
  assert.equal((await signin("attacker-pass")).status, 401);

  // Two requests racing with the same link: exactly one succeeds.
  const racing = await requestLink();
  const statuses = (
    await Promise.all([
      reset(racing, "race-pass-a"),
      reset(racing, "race-pass-b"),
    ])
  )
    .map((r) => r.status)
    .sort();
  assert.deepEqual(statuses, [200, 400]);
});

test("sign-out and password reset revoke access tokens", async () => {
  const owner = await makeUser("revoke@example.com");
  const signin = async (password = "password123") => {
    const result = await request("/api/v1/auth/signin", {
      method: "POST",
      body: { email: owner.email, password },
    });
    assert.equal(result.status, 200);
    return result.cookie.split(";")[0];
  };
  const read = async (cookie) =>
    (await request(`/api/v1/users/${owner._id}`, { cookie })).status;
  const signout = (cookie) =>
    request("/api/v1/auth/signout", { method: "POST", cookie });

  // Sign-out ends every session, including a copy of the cookie and
  // another device.
  const laptop = await signin();
  const phone = await signin();
  assert.equal(await read(laptop), 200);
  const profile = await request(`/api/v1/users/${owner._id}`, {
    cookie: laptop,
  });
  assert.equal(JSON.stringify(profile.body).includes("tokenVersion"), false);
  assert.equal((await signout(laptop)).status, 200);
  assert.equal(await read(laptop), 401);
  assert.equal(await read(phone), 401);
  const ended = await request(`/api/v1/users/${owner._id}`, {
    cookie: phone,
  });
  assert.match(ended.body.message, /sign in again/);

  // A revoked token cannot sign out the newer session.
  const fresh = await signin();
  assert.equal((await signout(laptop)).status, 200);
  assert.equal(await read(fresh), 200);

  // A password reset ends existing sessions; the new password signs in.
  await request("/api/v1/auth/forgot-password", {
    method: "POST",
    body: { email: owner.email },
  });
  const reset = await request("/api/v1/auth/reset-password", {
    method: "PATCH",
    body: { token: sent.at(-1).options.resetToken, password: "after-reset" },
  });
  assert.equal(reset.status, 200);
  assert.equal(await read(fresh), 401);
  assert.equal(await read(await signin("after-reset")), 200);

  // Tokens issued before revocation existed carry no version.
  assert.equal(await read(`access_token=${generateToken(owner._id)}`), 401);

  // Deleting the user ends their sessions.
  const cookie = await signin("after-reset");
  await UserModel.deleteOne({ _id: owner._id });
  assert.equal(await read(cookie), 401);
});

test("users stored before tokenVersion existed can sign in and out", async () => {
  const legacy = await makeUser("legacy-session@example.com");
  await UserModel.collection.updateOne(
    { _id: legacy._id },
    { $unset: { tokenVersion: "" } },
  );
  const signin = await request("/api/v1/auth/signin", {
    method: "POST",
    body: { email: legacy.email, password: "password123" },
  });
  const cookie = signin.cookie.split(";")[0];
  const read = async () =>
    (await request(`/api/v1/users/${legacy._id}`, { cookie })).status;
  assert.equal(await read(), 200);
  assert.equal(
    (await request("/api/v1/auth/signout", { method: "POST", cookie })).status,
    200,
  );
  assert.equal(await read(), 401);
  const stored = await UserModel.collection.findOne({ _id: legacy._id });
  assert.equal(stored.tokenVersion, 1);
});

test("refresh tokens rotate, work once, and end every session when reused", async () => {
  const owner = await makeUser("refresh@example.com");
  const signin = async (password = "password123") => {
    const result = await request("/api/v1/auth/signin", {
      method: "POST",
      body: { email: owner.email, password, isRemembered: true },
    });
    assert.equal(result.status, 200);
    return {
      access: cookiePair(result, "access_token"),
      refresh: cookiePair(result, "refresh_token"),
    };
  };
  const refresh = (cookie) =>
    request("/api/v1/auth/refresh", { method: "POST", cookie });
  const read = async (cookie) =>
    (await request(`/api/v1/users/${owner._id}`, { cookie })).status;

  assert.equal((await refresh()).status, 401);

  // Sessions expire on their own: MongoDB removes them at expiresAt.
  await SessionModel.init();
  const indexes = await SessionModel.collection.indexes();
  assert.equal(
    indexes.some(
      (index) => index.key.expiresAt === 1 && index.expireAfterSeconds === 0,
    ),
    true,
  );

  // Each refresh gives a new access token and a new refresh token.
  const laptop = await signin();
  const phone = await signin();
  const first = await refresh(laptop.refresh);
  assert.equal(first.status, 200);
  const second = await refresh(cookiePair(first, "refresh_token"));
  assert.equal(second.status, 200);
  assert.equal(await read(cookiePair(second, "access_token")), 200);

  // The first refresh token was used two rotations ago: someone copied it.
  // Every session of the user ends, on every device.
  const reused = await refresh(laptop.refresh);
  assert.equal(reused.status, 401);
  assert.match(reused.body.message, /sign in again/);
  assert.equal(await read(cookiePair(second, "access_token")), 401);
  assert.equal(
    (await refresh(cookiePair(second, "refresh_token"))).status,
    401,
  );
  assert.equal((await refresh(phone.refresh)).status, 401);
  assert.equal(await read(phone.access), 401);

  // Two tabs refreshing at once with the same token both keep the session.
  // Only one response sets a new refresh cookie.
  const tab = await signin();
  const racing = await Promise.all([
    refresh(tab.refresh),
    refresh(tab.refresh),
  ]);
  assert.deepEqual(
    racing.map((r) => r.status),
    [200, 200],
  );
  const rotated = racing.filter((r) => cookiePair(r, "refresh_token"));
  assert.equal(rotated.length, 1);
  for (const r of racing)
    assert.equal(await read(cookiePair(r, "access_token")), 200);
  assert.equal(
    (await refresh(cookiePair(rotated[0], "refresh_token"))).status,
    200,
  );

  // Sign-out works with only the refresh cookie (the access token may have
  // expired), clears both cookies, and ends every session.
  const device = await signin();
  const other = await signin();
  const signout = await request("/api/v1/auth/signout", {
    method: "POST",
    cookie: device.refresh,
  });
  assert.equal(signout.status, 200);
  assert.match(cookiePair(signout, "access_token"), /^access_token=$/);
  assert.match(cookiePair(signout, "refresh_token"), /^refresh_token=$/);
  assert.equal((await refresh(device.refresh)).status, 401);
  assert.equal((await refresh(other.refresh)).status, 401);
  assert.equal(await read(device.access), 401);

  // A password reset ends refresh sessions too.
  const beforeReset = await signin();
  await request("/api/v1/auth/forgot-password", {
    method: "POST",
    body: { email: owner.email },
  });
  const reset = await request("/api/v1/auth/reset-password", {
    method: "PATCH",
    body: { token: sent.at(-1).options.resetToken, password: "after-reset" },
  });
  assert.equal(reset.status, 200);
  assert.equal((await refresh(beforeReset.refresh)).status, 401);

  // Deleting the user ends their sessions.
  const last = await signin("after-reset");
  await UserModel.deleteOne({ _id: owner._id });
  assert.equal((await refresh(last.refresh)).status, 401);
});

test("recovery tokens, OTP consumption, and delivery cleanup", async (t) => {
  const user = await makeUser("recovery@example.com");
  await t.test("JWT purposes and expiry", async () => {
    assert.equal(
      (
        await request("/api/v1/auth/forgot-password", {
          method: "POST",
          body: { email: user.email },
        })
      ).status,
      200,
    );
    const reset = sent.at(-1).options.resetToken;
    assert.equal(
      (
        await request(`/api/v1/users/${user.id}`, {
          cookie: `access_token=${reset}`,
        })
      ).status,
      401,
    );
    for (const token of [
      "invalid",
      authCookie(user).split("=")[1],
      generateToken(user._id, "email-verification"),
    ]) {
      assert.notEqual(
        (
          await request("/api/v1/auth/reset-password", {
            method: "PATCH",
            body: { token, password: "newpassword" },
          })
        ).status,
        200,
      );
    }
    const jwt = (await import("jsonwebtoken")).default;
    const expired = jwt.sign(
      { id: user.id, purpose: "password-reset" },
      process.env.JWT_SECRET_KEY,
      { expiresIn: -1 },
    );
    assert.notEqual(
      (
        await request("/api/v1/auth/reset-password", {
          method: "PATCH",
          body: { token: expired, password: "newpassword" },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request("/api/v1/auth/reset-password", {
          method: "PATCH",
          body: { token: reset, password: "newpassword" },
        })
      ).status,
      200,
    );
    const signup = await request("/api/v1/auth/signup", {
      method: "POST",
      body: {
        firstName: "Fresh",
        lastName: "Person",
        email: "fresh@example.com",
        password: "password123",
      },
    });
    assert.equal(signup.status, 201);
    const verification = sent.at(-1).options.verificationToken;
    assert.equal(
      (await request(`/api/v1/email/verify-email/${generateToken(user._id)}`))
        .status,
      401,
    );
    assert.equal(
      (await request(`/api/v1/email/verify-email/${verification}`)).status,
      200,
    );
  });
  await t.test(
    "OTP expires and is consumed once under concurrency",
    async () => {
      const hash = await bcrypt.hash("123456", 4);
      await OtpModel.create({
        userId: user._id,
        otpHash: hash,
        expiresAt: new Date(Date.now() - 1000),
      });
      assert.equal(
        (
          await request("/api/v1/otp/verify", {
            method: "POST",
            body: { email: user.email, otp: "123456" },
          })
        ).status,
        400,
      );
      await OtpModel.create({
        userId: user._id,
        otpHash: hash,
        expiresAt: new Date(Date.now() + 60000),
      });
      const results = await Promise.all(
        Array.from({ length: 2 }, () =>
          request("/api/v1/otp/verify", {
            method: "POST",
            body: { email: user.email, otp: "123456" },
          }),
        ),
      );
      assert.deepEqual(results.map((item) => item.status).sort(), [200, 400]);
      assert.equal(
        (
          await request("/api/v1/otp/verify", {
            method: "POST",
            body: { email: user.email, otp: "123456" },
          })
        ).status,
        400,
      );
    },
  );
  await t.test("failed email leaves no signup user or OTP", async () => {
    setTestEmailSender(async () => {
      throw new Error("delivery failed");
    });
    try {
      assert.equal(
        (
          await request("/api/v1/auth/signup", {
            method: "POST",
            body: {
              firstName: "Test",
              lastName: "Person",
              email: "failed@example.com",
              password: "password123",
            },
          })
        ).status,
        500,
      );
      assert.equal(
        await UserModel.countDocuments({ email: "failed@example.com" }),
        0,
      );
      assert.equal(
        (
          await request("/api/v1/otp/send", {
            method: "POST",
            body: { email: user.email },
          })
        ).status,
        500,
      );
      assert.equal(
        await OtpModel.countDocuments({
          userId: user._id,
          expiresAt: { $gt: new Date() },
        }),
        0,
      );
    } finally {
      setTestEmailSender(async (type, options) => {
        sent.push({ type, options });
        return true;
      });
    }
  });
});

test("validated endpoints answer 400 when the request has no JSON body", async () => {
  for (const path of ["/api/v1/auth/signin", "/api/v1/auth/signup"]) {
    const response = await request(path, { method: "POST" });
    assert.equal(response.status, 400);
    assert.match(response.body.message, /^Validation failed/);
  }
});
