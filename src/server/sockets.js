import { Server as SocketIOServer } from "socket.io";

import { env } from "#config/env.config.js";
import { logger } from "#lib/logger.lib.js";
import { allowedOrigins } from "#config/origins.config.js";
import { authenticateAccessToken } from "#middlewares/auth.middleware.js";

const { COOKIE_NAME } = env;

/** @type {SocketIOServer | null} */
let io = null;

const userRoom = (userId) => `user:${userId}`;

const readCookie = (header, name) => {
  for (const part of String(header ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
};

// WebSocket upgrades are not covered by CORS, so a page on another site
// could open a socket with the user's cookie. Refuse browser origins that
// are not allowed; clients without Origin (servers, scripts) still need a
// valid access cookie.
const isAllowedOrigin = (origin) => !origin || allowedOrigins.includes(origin);

/**
 * Starts Socket.io on the HTTP server. Only signed-in users can connect,
 * with the same access cookie and session checks as protected routes. Each
 * socket joins a private room for its user.
 * @param {import("http").Server} httpServer
 */
export const createSocketServer = (httpServer) => {
  const server = new SocketIOServer(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
    allowRequest: (req, callback) =>
      callback(null, isAllowedOrigin(req.headers.origin)),
  });

  server.use(async (socket, next) => {
    try {
      const token = readCookie(socket.handshake.headers.cookie, COOKIE_NAME);
      socket.data.user = await authenticateAccessToken(token);
      next();
    } catch (error) {
      logger.error(`socket -> ${error.message}`);
      next(
        new Error(
          error.status === 401 ? error.message : "Authentication failed.",
        ),
      );
    }
  });

  server.on("connection", (socket) => {
    const userId = String(socket.data.user.id);
    socket.join(userRoom(userId));
    logger.info(`socket -> connected (socket id: ${socket.id})`);

    socket.on("disconnect", (reason) => {
      logger.info(`socket -> disconnected (reason: ${reason})`);
    });
  });

  io = server;
  return server;
};

/** Stops the server started by createSocketServer, if any. */
export const closeSocketServer = async () => {
  const server = io;
  io = null;
  if (server) await server.close();
};

/**
 * Sends an event to every open socket of one user. Does nothing when
 * Socket.io is not running.
 * @param {unknown} userId
 * @param {string} event
 * @param {unknown} payload
 */
export const emitToUser = (userId, event, payload) => {
  io?.to(userRoom(String(userId))).emit(event, payload);
};

/**
 * Closes every open socket of one user, for example after sign-out.
 * @param {unknown} userId
 */
export const disconnectUser = (userId) => {
  io?.in(userRoom(String(userId))).disconnectSockets(true);
};
