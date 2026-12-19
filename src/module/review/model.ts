import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { OrderDoc, ReviewDoc } from "../../types/index.js";

const reviews = () => getDB().collection<ReviewDoc>("reviews");
const orders = () => getDB().collection<OrderDoc>("orders");

async function insert(doc: Omit<ReviewDoc, "_id">) {
  const result = await reviews().insertOne(doc as ReviewDoc);
  return { ...doc, _id: result.insertedId };
}

function findById(id: ObjectId) {
  return reviews().findOne({ _id: id });
}

function findOrder(id: ObjectId) {
  return orders().findOne({ _id: id });
}

function markOrderReviewed(id: ObjectId, at: Date) {
  return orders().updateOne(
    { _id: id },
    { $set: { reviewed: true, updatedAt: at }, $push: { timeline: { status: "reviewed", at, note: "The buyer left a review", by: "buyer" } } },
  );
}

async function findMany(filter: Filter<ReviewDoc>, skip: number, limit: number) {
  const [items, total] = await Promise.all([reviews().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(), reviews().countDocuments(filter)]);
  return { items, total };
}

async function summary(sellerId: ObjectId) {
  const rows = await reviews()
    .aggregate<{ rating: number; n: number }>([
      { $match: { sellerId, isHidden: { $ne: true } } },
      { $group: { _id: "$rating", n: { $sum: 1 } } },
      { $project: { _id: 0, rating: "$_id", n: 1 } },
    ])
    .toArray();
  const count = rows.reduce((sum, row) => sum + row.n, 0);
  return {
    count,
    average: count ? Math.round((rows.reduce((sum, row) => sum + row.rating * row.n, 0) / count) * 10) / 10 : null,
    breakdown: [5, 4, 3, 2, 1].map((rating) => ({ rating, n: rows.find((row) => row.rating === rating)?.n ?? 0 })),
  };
}

function setVisibility(id: ObjectId, isHidden: boolean, reason: string | null) {
  return reviews().findOneAndUpdate({ _id: id }, { $set: { isHidden, hiddenReason: isHidden ? reason : null } }, { returnDocument: "after" });
}

function remove(id: ObjectId) {
  return reviews().deleteOne({ _id: id });
}

function recentPublic(limit: number) {
  return reviews()
    .find({ isHidden: { $ne: true }, reviewerBanned: { $ne: true }, rating: { $gte: 4 }, comment: { $ne: "" } })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
}

export const reviewModel = { insert, findById, findOrder, markOrderReviewed, findMany, summary, setVisibility, remove, recentPublic };
