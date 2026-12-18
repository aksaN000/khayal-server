import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { FollowDoc, UserDoc } from "../../types/index.js";

const follows = () => getDB().collection<FollowDoc>("follows");
const users = () => getDB().collection<UserDoc>("user");

function findUser(id: ObjectId) {
  return users().findOne({ _id: id }, { projection: { name: 1, role: 1, sellerStatus: 1, isBanned: 1, businessName: 1 } });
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
      { $match: { _id: { $nin: [...exclude, ...(userId ? [userId] : [])] }, isBanned: { $ne: true }, $or: [{ role: "seller", sellerStatus: "approved" }, { artistVerified: true }] } },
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
        },
      },
      { $sort: { followerCount: -1, works: -1 } },
      { $limit: limit },
    ])
    .toArray();
}

export const followModel = { findUser, follow, unfollow, followingIds, followerIds, listPeople, suggestions };
