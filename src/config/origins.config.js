import { env } from "#config/env.config.js";

const { CORS_ORIGINS, FRONTEND_URL, BACKEND_URL } = env;

// Reduce "https://app.example.com/" or ".../path" to "https://app.example.com".
// Throws on anything that is not an http(s) URL, so a typo stops startup
// instead of silently allowing or blocking the wrong site.
export const toOrigin = (value) => {
  const url = new URL(value.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Not an http(s) origin: ${value}`);
  }
  return url.origin;
};

export const parseOrigins = (list, fallback) => {
  const entries = list
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return [...new Set((entries.length ? entries : [fallback]).map(toOrigin))];
};

const loadAllowedOrigins = () => {
  try {
    return parseOrigins(CORS_ORIGINS, FRONTEND_URL);
  } catch (error) {
    throw new Error(
      `Invalid CORS_ORIGINS "${CORS_ORIGINS}": each entry must be an http(s) URL such as https://app.example.com (${error.message})`,
    );
  }
};

// Sites allowed to call the API from a browser with credentials (CORS).
export const allowedOrigins = loadAllowedOrigins();

// Sites allowed to send state-changing requests (CSRF check). Adds the API's
// own origin so Swagger UI served from /api-docs keeps working.
export const trustedWriteOrigins = [
  ...new Set([...allowedOrigins, toOrigin(BACKEND_URL)]),
];
