import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import createError from "http-errors";

import { env } from "#config/env.config.js";
import { logger } from "#lib/logger.lib.js";

const { JWT_SECRET_KEY, JWT_SHORT_EXPIRY } = env;

/**
 * @param {unknown} userId
 * @param {string} [purpose]
 * @param {object} [claims]
 * @param {string | number} [expiresIn] Seconds, or a duration such as "15m".
 */
export const generateToken = (
  userId,
  purpose = "access",
  claims = {},
  expiresIn = JWT_SHORT_EXPIRY,
) => {
  try {
    return jwt.sign({ ...claims, id: userId, purpose }, JWT_SECRET_KEY, {
      expiresIn,
    });
  } catch (error) {
    logger.error(`An error occurred while generating the token: ${error}.`);
    throw createError(500, "An error occurred while generating the token.");
  }
};

export const verifyToken = (token, purpose = "access") => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET_KEY);
    if (decoded.purpose !== purpose) throw new Error("Wrong token purpose");
    return decoded;
  } catch (error) {
    logger.error(`An error occurred while decoding the token: ${error}.`);
    throw createError(401, "An error occurred while decoding the token.");
  }
};

// Short keyed fingerprint of a stored password hash. A password reset token
// carries it, so the token stops working once the password changes. The
// HMAC key keeps the token from revealing anything about the hash.
export const passwordFingerprint = (passwordHash) =>
  crypto
    .createHmac("sha256", JWT_SECRET_KEY)
    .update(String(passwordHash))
    .digest("base64url")
    .slice(0, 22);
