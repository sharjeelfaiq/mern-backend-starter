import mongoose from "mongoose";
import createError from "http-errors";

import { env } from "#config/env.config.js";
import { logger } from "#lib/logger.lib.js";

const {
  PORT,
  USER_EMAIL,
  BACKEND_URL,
  FRONTEND_URL,
  DATABASE_URI,
  USER_PASSWORD,
  JWT_SECRET_KEY,
  CLOUDINARY_API_KEY,
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_SECRET,
} = env;

const HIGH_MEMORY_MB = 500;

// Shared health probe for /health and /health/details: both endpoints must
// agree on database and memory status, so the checks live in one place.
const checkSystem = async () => {
  let dbStatus = "disconnected";
  let dbResponseTime = null;

  try {
    if (mongoose.connection.readyState === 1) {
      const dbStart = Date.now();
      await mongoose.connection.db?.admin().ping();
      dbResponseTime = Date.now() - dbStart;
      dbStatus = "healthy";
    }
  } catch (error) {
    logger.error(`Database health check failed: ${error}`);
    dbStatus = "error";
  }

  const memoryMB = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
  const memoryStatus = memoryMB > HIGH_MEMORY_MB ? "high" : "normal";

  if (dbStatus !== "healthy" || memoryStatus !== "normal") {
    throw createError(503, "System degraded");
  }

  return { dbStatus, dbResponseTime, memoryMB, memoryStatus };
};

export const healthService = {
  checkHealth: async () => {
    await checkSystem();

    return {
      status: "success",
      message: "System operational",
    };
  },

  checkDetailedHealth: async () => {
    const startTime = Date.now();

    const { dbStatus, dbResponseTime, memoryMB, memoryStatus } =
      await checkSystem();

    const data = {
      port: PORT,
      timestamp: new Date().toISOString(),
      uptime: `${Math.floor(process.uptime())}s`,
      responseTime: `${Date.now() - startTime}ms`,
      environment: env.NODE_ENV === "production" ? "Production" : "Development",
      memory: {
        usage: `${memoryMB}MB`,
        status: memoryStatus,
      },
      database: {
        status: dbStatus,
        responseTime: dbResponseTime ? `${dbResponseTime}ms` : null,
      },
      urls: {
        backend: BACKEND_URL,
        frontend: FRONTEND_URL,
      },
      configured: {
        database: !!DATABASE_URI,
        jwt: !!JWT_SECRET_KEY,
        cloudinary: !!(
          CLOUDINARY_CLOUD_NAME &&
          CLOUDINARY_API_KEY &&
          CLOUDINARY_API_SECRET
        ),
        email: !!(USER_EMAIL && USER_PASSWORD),
      },
    };

    return {
      status: "success",
      message: "System operational",
      data,
    };
  },
};
