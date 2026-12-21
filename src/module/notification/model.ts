import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { publish } from "../../utils/realtime.js";
import type { NotificationDoc, NotifyPref, StudioPermission, UserDoc } from "../../types/index.js";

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

// A hidden work goes to the roles that look after works; a hidden post or comment to those that write them.
const STUDIO_PERMISSION_FOR = (type: string, link: string): StudioPermission =>
  type === "content_hidden"
    ? "posts"
    : type === "custom_piece"
      ? "messages"
      : type.startsWith("order_") || type.startsWith("payment_") || type.startsWith("problem_") || type === "review_new"
    ? "orders"
    : type === "message_new"
      ? "messages"
      : ["comment", "comment_reply", "appreciation", "follow_new"].includes(type)
        ? "posts"
        : type.startsWith("show_")
          ? "shows"
          : type.startsWith("listing_") || type === "new_work"
            ? "works"
            : "settings";

async function forStudio(userId: ObjectId, type: string, link: string) {
  const studio = await users().findOne({ _id: userId, kind: "studio" }, { projection: { name: 1, ownerId: 1, members: 1, roles: 1 } });
  if (!studio) return null;
  const permission = STUDIO_PERMISSION_FOR(type, link);
  const allowed = new Set((studio.roles ?? []).filter((r) => r.permissions.includes(permission)).map((r) => String(r._id)));
  const people = (studio.members ?? []).filter((m) => studio.ownerId?.equals(m.userId) || (m.roleId && allowed.has(String(m.roleId)))).map((m) => m.userId);
  const studioLink = link
    .replace(/^\/messages(?=[?#]|$)/, `/dashboard/studio/${userId}/inbox`)
    .replace(/^\/dashboard\/seller\//, `/dashboard/studio/${userId}/`)
    .replace(/^\/dashboard\/seller$/, `/dashboard/studio/${userId}`);
  return { people, link: studioLink, studio: { id: userId, name: studio.name } };
}

async function notify(userId: ObjectId, type: string, message: string, link: string, actor?: ObjectId | string) {
  const studio = await forStudio(userId, type, link);
  if (studio) return notifyMany(studio.people.filter((id) => String(id) !== String(actor)), type, message, studio.link, studio.studio);
  const pref = PREF_FOR[type];
  if (pref && (await users().countDocuments({ _id: userId, [`notify.${pref}`]: false }, { limit: 1 }))) return;
  await notifications().insertOne({ userId, type, message, link, read: false, createdAt: new Date() } as NotificationDoc);
  await publish([userId], { kind: "notification" });
}

async function notifyMany(userIds: ObjectId[], type: string, message: string, link: string, studio?: NotificationDoc["studio"]) {
  const pref = PREF_FOR[type];
  const muted = pref ? (await users().distinct("_id", { _id: { $in: userIds }, [`notify.${pref}`]: false })).map(String) : [];
  userIds = userIds.filter((id) => !muted.includes(String(id)));
  if (userIds.length === 0) return;
  const createdAt = new Date();
  await notifications().insertMany(userIds.map((userId) => ({ userId, type, message, link, read: false, createdAt, ...(studio ? { studio } : {}) }) as NotificationDoc));
  await publish(userIds, { kind: "notification" });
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
