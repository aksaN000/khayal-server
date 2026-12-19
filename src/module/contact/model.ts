import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

export type ContactMessage = {
  name: string;
  email: string;
  topic: string;
  message: string;
  status: "new" | "read";
  createdAt: Date;
};

const messages = () => getDB().collection<ContactMessage>("contactMessages");

async function create(doc: ContactMessage) {
  const result = await messages().insertOne(doc);
  return result.insertedId;
}

function list(limit: number, filter: Record<string, unknown> = {}) {
  return messages().find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
}

function markRead(id: ObjectId) {
  return messages().updateOne({ _id: id }, { $set: { status: "read" } });
}

export const contactModel = { create, list, markRead };
