import express from "express";

import { healthController } from "./health.controller.js";
import { requireOperatorToken } from "#lib/metrics.lib.js";

export const healthRoutes = express.Router();

healthRoutes
  .get("/", healthController.checkHealth)
  // Deployment details are for operators only, not for signed-in users.
  .get("/details", requireOperatorToken, healthController.checkDetailedHealth);
