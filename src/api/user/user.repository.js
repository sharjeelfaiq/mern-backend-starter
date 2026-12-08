import { UserModel } from "./user.model.js";

export const userRepository = {
  createUser: (firstName, lastName, email, password, username) =>
    UserModel.create({
      firstName,
      lastName,
      email,
      password,
      ...(username ? { username } : {}),
    }),

  findAllUsers: () => UserModel.find().select("-password"),

  findUserByEmail: (email) => UserModel.findOne({ email }),

  findUserByEmailOrUsername: ({ email, username }) => {
    const conditions = [
      ...(email ? [{ email }] : []),
      ...(username ? [{ username }] : []),
    ];

    return UserModel.findOne({ $or: conditions }).select("+tokenVersion");
  },

  findUserById: (id) => UserModel.findById(id).select("-password"),

  // For access checks: includes tokenVersion, never the password hash.
  findUserForAuth: (id) =>
    UserModel.findById(id).select("+tokenVersion -password"),

  // Ends every session of the user. Matches only the version the caller's
  // token carries, so an already revoked token cannot revoke newer ones.
  // Users created before tokenVersion existed have no stored value (0).
  revokeAccessTokens: (id, tokenVersion) =>
    UserModel.updateOne(
      {
        _id: id,
        tokenVersion: tokenVersion === 0 ? { $in: [0, null] } : tokenVersion,
      },
      { $inc: { tokenVersion: 1 } },
    ),

  // Includes the password hash. Only for password checks and resets.
  findUserWithPasswordById: (id) => UserModel.findById(id),

  updateUserById: (id, userData) =>
    UserModel.findByIdAndUpdate(id, userData, {
      returnDocument: "after",
      runValidators: true,
    }).select("-password"),

  updateUserByEmail: (email, userData) =>
    UserModel.findOneAndUpdate({ email }, userData, {
      returnDocument: "after",
    }),

  // Compare-and-set: only replaces the password if it is still currentHash,
  // so two requests racing with the same reset token cannot both succeed.
  // Also revokes every access token issued before the reset.
  replacePasswordIfUnchanged: (id, currentHash, newHash) =>
    UserModel.findOneAndUpdate(
      { _id: id, password: currentHash },
      { $set: { password: newHash }, $inc: { tokenVersion: 1 } },
      { returnDocument: "after" },
    ).select("-password"),

  deleteUserById: (id) => UserModel.findByIdAndDelete(id),
};
