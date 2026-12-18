import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { NotificationDoc, NotifyPref, UserDoc } from "../../types/index.js";

const notifications = () => getDB().collection<NotificationDoc>("notifications");

const PREF_FOR: Record<string, NotifyPref> = {
  follow_new: "follows",
  comment: "comments",
  comment_reply: "comments",
  appreciation: "appreciations",
  new_work: "newWorks",
  review_new: "reviews",
  message_new: "messages",
};

const users = () => getDB().collection<UserDoc>("user");

async function notify(userId: ObjectId, type: string, message: string, link: string) {
  const pref = PREF_FOR[type];
  if (pref && (await users().countDocuments({ _id: userId, [`notify.${pref}`]: false }, { limit: 1 }))) return;
  await notifications().insertOne({ userId, type, message, link, read: false, createdAt: new Date() } as NotificationDoc);
}

async function notifyMany(userIds: ObjectId[], type: string, message: string, link: string) {
  const pref = PREF_FOR[type];
  const muted = pref ? (await users().distinct("_id", { _id: { $in: userIds }, [`notify.${pref}`]: false })).map(String) : [];
  userIds = userIds.filter((id) => !muted.includes(String(id)));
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
