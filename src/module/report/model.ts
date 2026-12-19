import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CollectionDoc, CommentDoc, ConversationDoc, ListingDoc, MessageDoc, PostDoc, ReportDoc, UserDoc } from "../../types/index.js";

const reports = () => getDB().collection<ReportDoc>("reports");
const db = () => getDB();

// What the team sees of a report, kept as it was when reported. `reporters` are the accounts the reporter speaks for
// (themselves, and a studio they act for), which a private message must have been sent to.
async function snapshot(targetType: ReportDoc["targetType"], id: ObjectId, reporters: ObjectId[] = []): Promise<ReportDoc["snapshot"] | null> {
  if (targetType === "post") {
    const post = await db().collection<PostDoc>("posts").findOne({ _id: id });
    return post
      ? { text: post.caption, image: post.images[0]?.thumb ?? post.images[0]?.url ?? null, authorId: post.authorId, authorName: post.author.name, link: `/posts/${String(id)}`, ...writer(post.postedBy) }
      : null;
  }
  if (targetType === "comment") {
    const comment = await db().collection<CommentDoc>("comments").findOne({ _id: id });
    if (!comment) return null;
    const link = comment.targetType === "post" ? `/posts/${String(comment.targetId)}` : `/listings/${String(comment.targetId)}`;
    return { text: comment.text, image: null, authorId: comment.authorId, authorName: comment.author.name, link, ...writer(comment.postedBy) };
  }
  if (targetType === "collection") {
    const found = await db().collection<CollectionDoc>("collections").findOne({ _id: id, public: true });
    const owner = found ? await db().collection<UserDoc>("user").findOne({ _id: found.ownerId }, { projection: { name: 1 } }) : null;
    return found ? { text: `${found.name}. ${found.note ?? ""}`.trim(), image: null, authorId: found.ownerId, authorName: owner?.name ?? null, link: `/collections/${String(id)}` } : null;
  }
  if (targetType === "message") {
    const message = await db().collection<MessageDoc>("messages").findOne({ _id: id, unsentAt: null });
    const conversation = message ? await db().collection<ConversationDoc>("conversations").findOne({ _id: message.conversationId }) : null;
    // only someone the message was sent to can report it
    if (!message || !conversation || !conversation.participants.some((p) => reporters.some((r) => r.equals(p.userId)))) return null;
    const sender = await db().collection<UserDoc>("user").findOne({ _id: message.senderId }, { projection: { name: 1, businessName: 1 } });
    return {
      text: message.text,
      image: message.images?.[0]?.thumb ?? null,
      authorId: message.senderId,
      authorName: sender ? (sender.businessName ?? sender.name) : null,
      link: `/dashboard/admin/reports`,
      ...writer(message.sentBy),
    };
  }
  if (targetType === "listing") {
    const work = await db().collection<ListingDoc>("listings").findOne({ _id: id });
    return work ? { text: `${work.title}. ${work.description.slice(0, 300)}`, image: work.images[0]?.thumb ?? null, authorId: work.sellerId, authorName: work.seller.businessName ?? work.seller.name, link: `/listings/${String(id)}` } : null;
  }
  if (targetType === "user") {
    const user = await db().collection<UserDoc>("user").findOne({ _id: id });
    return user ? { text: user.bio ?? user.businessDescription ?? "", image: user.image ?? null, authorId: user._id, authorName: user.businessName ?? user.name, link: `/people/${String(id)}` } : null;
  }
  return null;
}

const writer = (by: { id: ObjectId; name: string } | null | undefined) => (by ? { writerId: by.id, writerName: by.name } : {});

function findOpen(reporterId: ObjectId, targetType: ReportDoc["targetType"], targetId: ObjectId) {
  return reports().findOne({ reporterId, targetType, targetId, status: "open" });
}

async function insert(doc: Omit<ReportDoc, "_id">) {
  const result = await reports().insertOne(doc as ReportDoc);
  return { ...doc, _id: result.insertedId };
}

async function findMany(filter: Filter<ReportDoc>, skip: number, limit: number) {
  const [items, total] = await Promise.all([reports().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(), reports().countDocuments(filter)]);
  return { items, total };
}

function findById(id: ObjectId) {
  return reports().findOne({ _id: id });
}

function resolveAll(targetType: ReportDoc["targetType"], targetId: ObjectId, set: Partial<ReportDoc>) {
  return reports().updateMany({ targetType, targetId, status: "open" }, { $set: set });
}

// Takes the content off view and says whether anything changed. A hidden work remembers where it was (live, sold or
// waiting), so the team can put it back; a hidden message is withdrawn for both sides like an unsent one.
async function hide(targetType: ReportDoc["targetType"], targetId: ObjectId, reason: string) {
  const now = new Date();
  let result: { modifiedCount: number } = { modifiedCount: 0 };
  if (targetType === "post") result = await db().collection<PostDoc>("posts").updateOne({ _id: targetId, isHidden: { $ne: true } }, { $set: { isHidden: true, hiddenReason: reason } });
  if (targetType === "comment") result = await db().collection<CommentDoc>("comments").updateOne({ _id: targetId, isHidden: { $ne: true } }, { $set: { isHidden: true } });
  if (targetType === "listing") {
    result = await db()
      .collection<ListingDoc>("listings")
      .updateOne({ _id: targetId, status: { $in: ["approved", "pending", "sold"] } }, [
        { $set: { hiddenFrom: "$status", status: "rejected", rejectionReason: `Hidden after a report: ${reason}`, isFeatured: false, updatedAt: now } },
      ]);
  }
  if (targetType === "collection") result = await db().collection<CollectionDoc>("collections").updateOne({ _id: targetId, adminHidden: { $ne: true } }, { $set: { public: false, adminHidden: true } });
  if (targetType === "message") result = await db().collection<MessageDoc>("messages").updateOne({ _id: targetId, unsentAt: null }, { $set: { unsentAt: now, hiddenByTeam: true, text: "", images: [], updatedAt: now } });
  return result.modifiedCount > 0;
}

// Puts hidden content back as it was; a withdrawn message cannot come back.
async function unhide(targetType: ReportDoc["targetType"], targetId: ObjectId) {
  let result: { modifiedCount: number } = { modifiedCount: 0 };
  if (targetType === "post") result = await db().collection<PostDoc>("posts").updateOne({ _id: targetId, isHidden: true }, { $set: { isHidden: false, hiddenReason: null } });
  if (targetType === "comment") result = await db().collection<CommentDoc>("comments").updateOne({ _id: targetId, isHidden: true }, { $set: { isHidden: false } });
  if (targetType === "listing") {
    result = await db()
      .collection<ListingDoc>("listings")
      .updateOne({ _id: targetId, status: "rejected", hiddenFrom: { $exists: true } }, [{ $set: { status: "$hiddenFrom", rejectionReason: null, updatedAt: new Date() } }, { $unset: "hiddenFrom" }]);
  }
  if (targetType === "collection") result = await db().collection<CollectionDoc>("collections").updateOne({ _id: targetId, adminHidden: true }, { $set: { adminHidden: false } });
  return result.modifiedCount > 0;
}

function markRestored(targetType: ReportDoc["targetType"], targetId: ObjectId) {
  return reports().updateMany({ targetType, targetId, action: "hidden" }, { $set: { action: "restored" } });
}

export const reportModel = { snapshot, findOpen, insert, findMany, findById, resolveAll, hide, unhide, markRestored };
