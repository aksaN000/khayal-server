import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { FollowDoc, UserDoc } from "../../types/index.js";
import { CARD_FIELDS } from "../../utils/artist.js";

const follows = () => getDB().collection<FollowDoc>("follows");
const users = () => getDB().collection<UserDoc>("user");

function findUser(id: ObjectId) {
  return users().findOne({ _id: id }, { projection: { name: 1, role: 1, sellerStatus: 1, isBanned: 1, businessName: 1, followersPublic: 1, followingPublic: 1, hidden: 1 } });
}

async function connections(userId: ObjectId, kind: "followers" | "following", skip: number, limit: number, exclude: ObjectId[] = []) {
  const other = kind === "followers" ? "followerId" : "followingId";
  const [result] = await follows()
    .aggregate<{ items: UserDoc[]; total: { n: number }[] }>([
      { $match: kind === "followers" ? { followingId: userId } : { followerId: userId } },
      { $lookup: { from: "user", localField: other, foreignField: "_id", pipeline: [{ $project: { ...CARD_FIELDS, isBanned: 1 } }], as: "person" } },
      { $unwind: "$person" },
      { $match: { "person.isBanned": { $ne: true }, "person.role": { $ne: "admin" }, "person.hidden": { $ne: true }, "person._id": { $nin: exclude } } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $facet: { items: [{ $skip: skip }, { $limit: limit }, { $replaceRoot: { newRoot: "$person" } }], total: [{ $count: "n" }] } },
    ])
    .toArray();
  return { items: result?.items ?? [], total: result?.total[0]?.n ?? 0 };
}

async function follow(followerId: ObjectId, followingId: ObjectId) {
  const result = await follows().updateOne({ followerId, followingId }, { $setOnInsert: { followerId, followingId, createdAt: new Date() } }, { upsert: true });
  if (result.upsertedCount) {
    await Promise.all([users().updateOne({ _id: followingId }, { $inc: { followerCount: 1 } }), users().updateOne({ _id: followerId }, { $inc: { followingCount: 1 } })]);
  }
  return Boolean(result.upsertedCount);
}

async function unfollow(followerId: ObjectId, followingId: ObjectId) {
  const result = await follows().deleteOne({ followerId, followingId });
  if (result.deletedCount) {
    await Promise.all([users().updateOne({ _id: followingId }, { $inc: { followerCount: -1 } }), users().updateOne({ _id: followerId }, { $inc: { followingCount: -1 } })]);
  }
  return Boolean(result.deletedCount);
}

async function removeBetween(a: ObjectId, b: ObjectId) {
  await Promise.all([unfollow(a, b), unfollow(b, a)]);
}

async function removeAllFor(id: ObjectId) {
  const rows = await follows().find({ $or: [{ followerId: id }, { followingId: id }] }, { projection: { followerId: 1, followingId: 1 } }).toArray();
  for (const row of rows) await unfollow(row.followerId, row.followingId);
  return rows.length;
}

function followingIds(followerId: ObjectId) {
  return follows().distinct("followingId", { followerId });
}

function followerIds(followingId: ObjectId, limit: number) {
  return follows().find({ followingId }, { projection: { followerId: 1 } }).limit(limit).toArray();
}

async function listPeople(ids: ObjectId[]) {
  return users()
    .find({ _id: { $in: ids }, isBanned: { $ne: true } }, { projection: { name: 1, image: 1, businessName: 1, role: 1, sellerStatus: 1, city: 1, followerCount: 1 } })
    .toArray();
}

async function suggestions(userId: ObjectId | null, exclude: ObjectId[], limit: number) {
  return users()
    .aggregate([
      { $match: { _id: { $nin: [...exclude, ...(userId ? [userId] : [])] }, isBanned: { $ne: true }, hidden: { $ne: true }, role: { $ne: "admin" }, $or: [{ role: "seller" }, { sellerStatus: { $in: ["pending", "approved", "rejected"] } }, { artistVerified: true }, { makesArt: true }] } },
      { $lookup: { from: "listings", let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $eq: ["$sellerId", "$$id"] }, status: "approved" } }, { $count: "n" }], as: "works" } },
      {
        $project: {
          name: 1,
          image: 1,
          city: 1,
          hasShop: { $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] },
          businessName: { $cond: [{ $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] }, "$businessName", null] },
          followerCount: { $ifNull: ["$followerCount", 0] },
          works: { $ifNull: [{ $first: "$works.n" }, 0] },
          verified: { $or: [{ $eq: ["$artistVerified", true] }, { $and: [{ $eq: ["$role", "seller"] }, { $eq: ["$sellerStatus", "approved"] }] }] },
        },
      },
      { $sort: { verified: -1, followerCount: -1, works: -1, _id: 1 } },
      { $limit: limit },
    ])
    .toArray();
}

export const followModel = { removeBetween, removeAllFor, connections, findUser, follow, unfollow, followingIds, followerIds, listPeople, suggestions };
