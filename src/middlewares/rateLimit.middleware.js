import createError from "http-errors";
import { ipKeyGenerator, MemoryStore, rateLimit } from "express-rate-limit";

import { env } from "#config/env.config.js";

const {
  RATE_LIMIT_WINDOW_MINUTES,
  RATE_LIMIT_EMAIL_MAX,
  RATE_LIMIT_ATTEMPT_MAX,
} = env;

// Counts live in this process's memory. They reset on restart and are not
// shared between instances; use a shared store (for example Redis) when the
// API runs on more than one instance.
const stores = [];

const clientIp = (req) => ipKeyGenerator(req.ip ?? "");

const requestEmail = (req) => {
  const email = req.body?.email;
  return typeof email === "string" ? email.trim().toLowerCase() : "";
};

const createLimiter = ({ limit, keyGenerator }) => {
  const store = new MemoryStore();
  stores.push(store);
  return rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store,
    keyGenerator,
    handler: (_req, _res, next) =>
      next(createError(429, "Too many requests. Try again later.")),
  });
};

// Routes that send email: limited per client IP and lowercased email, so one
// address cannot be flooded and one client cannot spam many addresses fast.
const emailSendLimit = () =>
  createLimiter({
    limit: RATE_LIMIT_EMAIL_MAX,
    keyGenerator: (req) => `${clientIp(req)}|${requestEmail(req)}`,
  });

// Routes that check a secret (password, reset token, OTP): limited per IP.
const attemptLimit = () =>
  createLimiter({
    limit: RATE_LIMIT_ATTEMPT_MAX,
    keyGenerator: (req) => clientIp(req),
  });

// Tests call this to start each case with empty counters.
const resetRateLimits = async () => {
  await Promise.all(stores.map((store) => store.resetAll()));
};

export { attemptLimit, emailSendLimit, resetRateLimits };
