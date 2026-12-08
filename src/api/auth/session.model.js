import mongoose from "mongoose";

const { Schema, model } = mongoose;

// One signed-in device. Its refresh token carries the session id and the
// generation it was issued for; each refresh raises the generation, so an
// older refresh token for the same session is recognized as reused.
const SessionSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    generation: {
      type: Number,
      default: 0,
    },
    rotatedAt: {
      type: Date,
    },
    // The user's tokenVersion at sign-in. Sign-out and password reset raise
    // the user's value, which ends the session.
    tokenVersion: {
      type: Number,
      required: true,
    },
    isRemembered: {
      type: Boolean,
      default: false,
    },
    // Fixed at sign-in; refreshing does not extend it. MongoDB removes the
    // document after this time.
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: "sessions",
  },
);

SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model("Session", SessionSchema);
