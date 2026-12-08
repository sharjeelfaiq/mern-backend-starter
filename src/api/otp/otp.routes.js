import express from "express";

import {
  attemptLimit,
  emailSendLimit,
} from "#middlewares/rateLimit.middleware.js";
import { otpController } from "./otp.controller.js";

export const otpRoutes = express.Router();

otpRoutes
  .post("/send", emailSendLimit(), otpController.send)
  .post("/verify", attemptLimit(), otpController.verify);
