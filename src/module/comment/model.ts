import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CommentDoc, ListingDoc, PostDoc, TargetType, UserDoc } from "../../types/index.js";

const comments = () => getDB().collection<CommentDoc>("comments");

async function insert(doc: Omit<CommentDoc, "_id">) {
  const result = await comments().insertOne(doc as CommentDoc);
  const collection = doc.targetType === "post" ? getDB().collection<PostDoc>("posts") : getDB().collection<ListingDoc>("listings");
  await collection.updateOne({ _id: doc.targetId }, { $inc: { commentCount: 1 } });
  return { ...doc, _id: result.insertedId } as CommentDoc;
}

function findById(id: ObjectId) {
  return comments().findOne({ _id: id });
}

function forTarget(targetType: TargetType, targetId: ObjectId, includeHidden: boolean) {
  return comments()
    .find({ targetType, targetId, ...(includeHidden ? {} : { isHidden: { $ne: true }, authorBanned: { $ne: true } }) })
    .sort({ createdAt: 1 })
    .limit(300)
    .toArray();
}

async function remove(comment: CommentDoc) {
  const ids = [comment._id, ...(await comments().find({ parentId: comment._id }, { projection: { _id: 1 } }).toArray()).map((row) => row._id)];
  const result = await comments().deleteMany({ _id: { $in: ids } });
  const collection = comment.targetType === "post" ? getDB().collection<PostDoc>("posts") : getDB().collection<ListingDoc>("listings");
  await collection.updateOne({ _id: comment.targetId }, { $inc: { commentCount: -result.deletedCount } });
  return result.deletedCount;
}

function findAuthor(id: ObjectId) {
  return getDB().collection<UserDoc>("user").findOne({ _id: id }, { projection: { kind: 1, name: 1, image: 1, role: 1, sellerStatus: 1, businessName: 1, makesArt: 1, artistVerified: 1, city: 1, showCity: 1, commentsFrom: 1, isBanned: 1 } });
}

function ownerFollows(ownerId: ObjectId, personId: ObjectId) {
  return getDB().collection("follows").countDocuments({ followerId: ownerId, followingId: personId }, { limit: 1 }).then(Boolean);
}

export const commentModel = { insert, findById, forTarget, remove, findAuthor, ownerFollows };
