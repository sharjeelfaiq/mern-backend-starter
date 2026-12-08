import { v2 as cloudinary } from "cloudinary";
import createError from "http-errors";

import { env } from "#config/env.config.js";

const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } =
  env;

cloudinary.config({
  cloud_name: CLOUDINARY_CLOUD_NAME,
  api_key: CLOUDINARY_API_KEY,
  api_secret: CLOUDINARY_API_SECRET,
});

/** Image formats Cloudinary accepts for avatars, checked on the file itself. */
export const AVATAR_FORMATS = ["jpg", "png", "webp"];

/**
 * Cloudinary upload options for an avatar. The folder comes from the
 * signed-in user (`req.user`, set by verifyAccessToken), never from the
 * request body, so a user can only replace their own avatar. Each user has
 * one avatar: a new upload overwrites it and clears the cached copy.
 * @param {{ user?: { id?: unknown } }} req
 * @returns {import("cloudinary").UploadApiOptions}
 */
export const avatarUploadParams = (req) => {
  const userId = req.user?.id;
  if (!userId) throw createError(401, "Authentication required.");

  return {
    folder: `users/${userId}/avatar`,
    public_id: "avatar",
    resource_type: "image",
    allowed_formats: AVATAR_FORMATS,
    overwrite: true,
    invalidate: true,
  };
};

/**
 * Uploads an avatar buffer to the signed-in user's Cloudinary folder. The
 * upload is deferred until every validation has passed, so a request that
 * later fails never replaces the stored avatar.
 * @param {{ user?: { id?: unknown } }} req
 * @param {Buffer} buffer
 * @returns {Promise<string>} the uploaded image's secure URL
 */
export const uploadAvatar = (req, buffer) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      avatarUploadParams(req),
      (error, result) => {
        if (error) return reject(createError(502, "Avatar upload failed"));
        resolve(result.secure_url);
      },
    );
    uploadStream.end(buffer);
  });
