import { createClient } from "redis";

import { env } from "#config/env.config.js";
import { logger } from "#lib/logger.lib.js";

const { REDIS_URL } = env;

// Connection attempts at startup before giving up with an error.
const STARTUP_ATTEMPTS = 5;

const connectRedis = async (url) => {
  let isConnected = false;
  const client = createClient({
    url,
    // While Redis is unreachable, commands fail at once instead of waiting
    // in a queue, so requests are not held until Redis comes back.
    disableOfflineQueue: true,
    socket: {
      reconnectStrategy: (retries, cause) => {
        if (!isConnected && retries >= STARTUP_ATTEMPTS)
          // The URL is left out: it may contain a password.
          return new Error(
            `Could not connect to Redis (REDIS_URL): ${cause?.message}`,
          );
        return Math.min(100 * 2 ** retries, 3000);
      },
    },
  });
  client.on("error", (error) => logger.error(`Redis: ${error.message}`));
  await client.connect();
  isConnected = true;
  return client;
};

// Set only when REDIS_URL is. Startup waits for the connection, so the rate
// limiters can use it from the first request. Like an invalid setting in
// env.config.js, an unreachable Redis stops the process with exit code 1.
export const redisClient = REDIS_URL
  ? await connectRedis(REDIS_URL).catch((error) => {
      logger.error(error.message);
      process.exit(1);
    })
  : null;

export const closeRedis = async () => {
  if (redisClient?.isOpen) await redisClient.close();
};
