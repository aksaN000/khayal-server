import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { SellerApplicationDoc, UserDoc } from "../../types/index.js";

const applications = () => getDB().collection<SellerApplicationDoc>("sellerApplications");
const users = () => getDB().collection<UserDoc>("user");

// the latest application, or the latest of one kind: verification, a shop under the person's name, or a studio
function latestFor(userId: ObjectId, type?: SellerApplicationDoc["type"], studio = false) {
  const kind = !type ? {} : type === "verify" ? { type } : { type, businessName: studio ? { $ne: null } : null };
  return applications().findOne({ userId, ...kind }, { sort: { createdAt: -1 } });
}

async function create(doc: Omit<SellerApplicationDoc, "_id">) {
  const result = await applications().insertOne(doc as SellerApplicationDoc);
  return { ...doc, _id: result.insertedId };
}

function findById(id: ObjectId) {
  return applications().findOne({ _id: id });
}

async function findMany(filter: Filter<SellerApplicationDoc>, skip: number, limit: number) {
  const [items, total] = await Promise.all([
    applications().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    applications().countDocuments(filter),
  ]);
  return { items, total };
}

function decide(id: ObjectId, set: Partial<SellerApplicationDoc>) {
  return applications().findOneAndUpdate({ _id: id, status: "pending" }, { $set: set }, { returnDocument: "after" });
}

function findUser(id: ObjectId) {
  return users().findOne({ _id: id });
}

function updateUser(id: ObjectId, set: Partial<UserDoc>) {
  return users().updateOne({ _id: id }, { $set: { ...set, updatedAt: new Date() } });
}

export const applicationModel = { latestFor, create, findById, findMany, decide, findUser, updateUser };
