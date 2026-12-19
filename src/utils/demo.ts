import type { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import type { StudioPermission, UserDoc } from "../types/index.js";
import { accessOf, can } from "./studio.js";

export const DEMO_EMAILS = new Set(["demo.user@khayal.art", "demo.artist@khayal.art", "demo.nadia@khayal.art"]);
const SAMPLE_DOMAIN = "@sample.khayal.art";

export const SAMPLE_ONLY_MESSAGE = "This work belongs to a shop run by one of the shared demo accounts, so it can't take orders from your account: every visitor can see its orders. Sign in as the demo explorer to try it, or collect from Nodi Print Studio, Shilpa Archive Press or Alo Fine Art Prints in test mode.";

export const isDemo = (user: Pick<UserDoc, "email">) => DEMO_EMAILS.has(user.email);
export const isSample = (user: Pick<UserDoc, "email">) => isDemo(user) || user.email.endsWith(SAMPLE_DOMAIN);

export async function demoCan(account: Pick<UserDoc, "email" | "kind" | "ownerId" | "members" | "roles">, permission: StudioPermission) {
  if (isDemo(account)) return true;
  if (account.kind !== "studio") return false;
  const demoIds = await getDB().collection<UserDoc>("user").distinct("_id", { email: { $in: [...DEMO_EMAILS] } });
  return demoIds.some((id) => can(accessOf(account, id), permission));
}

export async function sampleOnly(sellerId: ObjectId) {
  const seller = await getDB().collection<UserDoc>("user").findOne({ _id: sellerId }, { projection: { email: 1, kind: 1, ownerId: 1, members: 1, roles: 1 } });
  return seller ? demoCan(seller, "orders") : false;
}

// A shop that is part of the sample content: a sample or demo account, a seeded studio, or a studio one of them owns.
export async function sampleSeller(sellerId: ObjectId) {
  const users = getDB().collection<UserDoc & { seed?: boolean }>("user");
  const seller = await users.findOne({ _id: sellerId }, { projection: { email: 1, kind: 1, ownerId: 1, seed: 1 } });
  if (!seller) return false;
  if (isSample(seller) || seller.seed) return true;
  const owner = seller.kind === "studio" && seller.ownerId ? await users.findOne({ _id: seller.ownerId }, { projection: { email: 1 } }) : null;
  return Boolean(owner && isSample(owner));
}
