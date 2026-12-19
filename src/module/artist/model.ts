import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { UserDoc } from "../../types/index.js";
import { VISIBLE_CITY } from "../../utils/privacy.js";

const users = () => getDB().collection<UserDoc>("user");

const PUBLIC_FIELDS = {
  kind: 1,
  commissions: 1,
  noIndex: 1,
  name: 1,
  image: 1,
  coverImage: 1,
  businessName: 1,
  businessDescription: 1,
  bio: 1,
  city: VISIBLE_CITY,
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
          { $match: { $expr: { $eq: ["$sellerId", "$$sellerId"] }, status: { $in: ["approved", "sold"] }, customFor: null } },
          { $group: { _id: "$status", n: { $sum: 1 }, cover: { $first: { $first: "$images.url" } } } },
        ],
        as: "works",
      },
    },
    {
      $lookup: {
        from: "orders",
        let: { sellerId: "$_id" },
        pipeline: [{ $match: { $expr: { $eq: ["$sellerId", "$$sellerId"] }, status: { $in: ["confirmed", "shipped", "delivered"] } } }, { $count: "n" }],
        as: "collected",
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
        collectedCount: { $ifNull: [{ $first: "$collected.n" }, 0] },
        rating: { $ifNull: [{ $first: "$reviewStats.rating" }, null] },
        reviewCount: { $ifNull: [{ $first: "$reviewStats.count" }, 0] },
        cover: { $ifNull: [{ $first: "$works.cover" }, null] },
      },
    },
    { $addFields: { availableCount: "$availableCount.n", soldCount: "$soldCount.n" } },
    { $project: { ...PUBLIC_FIELDS, availableCount: 1, soldCount: 1, collectedCount: 1, rating: 1, reviewCount: 1, cover: 1 } },
  ];
}

async function listArtists(limit: number) {
  const ranked = await users()
    .aggregate<{ kind?: string }>([
      { $match: { role: "seller", sellerStatus: "approved", isBanned: { $ne: true } } },
      ...statsStages(),
      { $match: { availableCount: { $gt: 0 } } },
      { $sort: { soldCount: -1, availableCount: -1, name: 1 } },
      { $limit: limit * 3 },
    ])
    .toArray();
  const studios = ranked.filter((row) => row.kind === "studio");
  const artists = ranked.filter((row) => row.kind !== "studio");
  const mixed: typeof ranked = [];
  while (mixed.length < limit && (studios.length || artists.length)) {
    const next: (typeof ranked)[number] | undefined = (mixed.length % 2 === 0 ? studios.shift() : artists.shift()) ?? studios.shift() ?? artists.shift();
    if (next) mixed.push(next);
  }
  return mixed;
}

async function findArtist(id: ObjectId) {
  const [artist] = await users()
    .aggregate([{ $match: { _id: id, role: "seller", isBanned: { $ne: true } } }, ...statsStages()])
    .toArray();
  return artist ?? null;
}

export const artistModel = { listArtists, findArtist };
