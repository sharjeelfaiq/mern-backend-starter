import createError from "http-errors";
import multer from "multer";

import { uploadAvatar } from "#lib/cloudinary.lib.js";
import { rejectUnsafeKeys } from "#middlewares/validation.middleware.js";

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_AVATAR_MB = 5;
const EDITABLE_FIELDS = ["firstName", "lastName", "username"];

const parseForm = multer({
  storage: multer.memoryStorage(),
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
 * Parses a multipart profile update with an optional `avatar` image into
 * memory and validates every field before anything is uploaded. Global
 * validation runs before multipart bodies are parsed, so the text fields are
 * checked here with the same rules (no HTML, no unsafe field names) plus the
 * editable-field set. Only after all checks pass is the avatar buffer
 * uploaded to Cloudinary, so a rejected request never changes the stored
 * avatar — no matter where the image appears in the form.
 * @type {import("express").RequestHandler}
 */
export const uploadFile = (req, res, next) => {
  parseForm(req, res, (error) => {
    if (error) return next(toHttpError(error));
    try {
      rejectUnsafeKeys(req.body);
      if (Object.keys(req.body).some((key) => !EDITABLE_FIELDS.includes(key))) {
        throw createError(400, "Profile contains non-editable fields");
      }
    } catch (validationError) {
      return next(validationError);
    }

    const avatar = req.files?.avatar?.[0];
    if (!avatar) return next();

    uploadAvatar(req, avatar.buffer).then(
      (secureUrl) => {
        // The service reads the uploaded URL from `file.path`, the same
        // contract the Cloudinary storage engine provided before.
        avatar.path = secureUrl;
        next();
      },
      (uploadError) => next(uploadError),
    );
  });
};
