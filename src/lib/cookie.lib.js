import { env } from "#config/env.config.js";

const {
  NODE_ENV,
  COOKIE_HTTP_ONLY,
  COOKIE_SAME_SITE,
  COOKIE_SHORT_EXPIRY,
  COOKIE_PATH,
} = env;

// The refresh cookie is sent only to the auth routes that read it: refresh
// and sign-out (`src/api/index.js` mounts the auth routes here).
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

export const getCookieOptions = () => ({
  httpOnly: COOKIE_HTTP_ONLY, // Important:  Prevent client-side JavaScript access
  secure: NODE_ENV === "production", // Send only over HTTPS in production
  sameSite: COOKIE_SAME_SITE, // Prevent CSRF attacks
  maxAge: Number(COOKIE_SHORT_EXPIRY),
  path: COOKIE_PATH, // Cookie is valid for the entire domain
});

// Always HTTP-only. A remembered session's cookie lasts until the session
// expires; otherwise it is a browser-session cookie, gone when the browser
// closes.
/** @param {{ isRemembered?: boolean, expiresAt?: Date }} [refresh] */
export const getRefreshCookieOptions = ({ isRemembered, expiresAt } = {}) => ({
  httpOnly: true,
  secure: NODE_ENV === "production",
  sameSite: COOKIE_SAME_SITE,
  path: REFRESH_COOKIE_PATH,
  ...(isRemembered && expiresAt
    ? { maxAge: Math.max(0, expiresAt.getTime() - Date.now()) }
    : {}),
});
