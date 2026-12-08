import { SessionModel } from "./session.model.js";

export const sessionRepository = {
  createSession: ({ userId, tokenVersion, isRemembered, expiresAt }) =>
    SessionModel.create({
      user: userId,
      tokenVersion,
      isRemembered,
      expiresAt,
    }),

  findSessionById: (id) => SessionModel.findById(id),

  // Compare-and-set on the generation: of two requests with the same refresh
  // token, only one moves the session on. Returns null when the session is
  // gone, expired, belongs to someone else, or has already moved on.
  rotateSession: (id, userId, generation, now) =>
    SessionModel.findOneAndUpdate(
      { _id: id, user: userId, generation, expiresAt: { $gt: now } },
      { $inc: { generation: 1 }, $set: { rotatedAt: now } },
      { returnDocument: "after" },
    ),
};
