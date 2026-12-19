import type { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import type { UserDoc } from "../types/index.js";
import { accessOf, can } from "./studio.js";

export const DEMO_EMAILS = new Set(["demo.user@khayal.art", "demo.artist@khayal.art", "demo.nadia@khayal.art"]);
const SAMPLE_DOMAIN = "@sample.khayal.art";

export const SAMPLE_ONLY_MESSAGE = "This work belongs to a shop run by one of the shared demo accounts, so it can't take real orders. Works from Nodi Print Studio, Shilpa Archive Press and Alo Fine Art Prints can be collected in test mode.";

export const isDemo = (user: Pick<UserDoc, "email">) => DEMO_EMAILS.has(user.email);
export const isSample = (user: Pick<UserDoc, "email">) => isDemo(user) || user.email.endsWith(SAMPLE_DOMAIN);

export async function sampleOnly(sellerId: ObjectId) {
  const users = getDB().collection<UserDoc>("user");
  const seller = await users.findOne({ _id: sellerId }, { projection: { email: 1, kind: 1, ownerId: 1, members: 1, roles: 1 } });
  if (!seller) return false;
  if (isDemo(seller)) return true;
  if (seller.kind !== "studio") return false;
  const demoIds = await users.distinct("_id", { email: { $in: [...DEMO_EMAILS] } });
  return demoIds.some((id) => can(accessOf(seller, id), "orders"));
}
