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

    return UserModel.findOne({ $or: conditions });
  },

  findUserById: (id) => UserModel.findById(id).select("-password"),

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
  replacePasswordIfUnchanged: (id, currentHash, newHash) =>
    UserModel.findOneAndUpdate(
      { _id: id, password: currentHash },
      { password: newHash },
      { returnDocument: "after" },
    ).select("-password"),

  deleteUserById: (id) => UserModel.findByIdAndDelete(id),
};
