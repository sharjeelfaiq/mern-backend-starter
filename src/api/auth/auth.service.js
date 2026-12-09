import createError from "http-errors";
import bcrypt from "bcryptjs";

import { env } from "#config/env.config.js";
import {
  generateToken,
  passwordFingerprint,
  verifyToken,
} from "#lib/token.lib.js";
import { sendEmail } from "#lib/email.lib.js";
import { logger } from "#lib/logger.lib.js";
import { disconnectUser } from "#server/sockets.js";
import { userRepository } from "../user/user.repository.js";
import { sessionRepository } from "./session.repository.js";

const { BACKEND_URL, FRONTEND_URL, COOKIE_LONG_EXPIRY } = env;

// Two browser tabs can refresh at the same moment with the same token. The
// one that loses the race gets a new access token (but no new refresh token)
// if it arrives this soon after the rotation, instead of being treated as a
// stolen token.
export const REFRESH_REUSE_GRACE_MS = 10_000;

const sessionEnded = () =>
  createError(401, "Your session has ended. Please sign in again.");

/**
 * @typedef {object} RefreshCookie
 * @property {string} token
 * @property {Date} expiresAt
 * @property {boolean} isRemembered
 */

/** @returns {RefreshCookie} */
const refreshTokenFor = (session) => {
  const secondsLeft = Math.floor(
    (session.expiresAt.getTime() - Date.now()) / 1000,
  );
  return {
    token: generateToken(
      String(session.user),
      "refresh",
      { sid: String(session._id), gen: session.generation },
      Math.max(1, secondsLeft),
    ),
    expiresAt: session.expiresAt,
    isRemembered: session.isRemembered,
  };
};

// Raises the user's tokenVersion if it is still tokenVersion, which ends
// every session, and closes the open sockets those sessions authenticated.
const revokeSessions = async (userId, tokenVersion) => {
  const result = await userRepository.revokeAccessTokens(userId, tokenVersion);
  if (result?.modifiedCount) disconnectUser(userId);
};

/**
 * @typedef {object} SignupInput
 * @property {string} firstName
 * @property {string} lastName
 * @property {string} email
 * @property {string} password
 * @property {string} [username]
 */

/**
 * @typedef {object} SigninInput
 * @property {string} [email]
 * @property {string} [username]
 * @property {string} password
 * @property {boolean} [isRemembered]
 */

export const authService = {
  /**
   * Registers a user and sends the email verification link. The user is
   * removed again if the token or the email cannot be produced.
   * @param {SignupInput} input
   * @returns {Promise<{ message: string }>}
   */
  signup: async ({ firstName, lastName, email, password, username }) => {
    const existingUser = await userRepository.findUserByEmail(email);
    if (existingUser)
      throw createError(400, "A user with this email already exists.");

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await userRepository.createUser(
      firstName,
      lastName,
      email,
      hashedPassword,
      username,
    );
    if (!newUser) throw createError(500, "Failed to create a new user.");

    const verificationToken = generateToken(newUser._id, "email-verification");
    if (!verificationToken) {
      await userRepository.deleteUserById(newUser._id);
      throw createError(500, "An error occurred while generating the token.");
    }

    let isEmailSent;
    try {
      isEmailSent = await sendEmail("verification-email", {
        email,
        subject: "Verify Your Email Address",
        verificationToken,
        BACKEND_URL,
      });
    } catch (error) {
      await userRepository.deleteUserById(newUser._id);
      throw error;
    }
    if (!isEmailSent) {
      await userRepository.deleteUserById(newUser._id);
      throw createError(
        500,
        "Failed to send the verification email. Please try again later.",
      );
    }

    return {
      message:
        "User registered successfully. Please verify your email address.",
    };
  },

  /**
   * Checks the credentials and starts a session: a short-lived access token
   * and a refresh token for this device.
   * @param {SigninInput} input
   * @returns {Promise<{ message: string, token: string, refresh: RefreshCookie, data: { id: unknown, name: string } }>}
   */
  signin: async ({ email, username, password, isRemembered }) => {
    const existingUser = await userRepository.findUserByEmailOrUsername({
      email,
      username,
    });
    if (!existingUser) throw createError(401, "Invalid email or password.");

    const isValid = await bcrypt.compare(password, existingUser.password);
    if (!isValid) throw createError(401, "Invalid email or password.");

    const isEmailVerified = existingUser.isEmailVerified;
    if (!isEmailVerified)
      throw createError(403, "Please verify your email address to sign in.");

    const tokenVersion = existingUser.tokenVersion ?? 0;
    const token = generateToken(existingUser._id, "access", {
      tv: tokenVersion,
    });
    if (!token) throw createError(500, "Token generation failed");

    const session = await sessionRepository.createSession({
      userId: existingUser._id,
      tokenVersion,
      isRemembered: Boolean(isRemembered),
      expiresAt: new Date(Date.now() + Number(COOKIE_LONG_EXPIRY)),
    });

    return {
      message: "Sign-in successful",
      token,
      refresh: refreshTokenFor(session),
      data: {
        id: existingUser._id,
        name: `${existingUser.firstName} ${existingUser.lastName}`,
      },
    };
  },

  /**
   * Swaps a refresh token for a new access token and a new refresh token.
   * Each refresh token works once. Using an older one again means it was
   * copied, so every session of the user ends.
   * @param {string | undefined} refreshToken Read from the refresh cookie.
   * @returns {Promise<{ message: string, token: string, refresh?: RefreshCookie }>}
   */
  refresh: async (refreshToken) => {
    if (!refreshToken) throw createError(401, "Refresh token is missing.");

    const decoded = verifyToken(refreshToken, "refresh");
    const now = new Date();

    let session = await sessionRepository.rotateSession(
      decoded.sid,
      decoded.id,
      decoded.gen,
      now,
    );
    const isRotated = Boolean(session);

    if (!isRotated) {
      session = await sessionRepository.findSessionById(decoded.sid);
      if (
        !session ||
        String(session.user) !== String(decoded.id) ||
        session.expiresAt <= now
      )
        throw sessionEnded();

      const lostRace =
        decoded.gen === session.generation - 1 &&
        session.rotatedAt instanceof Date &&
        now.getTime() - session.rotatedAt.getTime() < REFRESH_REUSE_GRACE_MS;
      if (!lostRace) {
        logger.warn(
          `Refresh token reuse for user ${decoded.id}; ending all sessions.`,
        );
        await revokeSessions(decoded.id, session.tokenVersion);
        throw sessionEnded();
      }
    }

    const user = await userRepository.findUserForAuth(decoded.id);
    if (!user || (user.tokenVersion ?? 0) !== session.tokenVersion)
      throw sessionEnded();

    return {
      message: "Session refreshed.",
      token: generateToken(decoded.id, "access", { tv: session.tokenVersion }),
      ...(isRotated ? { refresh: refreshTokenFor(session) } : {}),
    };
  },

  /**
   * Ends every session of the user, on all devices. The access token may
   * have expired, so the refresh token identifies the user when it can.
   * @param {string | undefined} accessToken Read from the access cookie.
   * @param {string | undefined} [refreshToken] Read from the refresh cookie.
   * @returns {Promise<{ message: string }>}
   */
  signOut: async (accessToken, refreshToken) => {
    if (!accessToken && !refreshToken) throw createError(400, "No token found");

    let userId;
    let tokenVersion;
    let refreshClaims = null;
    if (refreshToken) {
      try {
        refreshClaims = verifyToken(refreshToken, "refresh");
      } catch (error) {
        if (!accessToken) throw error;
      }
    }

    if (refreshClaims) {
      userId = refreshClaims.id;
      const session = await sessionRepository.findSessionById(
        refreshClaims.sid,
      );
      if (session && String(session.user) === String(userId))
        tokenVersion = session.tokenVersion;
    } else {
      const decoded = verifyToken(accessToken);
      userId = decoded.id;
      tokenVersion = decoded.tv;
    }

    // Only the version the token was issued for is revoked, so an already
    // revoked token cannot end newer sessions. Access tokens issued before
    // revocation existed carry no version and are already rejected.
    if (Number.isInteger(tokenVersion))
      await revokeSessions(userId, tokenVersion);

    return {
      message: "Sign-out successful.",
    };
  },

  /**
   * @param {{ email: string }} input
   * @returns {Promise<{ status: boolean, message: string }>}
   */
  forgotPassword: async ({ email }) => {
    const existingUser = await userRepository.findUserByEmail(email);
    if (!existingUser) throw createError(404, "User not found");

    // The fingerprint ties the token to the current password, so it works
    // once and stops working after any password change.
    const resetToken = generateToken(existingUser._id, "password-reset", {
      pwd: passwordFingerprint(existingUser.password),
    });
    if (!resetToken)
      throw createError(500, "Failed to generate password reset token.");

    const isEmailSent = await sendEmail("reset-password", {
      email,
      subject: "Password Reset Request",
      resetToken,
      FRONTEND_URL,
    });
    if (!isEmailSent)
      throw createError(
        500,
        "Failed to send the password reset email. Please try again later.",
      );

    return {
      status: true,
      message: "Password reset link sent to your email.",
    };
  },

  /**
   * @param {{ token: string, password: string }} input
   * @returns {Promise<{ status: boolean, message: string }>}
   */
  resetPassword: async ({ token, password }) => {
    const usedOrStale = () =>
      createError(
        400,
        "This password reset link has already been used or is no longer valid. Request a new one.",
      );

    const decoded = verifyToken(token, "password-reset");

    const existingUser = await userRepository.findUserWithPasswordById(
      decoded.id,
    );
    if (!existingUser) throw createError(404, "User not found");

    // Tokens issued before this check existed carry no fingerprint.
    if (
      typeof decoded.pwd !== "string" ||
      decoded.pwd !== passwordFingerprint(existingUser.password)
    )
      throw usedOrStale();

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const isUpdated = await userRepository.replacePasswordIfUnchanged(
      existingUser._id,
      existingUser.password,
      hashedPassword,
    );
    // Another request with the same token changed the password first.
    if (!isUpdated) throw usedOrStale();
    disconnectUser(existingUser._id);

    return {
      status: true,
      message: "Password has been reset successfully.",
    };
  },
};
