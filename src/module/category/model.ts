import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CategoryDoc } from "../../types/index.js";

const categories = () => getDB().collection<CategoryDoc>("categories");

// Counts and pictures come from works that are actually showing; in Live mode the stored sample covers are not used.
const SHOWING = { status: "approved", "seller.suspended": { $ne: true }, customFor: null };

function listWithCounts(includeInactive: boolean, live = false) {
  return categories()
    .aggregate([
      { $match: includeInactive ? {} : { isActive: true } },
      {
        $lookup: {
          from: "listings",
          let: { categoryId: "$_id" },
          pipeline: [{ $match: { $expr: { $eq: ["$categoryId", "$$categoryId"] }, ...SHOWING } }, { $count: "n" }],
          as: "available",
        },
      },
      {
        $lookup: {
          from: "listings",
          let: { categoryId: "$_id" },
          pipeline: [{ $match: { $expr: { $eq: ["$categoryId", "$$categoryId"] }, ...SHOWING } }, { $sort: { views: -1 } }, { $limit: 1 }, { $project: { thumb: { $first: "$images.thumb" } } }],
          as: "cover",
        },
      },
      {
        $lookup: {
          from: "listings",
          let: { categoryId: "$_id" },
          pipeline: [{ $match: { $expr: { $eq: ["$categoryId", "$$categoryId"] } } }, { $count: "n" }],
          as: "all",
        },
      },
      {
        $project: {
          name: 1,
          slug: 1,
          description: 1,
          image: live ? { $ifNull: [{ $first: "$cover.thumb" }, null] } : { $ifNull: ["$image", { $first: "$cover.thumb" }] },
          isActive: 1,
          suggested: { $toBool: { $ifNull: ["$suggestedBy", false] } },
          createdAt: 1,
          availableCount: { $ifNull: [{ $first: "$available.n" }, 0] },
          listingCount: { $ifNull: [{ $first: "$all.n" }, 0] },
        },
      },
      { $sort: { availableCount: -1, name: 1 } },
    ])
    .toArray();
}

function findBySlug(slug: string) {
  return categories().findOne({ slug });
}

function findById(id: ObjectId) {
  return categories().findOne({ _id: id });
}

async function create(doc: Omit<CategoryDoc, "_id">) {
  const result = await categories().insertOne(doc as CategoryDoc);
  return { ...doc, _id: result.insertedId };
}

function update(id: ObjectId, changes: Partial<CategoryDoc>) {
  return categories().findOneAndUpdate({ _id: id }, { $set: { ...changes, updatedAt: new Date() } }, { returnDocument: "after" });
}

function remove(id: ObjectId) {
  return categories().deleteOne({ _id: id });
}

function findBySlugs(slugs: string[]) {
  return categories().findOne({ slug: { $in: slugs } });
}

function syncListings(id: ObjectId, snapshot: { name: string; slug: string }) {
  return getDB().collection("listings").updateMany({ categoryId: id }, { $set: { category: snapshot } });
}

function clearPending(id: ObjectId) {
  return getDB().collection("listings").updateMany({ categoryId: id, categoryPending: true }, { $unset: { categoryPending: "" } });
}

function countListings(id: ObjectId) {
  return getDB().collection("listings").countDocuments({ categoryId: id });
}

export const categoryModel = { listWithCounts, findBySlug, findBySlugs, findById, create, update, remove, countListings, syncListings, clearPending };
