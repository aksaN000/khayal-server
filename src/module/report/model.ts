import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CommentDoc, ListingDoc, PostDoc, ReportDoc, UserDoc } from "../../types/index.js";

const reports = () => getDB().collection<ReportDoc>("reports");
const db = () => getDB();

async function snapshot(targetType: ReportDoc["targetType"], id: ObjectId): Promise<ReportDoc["snapshot"] | null> {
  if (targetType === "post") {
    const post = await db().collection<PostDoc>("posts").findOne({ _id: id });
    return post ? { text: post.caption, image: post.images[0]?.thumb ?? post.images[0]?.url ?? null, authorId: post.authorId, authorName: post.author.name, link: `/posts/${String(id)}` } : null;
  }
  if (targetType === "comment") {
    const comment = await db().collection<CommentDoc>("comments").findOne({ _id: id });
    if (!comment) return null;
    const link = comment.targetType === "post" ? `/posts/${String(comment.targetId)}` : `/listings/${String(comment.targetId)}`;
    return { text: comment.text, image: null, authorId: comment.authorId, authorName: comment.author.name, link };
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

async function hide(targetType: ReportDoc["targetType"], targetId: ObjectId, reason: string) {
  if (targetType === "post") await db().collection<PostDoc>("posts").updateOne({ _id: targetId }, { $set: { isHidden: true, hiddenReason: reason } });
  if (targetType === "comment") await db().collection<CommentDoc>("comments").updateOne({ _id: targetId }, { $set: { isHidden: true } });
  if (targetType === "listing") {
    await db()
      .collection<ListingDoc>("listings")
      .updateOne({ _id: targetId, status: { $in: ["approved", "pending"] } }, { $set: { status: "rejected", rejectionReason: `Hidden after a report: ${reason}`, isFeatured: false, updatedAt: new Date() } });
  }
}

export const reportModel = { snapshot, findOpen, insert, findMany, findById, resolveAll, hide };
