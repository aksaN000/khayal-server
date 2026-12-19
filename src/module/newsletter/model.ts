import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

export type SubscriberDoc = { _id: ObjectId; email: string; createdAt: Date; seed?: boolean };

const subscribers = () => getDB().collection<SubscriberDoc>("newsletter");

// one row per address, so signing up twice changes nothing
function subscribe(email: string) {
  return subscribers().updateOne({ email }, { $setOnInsert: { email, createdAt: new Date() } }, { upsert: true });
}

async function list(filter: Filter<SubscriberDoc>, skip: number, limit: number) {
  const [items, total] = await Promise.all([subscribers().find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(), subscribers().countDocuments(filter)]);
  return { items, total };
}

const remove = (id: ObjectId) => subscribers().deleteOne({ _id: id });
const removeEmail = (email: string) => subscribers().deleteMany({ email: email.toLowerCase() });
const findEmail = (email: string) => subscribers().findOne({ email: email.toLowerCase() }, { projection: { email: 1, createdAt: 1 } });

export const newsletterModel = { subscribe, list, remove, removeEmail, findEmail };
