import express from "express";

import { signupDto, signinDto } from "./auth.dto.js";
import { validateDto } from "#middlewares/validation.middleware.js";
import {
  attemptLimit,
  emailSendLimit,
} from "#middlewares/rateLimit.middleware.js";
import { authController } from "./auth.controller.js";

export const authRoutes = express.Router();

authRoutes
  .post("/signup", validateDto(signupDto), authController.signup)
  .post(
    "/signin",
    attemptLimit(),
    validateDto(signinDto),
    authController.signin,
  )
  .post("/refresh", authController.refresh)
  .post("/signout", authController.signOut)
  .post("/forgot-password", emailSendLimit(), authController.forgotPassword)
  .patch("/reset-password", attemptLimit(), authController.resetPassword);
