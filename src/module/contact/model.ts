import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { pageOf } from "../../utils/paging.js";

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

// a page of notes, with the totals the tabs show
async function list(filter: Record<string, unknown>, unreadOnly: boolean, requested: number, limit: number) {
  const shown = unreadOnly ? { ...filter, status: "new" } : filter;
  const [total, unread, all] = await Promise.all([messages().countDocuments(shown), messages().countDocuments({ ...filter, status: "new" }), messages().countDocuments(filter)]);
  const { skip, meta } = pageOf(requested, limit, total);
  const items = await messages().find(shown).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
  return { items, unread, all, meta };
}

function markRead(id: ObjectId) {
  return messages().updateOne({ _id: id }, { $set: { status: "read" } });
}

export const contactModel = { create, list, markRead };
