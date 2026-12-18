import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { UserDoc } from "../../types/index.js";

const users = () => getDB().collection<UserDoc>("user");

const PUBLIC_FIELDS = {
  name: 1,
  image: 1,
  coverImage: 1,
  businessName: 1,
  businessDescription: 1,
  bio: 1,
  city: 1,
  portfolioUrl: 1,
  followerCount: 1,
  createdAt: 1,
} as const;

function statsStages() {
  return [
    {
      $lookup: {
        from: "listings",
        let: { sellerId: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$sellerId", "$$sellerId"] }, status: { $in: ["approved", "sold"] } } },
          { $group: { _id: "$status", n: { $sum: 1 }, prints: { $sum: { $cond: [{ $eq: ["$kind", "print"] }, { $max: [0, { $subtract: [{ $ifNull: ["$editionSize", 0] }, { $ifNull: ["$stock", 0] }] }] }, { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] }] } }, cover: { $first: { $first: "$images.url" } } } },
        ],
        as: "works",
      },
    },
    {
      $lookup: {
        from: "reviews",
        let: { sellerId: "$_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$sellerId", "$$sellerId"] }, isHidden: { $ne: true } } },
          { $group: { _id: null, rating: { $avg: "$rating" }, count: { $sum: 1 } } },
        ],
        as: "reviewStats",
      },
    },
    {
      $addFields: {
        availableCount: { $ifNull: [{ $first: { $filter: { input: "$works", cond: { $eq: ["$$this._id", "approved"] } } } }, { n: 0 }] },
        soldCount: { $ifNull: [{ $first: { $filter: { input: "$works", cond: { $eq: ["$$this._id", "sold"] } } } }, { n: 0 }] },
        collectedCount: { $sum: "$works.prints" },
        rating: { $ifNull: [{ $first: "$reviewStats.rating" }, null] },
        reviewCount: { $ifNull: [{ $first: "$reviewStats.count" }, 0] },
        cover: { $ifNull: [{ $first: "$works.cover" }, null] },
      },
    },
    { $addFields: { availableCount: "$availableCount.n", soldCount: "$soldCount.n" } },
    { $project: { ...PUBLIC_FIELDS, availableCount: 1, soldCount: 1, collectedCount: 1, rating: 1, reviewCount: 1, cover: 1 } },
  ];
}

function listArtists(limit: number) {
  return users()
    .aggregate([
      { $match: { role: "seller", sellerStatus: "approved", isBanned: { $ne: true } } },
      ...statsStages(),
      { $match: { availableCount: { $gt: 0 } } },
      { $sort: { soldCount: -1, availableCount: -1, name: 1 } },
      { $limit: limit },
    ])
    .toArray();
}

async function findArtist(id: ObjectId) {
  const [artist] = await users()
    .aggregate([{ $match: { _id: id, role: "seller", isBanned: { $ne: true } } }, ...statsStages()])
    .toArray();
  return artist ?? null;
}

export const artistModel = { listArtists, findArtist };
