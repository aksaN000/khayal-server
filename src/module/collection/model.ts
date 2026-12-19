import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CollectionDoc, ListingDoc } from "../../types/index.js";
import { ON_VIEW } from "../listing/model.js";

const collections = () => getDB().collection<CollectionDoc>("collections");
const listings = () => getDB().collection<ListingDoc>("listings");

export const MAX_COLLECTIONS = 30;
export const MAX_WORKS = 60;
// works anyone may see: never a custom piece, never one from a suspended shop

const findById = (id: ObjectId) => collections().findOne({ _id: id });
const ofOwner = (ownerId: ObjectId, onlyPublic = false) =>
  collections()
    .find({ ownerId, ...(onlyPublic ? { public: true } : {}) })
    .sort({ updatedAt: -1 })
    .toArray();
const countOf = (ownerId: ObjectId) => collections().countDocuments({ ownerId });

async function insert(doc: Omit<CollectionDoc, "_id">) {
  const result = await collections().insertOne(doc as CollectionDoc);
  return { _id: result.insertedId, ...doc };
}

const update = (id: ObjectId, set: Partial<CollectionDoc>) => collections().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after" });
const remove = (id: ObjectId) => collections().deleteOne({ _id: id });

// newest additions first, and never past the limit
const addWork = (id: ObjectId, workId: ObjectId) =>
  collections().updateOne({ _id: id, workIds: { $ne: workId }, [`workIds.${MAX_WORKS - 1}`]: { $exists: false } }, { $push: { workIds: { $each: [workId], $position: 0 } }, $set: { updatedAt: new Date() } });
const removeWork = (id: ObjectId, workId: ObjectId) => collections().updateOne({ _id: id }, { $pull: { workIds: workId }, $set: { updatedAt: new Date() } });

const shownWork = (id: ObjectId) => listings().countDocuments({ _id: id, ...ON_VIEW }, { limit: 1 });

// the works a collection shows, in its own order
async function worksOf(ids: ObjectId[]) {
  const rows = await listings().find({ _id: { $in: ids }, ...ON_VIEW }, { projection: { embedding: 0, embeddingModel: 0, seed: 0, holds: 0, palette: 0 } }).toArray();
  const byId = new Map(rows.map((row) => [String(row._id), row]));
  return ids.map((id) => byId.get(String(id))).filter((row) => row !== undefined);
}

// for each card, in one query: how many of its works are on view (the same count its page shows) and a few covers
async function summariesOf(list: CollectionDoc[]) {
  const wanted = new Map(list.flatMap((c) => c.workIds).map((id) => [String(id), id]));
  const rows = await listings().find({ _id: { $in: [...wanted.values()] }, ...ON_VIEW }, { projection: { images: { $slice: 1 } } }).toArray();
  const thumb = new Map(rows.map((row) => [String(row._id), row.images[0]?.thumb ?? row.images[0]?.url ?? ""]));
  return list.map((c) => {
    const shown = c.workIds.filter((id) => thumb.has(String(id)));
    return { count: shown.length, covers: shown.map((id) => thumb.get(String(id))!).filter(Boolean).slice(0, 4) };
  });
}

const removeAllFor = (ownerId: ObjectId) => collections().deleteMany({ ownerId });

export const collectionModel = { findById, ofOwner, countOf, insert, update, remove, addWork, removeWork, shownWork, worksOf, summariesOf, removeAllFor };
