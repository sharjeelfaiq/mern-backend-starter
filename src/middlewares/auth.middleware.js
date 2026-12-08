import createError from "http-errors";

import { userRepository } from "#api/user/user.repository.js";
import { env } from "#config/env.config.js";
import { handlePromise } from "#lib/promise.lib.js";
import { verifyToken } from "#lib/token.lib.js";

const { COOKIE_NAME } = env;

// Checks an access token and loads its user: a token stops working when the
// user is deleted or when sign-out or a password reset raises tokenVersion.
// Shared by HTTP routes and Socket.io connections. Throws 401.
export const authenticateAccessToken = async (token) => {
  if (!token)
    throw createError(401, "Token is missing in the authorization cookie.");

  const decoded = verifyToken(token);

  const user = await userRepository.findUserForAuth(decoded.id);
  if (!user || decoded.tv !== user.tokenVersion)
    throw createError(401, "Your session has ended. Please sign in again.");

  return decoded;
};

export const verifyAccessToken = handlePromise(async (req, _, next) => {
  req.user = await authenticateAccessToken(req.cookies[COOKIE_NAME]);
  next();
});

export const requireOwner = (paramName) => (req, _res, next) => {
  if (String(req.user?.id) !== String(req.params[paramName])) {
    throw createError(403, "Access denied.");
  }
  next();
};

// Lets through the user named by the route parameter, or a user whose
// stored role is `role` (read from the database, like verifyAuthRole).
export const requireOwnerOrRole = (paramName, role) =>
  handlePromise(async (req, _, next) => {
    if (!req.user?.id) throw createError(401, "Authentication required.");
    if (String(req.user.id) === String(req.params[paramName])) return next();

    const user = await userRepository.findUserById(req.user.id);
    if (!user) throw createError(401, "Authentication required.");
    if (user.role !== role) throw createError(403, "Access denied.");

    next();
  });

// Reads the role from the database on each request, so a promotion or
// demotion takes effect immediately and access tokens carry no role.
export const verifyAuthRole = (authorizedRole) =>
  handlePromise(async (req, _, next) => {
    if (!req.user?.id) throw createError(401, "Authentication required.");

    const user = await userRepository.findUserById(req.user.id);
    if (!user) throw createError(401, "Authentication required.");

    if (user.role !== authorizedRole)
      throw createError(403, `Access denied: ${authorizedRole} role required.`);

    next();
  });
