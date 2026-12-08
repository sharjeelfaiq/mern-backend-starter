import { v2 as cloudinary } from "cloudinary";
import createError from "http-errors";
import { CloudinaryStorage } from "multer-storage-cloudinary";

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

export const storage = new CloudinaryStorage({
  cloudinary,
  params: avatarUploadParams,
});
