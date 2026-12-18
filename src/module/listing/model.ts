import type { Filter, ObjectId, Sort } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CategoryDoc, ListingDoc, UserDoc } from "../../types/index.js";

const listings = () => getDB().collection<ListingDoc>("listings");

async function findMany(filter: Filter<ListingDoc>, sort: Sort, skip: number, limit: number) {
  const [items, total] = await Promise.all([
    listings().find(filter, { projection: { seed: 0 } }).sort(sort).skip(skip).limit(limit).toArray(),
    listings().countDocuments(filter),
  ]);
  return { items, total };
}

function findById(id: ObjectId) {
  return listings().findOne({ _id: id }, { projection: { seed: 0 } });
}

async function insert(doc: Omit<ListingDoc, "_id">) {
  const result = await listings().insertOne(doc as ListingDoc);
  return { ...doc, _id: result.insertedId };
}

function update(id: ObjectId, set: Partial<ListingDoc>) {
  return listings().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after", projection: { seed: 0 } });
}

function remove(id: ObjectId) {
  return listings().deleteOne({ _id: id });
}

function incrementViews(id: ObjectId) {
  return listings().updateOne({ _id: id }, { $inc: { views: 1 } });
}

function countOrders(id: ObjectId) {
  return getDB().collection("orders").countDocuments({ listingId: id, status: { $nin: ["cancelled"] }, paymentStatus: { $ne: "unpaid" } });
}

function findCategory(id: ObjectId) {
  return getDB().collection<CategoryDoc>("categories").findOne({ _id: id });
}

function findCategoryBySlug(slug: string) {
  return getDB().collection<CategoryDoc>("categories").findOne({ slug });
}

function findSeller(id: ObjectId) {
  return getDB().collection<UserDoc>("user").findOne({ _id: id });
}

function findCredits() {
  return listings()
    .find({ original: { $ne: null }, status: { $in: ["approved", "sold"] } }, { projection: { title: 1, original: 1, category: 1 } })
    .sort({ "original.artist": 1, title: 1 })
    .toArray();
}

export const listingModel = { findMany, findById, insert, update, remove, incrementViews, countOrders, findCategory, findCategoryBySlug, findSeller, findCredits };
