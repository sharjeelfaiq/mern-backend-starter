import { notificationRepository } from "./notification.repository.js";
import createError from "http-errors";
import { emitToUser } from "#server/sockets.js";

export const notificationService = {
  /**
   * Saves a notification and pushes it to the user's open sockets as a
   * "notification" event. Call it from your own features.
   * @param {unknown} userId
   * @param {string} message
   */
  notify: async (userId, message) => {
    const notification = await notificationRepository.create({
      userId,
      message,
    });
    emitToUser(userId, "notification", notification);
    return notification;
  },

  getNotificationsByUserId: async (requestParams) => {
    const { userId } = requestParams;

    const userNotifications = await notificationRepository.getByUserId(userId);

    if (!userNotifications) {
      throw createError(500, "Notification retrieval failed");
    }

    return {
      status: "success",
      message: "Notifications retrieved successfully",
      data: userNotifications,
    };
  },

  updateNotificationById: async (requestParams, userId) => {
    const { notiId } = requestParams;

    const updatedNotification = await notificationRepository.updateReadStatus({
      notificationId: notiId,
      userId,
      read: true,
    });

    if (!updatedNotification) {
      throw createError(404, "Notification not found");
    }

    return {
      status: "success",
      message: "Notification updated successfully",
      data: updatedNotification,
    };
  },
};
