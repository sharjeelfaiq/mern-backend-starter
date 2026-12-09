import { cleanEnv, str, port, url, bool, makeValidator } from "envalid";

// true when the .env file in the working directory was actually loaded;
// false when it is missing (Docker/CI/tests set variables in the shell).
export let envFileLoaded = true;

try {
  process.loadEnvFile();
} catch (error) {
  // A missing .env is fine: Docker, CI and the tests set variables
  // in the environment instead. Anything else is a real problem.
  if (error.code !== "ENOENT") throw error;
  envFileLoaded = false;
}

const wholeNumber = (min) =>
  makeValidator((input) => {
    const value = Number(input);
    if (!Number.isInteger(value) || value < min) {
      throw new Error(`Expected a whole number of at least ${min}`);
    }
    return value;
  });
const positiveInt = wholeNumber(1);
const nonNegativeInt = wholeNumber(0);

const validators = {
  NODE_ENV: str({
    choices: ["development", "test", "production"],
    default: "development",
    desc: "Environment type",
  }),

  PORT: port({ devDefault: 8000 }),

  APP_NAME: str({
    default: "Express MongoDB Starter",
    desc: "Product name shown in emails",
  }),

  FRONTEND_URL: url({ desc: "Frontend URL" }),
  CORS_ORIGINS: str({
    default: "",
    desc: "Comma-separated browser origins allowed to call the API with credentials; empty means FRONTEND_URL only",
  }),
  BACKEND_URL: url({ desc: "Backend URL" }),
  TRUST_PROXY: nonNegativeInt({
    default: 0,
    desc: "Number of reverse proxies in front of the API; 0 trusts none",
  }),

  REDIS_URL: str({
    default: "",
    desc: "Optional. When set, rate limit counts are kept in Redis and shared by every instance",
  }),
  RATE_LIMIT_GLOBAL_MAX: positiveInt({
    default: 100,
    desc: "Requests per 15 minutes, per IP, across the whole API",
  }),
  RATE_LIMIT_WINDOW_MINUTES: positiveInt({ default: 15 }),
  RATE_LIMIT_EMAIL_MAX: positiveInt({
    default: 5,
    desc: "Requests per window, per IP and email, on routes that send email",
  }),
  RATE_LIMIT_ATTEMPT_MAX: positiveInt({
    default: 10,
    desc: "Requests per window, per IP, on sign-in, password reset, and OTP verify",
  }),

  DATABASE_URI: str({ desc: "MongoDB connection string" }),

  JWT_SECRET_KEY: str({ desc: "JWT secret key" }),
  JWT_SHORT_EXPIRY: str({
    desc: "Lifetime of access, verification, and password reset JWTs",
  }),

  COOKIE_NAME: str(),
  COOKIE_HTTP_ONLY: bool(),
  COOKIE_SAME_SITE: str({
    choices: ["strict", "lax", "none"],
  }),
  COOKIE_PATH: str(),
  COOKIE_SHORT_EXPIRY: str({ desc: "Access cookie Max-Age, in milliseconds" }),
  COOKIE_LONG_EXPIRY: str({
    desc: "Session lifetime from sign-in, in milliseconds; also the remembered refresh cookie Max-Age",
  }),
  REFRESH_COOKIE_NAME: str({ default: "refresh_token" }),

  EMAIL_HOST: str(),
  EMAIL_SERVICE: str(),
  EMAIL_PORT: port(),
  USER_EMAIL: str(),
  USER_PASSWORD: str(),

  CLOUDINARY_CLOUD_NAME: str({ desc: "Cloudinary cloud name" }),
  CLOUDINARY_API_KEY: str({ desc: "Cloudinary API key" }),
  CLOUDINARY_API_SECRET: str({ desc: "Cloudinary API secret" }),
  METRICS_TOKEN: str({ default: "" }),
  ERROR_TRACKING_DSN: str({
    default: "",
    desc: "Passed to the registered error reporter; nothing is sent without one",
  }),
};

export const env = cleanEnv(process.env, validators, {
  reporter: ({ errors }) => {
    const invalidVars = Object.keys(errors);

    if (invalidVars.length) {
      process.stderr.write(
        `Invalid environment variables:\n\n- ${invalidVars.join(
          "\n- ",
        )}\n\nFix them in your .env file.\n`,
      );
      process.exit(1);
    }
  },
});
