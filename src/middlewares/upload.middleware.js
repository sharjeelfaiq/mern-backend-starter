import createError from "http-errors";
import multer from "multer";

import { env } from "#config/env.config.js";
import { storage } from "#lib/cloudinary.lib.js";
import { rejectUnsafeKeys } from "#middlewares/validation.middleware.js";

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_AVATAR_MB = 5;

const parseForm = multer({
  storage: env.NODE_ENV === "test" ? multer.memoryStorage() : storage,
  limits: { fileSize: MAX_AVATAR_MB * 1024 * 1024 },
  // A quick check on the declared type, for a clear error before uploading.
  // Cloudinary checks the file content itself (see AVATAR_FORMATS).
  fileFilter: (_req, file, callback) => {
    if (AVATAR_TYPES.includes(file.mimetype)) return callback(null, true);
    callback(createError(400, "Avatar must be a JPEG, PNG, or WebP image."));
  },
}).fields([{ name: "avatar", maxCount: 1 }]);

const toHttpError = (error) => {
  if (!(error instanceof multer.MulterError)) return error;
  if (error.code === "LIMIT_FILE_SIZE") {
    return createError(413, `Avatar must be ${MAX_AVATAR_MB} MB or smaller.`);
  }
  return createError(400, error.message);
};

/**
 * Parses a multipart profile update with an optional `avatar` image. Global
 * validation runs before multipart bodies are parsed, so the text fields are
 * checked here with the same rules (no HTML, no unsafe field names).
 * @type {import("express").RequestHandler}
 */
export const uploadFile = (req, res, next) => {
  parseForm(req, res, (error) => {
    if (error) return next(toHttpError(error));
    try {
      rejectUnsafeKeys(req.body);
    } catch (validationError) {
      return next(validationError);
    }
    next();
  });
};
