import express from "express";

import { userController } from "./user.controller.js";
import { uploadFile } from "#middlewares/upload.middleware.js";
import {
  requireOwner,
  requireOwnerOrRole,
  verifyAuthRole,
} from "#middlewares/auth.middleware.js";

export const userRoutes = express.Router();

userRoutes
  // Only admins list users; a user reads their own record, an admin any.
  // So `role` and email are only ever shown to the user or an admin.
  .get("/", verifyAuthRole("admin"), userController.getAll)
  .get("/:id", requireOwnerOrRole("id", "admin"), userController.getById)
  .patch("/:id", requireOwner("id"), uploadFile, userController.updateById)
  .delete("/:id", verifyAuthRole("admin"), userController.deleteById);
