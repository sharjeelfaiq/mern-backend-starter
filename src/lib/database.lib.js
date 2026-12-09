import "colors";
import mongoose from "mongoose";
import { env } from "#config/env.config.js";
import { logger } from "./logger.lib.js";

let isConnected = false;
let listenersRegistered = false;

const { DATABASE_URI } = env;

// The listeners must be registered exactly once for the process lifetime:
// reconnecting after a disconnect previously stacked duplicate "error" /
// "disconnected" / SIGINT handlers (each event logged N times, eventually
// tripping MaxListenersExceededWarning).
function registerConnectionListeners(db) {
  if (listenersRegistered) return;
  listenersRegistered = true;

  db.on("error", (err) => {
    logger.error(`MongoDB connection error: ${err.message}`);
  });

  db.on("disconnected", () => {
    logger.error("MongoDB disconnected".red.bold);
    isConnected = false;
  });

  process.on("SIGINT", async () => {
    await db.close();
    logger.info("MongoDB connection closed".red.bold);
    process.exit(0);
  });
}

// Plain async function: connection errors reach start().catch(exitOnStartupError)
// in src/app.js once, instead of being double-logged through handlePromise.
export async function connectDatabase() {
  if (isConnected) {
    logger.warn("Using existing MongoDB connection".yellow.bold);
    return;
  }

  const connection = await mongoose.connect(DATABASE_URI, {
    serverSelectionTimeoutMS: 8000,
  });

  isConnected = !!connection.connections[0].readyState;

  registerConnectionListeners(mongoose.connection);
}
