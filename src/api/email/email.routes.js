import express from "express";

import { emailSendLimit } from "#middlewares/rateLimit.middleware.js";
import { emailController } from "./email.controller.js";

export const emailRoutes = express.Router();

emailRoutes
  .get("/verify-email/:verificationToken", emailController.verify)
  .post(
    "/send-verification-email",
    emailSendLimit("send-verification-email"),
    emailController.send,
  );
