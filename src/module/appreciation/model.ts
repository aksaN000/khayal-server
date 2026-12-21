import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { AppreciationDoc, ListingDoc, PostDoc, TargetType } from "../../types/index.js";
import { excerpt } from "../../utils/excerpt.js";

const appreciations = () => getDB().collection<AppreciationDoc>("appreciations");
const posts = () => getDB().collection<PostDoc>("posts");
const listings = () => getDB().collection<ListingDoc>("listings");

export type TargetInfo = { ownerId: ObjectId; title: string; link: string; image: string | null; text: string; postedAs?: "self" | "studio" };

export async function targetInfo(targetType: TargetType, id: ObjectId): Promise<TargetInfo | null> {
  if (targetType === "post") {
    const post = await posts().findOne({ _id: id, isHidden: { $ne: true }, authorBanned: { $ne: true } }, { projection: { authorId: 1, caption: 1, postedAs: 1, images: { $slice: 1 } } });
    if (!post) return null;
    return { ownerId: post.authorId, title: excerpt(post.caption), link: `/posts/${String(id)}`, image: post.images[0]?.thumb ?? post.images[0]?.url ?? null, text: post.caption, postedAs: post.postedAs };
  }
  const work = await listings().findOne({ _id: id, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } }, { projection: { sellerId: 1, title: 1, images: { $slice: 1 } } });
  if (!work) return null;
  return { ownerId: work.sellerId, title: work.title, link: `/listings/${String(id)}`, image: work.images[0]?.thumb ?? null, text: work.title };
}

function counter(targetType: TargetType) {
  return targetType === "post" ? posts() : listings();
}

async function toggle(userId: ObjectId, targetType: TargetType, targetId: ObjectId) {
  const removed = await appreciations().deleteOne({ userId, targetType, targetId });
  if (removed.deletedCount) {
    await counter(targetType).updateOne({ _id: targetId }, { $inc: { appreciationCount: -1 } });
  } else {
    try {
      await appreciations().insertOne({ userId, targetType, targetId, createdAt: new Date() } as AppreciationDoc);
      await counter(targetType).updateOne({ _id: targetId }, { $inc: { appreciationCount: 1 } });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  const doc = await counter(targetType).findOne({ _id: targetId }, { projection: { appreciationCount: 1 } });
  return { appreciated: !removed.deletedCount, count: Math.max(0, doc?.appreciationCount ?? 0) };
}

async function mine(userId: ObjectId, targetType: TargetType, ids: ObjectId[]) {
  const rows = await appreciations().find({ userId, targetType, targetId: { $in: ids } }, { projection: { targetId: 1 } }).toArray();
  return rows.map((row) => String(row.targetId));
}

export const appreciationModel = { toggle, mine };
