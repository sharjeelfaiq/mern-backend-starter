import "colors";
import mongoose from "mongoose";
import { env } from "#config/env.config.js";
import { logger } from "./logger.lib.js";

let isConnected = false;

const { DATABASE_URI } = env;
const db = mongoose.connection;

const onConnectionError = (err) => {
  logger.error(`MongoDB connection error: ${err.message}`);
};

const onDisconnected = () => {
  logger.error("MongoDB disconnected".red.bold);
  isConnected = false;
};

const onSigint = async () => {
  await db.close();
  logger.info("MongoDB connection closed".red.bold);
  process.exit(0);
};

const registerConnectionListeners = () => {
  if (!db.listeners("error").includes(onConnectionError)) {
    db.on("error", onConnectionError);
  }
  if (!db.listeners("disconnected").includes(onDisconnected)) {
    db.on("disconnected", onDisconnected);
  }
  if (!process.listeners("SIGINT").includes(onSigint)) {
    process.on("SIGINT", onSigint);
  }
};

export const connectDatabase = async () => {
  if (isConnected) {
    logger.warn("Using existing MongoDB connection".yellow.bold);
    return;
  }

  const connection = await mongoose.connect(DATABASE_URI, {
    serverSelectionTimeoutMS: 8000,
  });

  isConnected = !!connection.connections[0].readyState;
  registerConnectionListeners();
};
