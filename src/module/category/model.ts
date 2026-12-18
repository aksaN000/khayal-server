import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CategoryDoc } from "../../types/index.js";

const categories = () => getDB().collection<CategoryDoc>("categories");

function listWithCounts(includeInactive: boolean) {
  return categories()
    .aggregate([
      { $match: includeInactive ? {} : { isActive: true } },
      {
        $lookup: {
          from: "listings",
          let: { categoryId: "$_id" },
          pipeline: [{ $match: { $expr: { $eq: ["$categoryId", "$$categoryId"] }, status: "approved" } }, { $count: "n" }],
          as: "available",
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
          image: 1,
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
