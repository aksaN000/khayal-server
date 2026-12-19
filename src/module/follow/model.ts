import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { FollowDoc, UserDoc } from "../../types/index.js";
import { CARD_FIELDS } from "../../utils/artist.js";
import { VECTOR_INDEX } from "../rubai/model.js";
import { VISIBLE_CITY } from "../../utils/privacy.js";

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
    .find({ _id: { $in: ids }, isBanned: { $ne: true } }, { projection: { name: 1, image: 1, businessName: 1, role: 1, sellerStatus: 1, city: VISIBLE_CITY, followerCount: 1 } })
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
          city: VISIBLE_CITY,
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

async function tasteSignals(viewer: ObjectId) {
  const db = getDB();
  const [me, appreciated, orders, comments] = await Promise.all([
    users().findOne({ _id: viewer }, { projection: { wishlist: 1 } }),
    db.collection("appreciations").find({ userId: viewer }, { projection: { targetType: 1, targetId: 1 } }).sort({ createdAt: -1 }).limit(200).toArray(),
    db.collection("orders").find({ buyerId: viewer, status: { $nin: ["cancelled", "expired"] } }, { projection: { listingId: 1 } }).limit(100).toArray(),
    db.collection("comments").find({ authorId: viewer }, { projection: { targetType: 1, targetId: 1 } }).sort({ createdAt: -1 }).limit(200).toArray(),
  ]);
  const postIds = [...appreciated, ...comments].filter((row) => row.targetType === "post").map((row) => row.targetId as ObjectId);
  const posts = postIds.length
    ? await db.collection("posts").find({ _id: { $in: postIds } }, { projection: { authorId: 1, linkedListingId: 1, kind: 1, customKind: 1 } }).toArray()
    : [];
  const listingTouches = [...appreciated, ...comments].filter((row) => row.targetType === "listing").map((row) => row.targetId as ObjectId);
  const touchedListings = listingTouches.length ? await db.collection("listings").find({ _id: { $in: listingTouches } }, { projection: { sellerId: 1 } }).toArray() : [];
  return {
    works: [
      ...orders.map((row) => ({ id: row.listingId as ObjectId, weight: 3 })),
      ...(me?.wishlist ?? []).map((id) => ({ id, weight: 2 })),
      ...appreciated.filter((row) => row.targetType === "listing").map((row) => ({ id: row.targetId as ObjectId, weight: 1 })),
      ...posts.filter((post) => post.linkedListingId).map((post) => ({ id: post.linkedListingId as ObjectId, weight: 1 })),
    ],
    touchedPeople: [...posts.map((post) => post.authorId as ObjectId), ...touchedListings.map((row) => row.sellerId as ObjectId)],
    kinds: posts.map((post) => (post.kind === "other" && post.customKind ? `other:${post.customKind}` : String(post.kind))).filter((kind) => kind !== "post"),
  };
}

function embeddingsFor(ids: ObjectId[]) {
  return getDB()
    .collection("listings")
    .find({ _id: { $in: ids }, embedding: { $exists: true } }, { projection: { embedding: 1, "category.name": 1, sellerId: 1 } })
    .toArray();
}

async function similarSellers(vector: number[], limit: number) {
  try {
    return await getDB()
      .collection("listings")
      .aggregate<{ _id: ObjectId; score: number; works: number; categories: string[] }>([
        { $vectorSearch: { index: VECTOR_INDEX, path: "embedding", queryVector: vector, numCandidates: 300, limit, filter: { status: "approved" } } },
        { $project: { sellerId: 1, category: "$category.name", score: { $meta: "vectorSearchScore" } } },
        { $group: { _id: "$sellerId", score: { $sum: "$score" }, works: { $sum: 1 }, categories: { $addToSet: "$category" } } },
      ])
      .toArray();
  } catch (error) {
    console.warn("Taste search unavailable:", (error as Error).message.slice(0, 120));
    return [];
  }
}

function followedByFollows(following: ObjectId[]) {
  if (following.length === 0) return Promise.resolve([] as { _id: ObjectId; n: number; via: ObjectId[] }[]);
  return follows()
    .aggregate<{ _id: ObjectId; n: number; via: ObjectId[] }>([
      { $match: { followerId: { $in: following } } },
      { $group: { _id: "$followingId", n: { $sum: 1 }, via: { $push: "$followerId" } } },
      { $sort: { n: -1 } },
      { $limit: 60 },
    ])
    .toArray();
}

function candidateCards(ids: ObjectId[]) {
  return users()
    .find({ _id: { $in: ids }, isBanned: { $ne: true }, hidden: { $ne: true }, role: { $ne: "admin" } }, { projection: { ...CARD_FIELDS, followerCount: 1 } })
    .toArray();
}

async function approvedWorksBySeller(ids: ObjectId[]) {
  const rows = await getDB()
    .collection("listings")
    .aggregate<{ _id: ObjectId; n: number }>([{ $match: { sellerId: { $in: ids }, status: "approved" } }, { $group: { _id: "$sellerId", n: { $sum: 1 } } }])
    .toArray();
  return new Map(rows.map((row) => [String(row._id), row.n]));
}

function preferences(id: ObjectId) {
  return users().findOne({ _id: id }, { projection: { personalize: 1 } });
}

function namesOf(ids: ObjectId[]) {
  return users().find({ _id: { $in: ids } }, { projection: { name: 1, businessName: 1, role: 1, sellerStatus: 1 } }).toArray();
}

export const followModel = { approvedWorksBySeller, preferences, tasteSignals, embeddingsFor, similarSellers, followedByFollows, candidateCards, namesOf, removeBetween, removeAllFor, connections, findUser, follow, unfollow, followingIds, followerIds, listPeople, suggestions };
