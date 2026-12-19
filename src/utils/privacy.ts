import type { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import type { UserDoc } from "../types/index.js";

const users = () => getDB().collection<UserDoc>("user");

export async function blockSet(viewer: ObjectId | null | undefined): Promise<ObjectId[]> {
  if (!viewer) return [];
  const [me, blockedMe] = await Promise.all([
    users().findOne({ _id: viewer }, { projection: { blocked: 1 } }),
    users().distinct("_id", { blocked: viewer }),
  ]);
  return [...(me?.blocked ?? []), ...blockedMe];
}

export async function blockedBetween(a: ObjectId, b: ObjectId) {
  const n = await users().countDocuments({ $or: [{ _id: a, blocked: b }, { _id: b, blocked: a }] }, { limit: 1 });
  return n > 0;
}

export const visibleCity = (user: Pick<UserDoc, "city" | "showCity">) => (user.showCity === false ? null : (user.city ?? null));

// the same rule inside a database projection
export const VISIBLE_CITY = { $cond: [{ $eq: ["$showCity", false] }, null, "$city"] };
