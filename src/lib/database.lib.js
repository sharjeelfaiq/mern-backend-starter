import "colors";
import mongoose from "mongoose";
import { env } from "#config/env.config.js";
import { logger } from "./logger.lib.js";

let isConnected = false;

const { DATABASE_URI } = env;

const onError = (err) => {
  logger.error(`MongoDB connection error: ${err.message}`);
};

const onDisconnected = () => {
  logger.error("MongoDB disconnected".red.bold);
  isConnected = false;
};

const onSigint = async () => {
  await mongoose.connection.close();
  logger.info("MongoDB connection closed".red.bold);
  process.exit(0);
};

// Adds a listener unless this same function is already registered, so a reconnect
// after "disconnected" does not log each error twice or add a second SIGINT handler.
const addOnce = (emitter, event, listener) => {
  if (!emitter.listeners(event).includes(listener)) emitter.on(event, listener);
};

// Startup errors reach start().catch(exitOnStartupError) in src/app.js, which logs them once.
export const connectDatabase = async () => {
  if (isConnected) {
    logger.warn("Using existing MongoDB connection".yellow.bold);
    return;
  }

  const connection = await mongoose.connect(DATABASE_URI, {
    serverSelectionTimeoutMS: 8000,
  });

  isConnected = !!connection.connections[0].readyState;

  const db = mongoose.connection;
  addOnce(db, "error", onError);
  addOnce(db, "disconnected", onDisconnected);
  addOnce(process, "SIGINT", onSigint);
};
