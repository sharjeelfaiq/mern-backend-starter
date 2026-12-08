import createError from "http-errors";
import { ipKeyGenerator, MemoryStore, rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";

import { env } from "#config/env.config.js";
import { redisClient } from "#lib/redis.lib.js";

const {
  RATE_LIMIT_GLOBAL_MAX,
  RATE_LIMIT_WINDOW_MINUTES,
  RATE_LIMIT_EMAIL_MAX,
  RATE_LIMIT_ATTEMPT_MAX,
} = env;

// Redis keys start with this, then the limiter's name.
const KEY_PREFIX = "rl:";

const names = new Set();
const stores = [];

// Without REDIS_URL, counts live in this process's memory: they reset on
// restart and each instance counts on its own. With it, every instance
// shares one count per limiter, kept in Redis under `rl:<name>:`.
const createStore = (name) => {
  if (names.has(name))
    throw new Error(`A rate limiter named "${name}" already exists.`);
  names.add(name);

  const store = redisClient
    ? new RedisStore({
        prefix: `${KEY_PREFIX}${name}:`,
        sendCommand: (...args) => redisClient.sendCommand(args),
      })
    : new MemoryStore();
  stores.push(store);
  return store;
};

const clientIp = (req) => ipKeyGenerator(req.ip ?? "");

const requestEmail = (req) => {
  const email = req.body?.email;
  return typeof email === "string" ? email.trim().toLowerCase() : "";
};

// If Redis fails, these routes answer 500 rather than skip the limit, so
// sign-in and the email routes are never left unlimited.
const createLimiter = ({ name, limit, keyGenerator }) =>
  rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createStore(name),
    keyGenerator,
    handler: (_req, _res, next) =>
      next(createError(429, "Too many requests. Try again later.")),
  });

// Every request, per IP. If Redis fails, requests pass without this limit,
// so the rest of the API keeps working; the route limits still apply.
const globalLimit = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: RATE_LIMIT_GLOBAL_MAX,
    store: createStore("global"),
    passOnStoreError: true,
  });

// Routes that send email: limited per client IP and lowercased email, so one
// address cannot be flooded and one client cannot spam many addresses fast.
// `name` must be unique: it keeps each route's count separate.
const emailSendLimit = (name) =>
  createLimiter({
    name,
    limit: RATE_LIMIT_EMAIL_MAX,
    keyGenerator: (req) => `${clientIp(req)}|${requestEmail(req)}`,
  });

// Routes that check a secret (password, reset token, OTP): limited per IP.
const attemptLimit = (name) =>
  createLimiter({
    name,
    limit: RATE_LIMIT_ATTEMPT_MAX,
    keyGenerator: (req) => clientIp(req),
  });

// Tests call this to start each case with empty counters.
const resetRateLimits = async () => {
  if (!redisClient) {
    await Promise.all(stores.map((store) => store.resetAll?.()));
    return;
  }
  for await (const keys of redisClient.scanIterator({
    MATCH: `${KEY_PREFIX}*`,
  }))
    if (keys.length) await redisClient.del(keys);
};

export {
  attemptLimit,
  emailSendLimit,
  globalLimit,
  KEY_PREFIX,
  resetRateLimits,
};
