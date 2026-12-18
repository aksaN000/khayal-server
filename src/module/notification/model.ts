import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { NotificationDoc } from "../../types/index.js";

const notifications = () => getDB().collection<NotificationDoc>("notifications");

async function notify(userId: ObjectId, type: string, message: string, link: string) {
  await notifications().insertOne({ userId, type, message, link, read: false, createdAt: new Date() } as NotificationDoc);
}

async function notifyMany(userIds: ObjectId[], type: string, message: string, link: string) {
  if (userIds.length === 0) return;
  const createdAt = new Date();
  await notifications().insertMany(userIds.map((userId) => ({ userId, type, message, link, read: false, createdAt }) as NotificationDoc));
}

async function listFor(userId: ObjectId, limit: number) {
  const [items, unread] = await Promise.all([
    notifications().find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray(),
    notifications().countDocuments({ userId, read: false }),
  ]);
  return { items, unread };
}

function markRead(userId: ObjectId, id?: ObjectId) {
  return notifications().updateMany(id ? { _id: id, userId } : { userId, read: false }, { $set: { read: true } });
}

export const notificationModel = { notify, notifyMany, listFor, markRead };
