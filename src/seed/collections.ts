import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { CollectionDoc, ListingDoc, UserDoc } from "../types/index.js";

const stableId = (value: string) => new ObjectId(createHash("sha256").update(`collection:${value}`).digest("hex").slice(0, 24));
const HOUR = 60 * 60 * 1000;

// Sample collections: what a few people gathered, so profiles and the saved works page show the idea.
const PLANS: { key: string; email: string; name: string; note: string; public: boolean; hours: number; filter: Record<string, unknown>; take: number }[] = [
  { key: "nusrat-reading", email: "demo.user@khayal.art", name: "For the reading corner", note: "Quiet blues and greens for the chair by the window.", public: true, hours: 30, filter: { colours: { $in: ["blue", "teal"] } }, take: 6 },
  { key: "nusrat-birds", email: "demo.user@khayal.art", name: "Birds for Ammu's birthday", note: "She feeds the sparrows every morning. One of these, maybe framed.", public: false, hours: 80, filter: { "category.slug": "birds-and-animals" }, take: 4 },
  { key: "shuvo-rivers", email: "shuvo.collector@sample.khayal.art", name: "Rivers I keep coming back to", note: "Growing up beside the Surma, I look for water in every room.", public: true, hours: 120, filter: { "category.slug": "rivers-and-boats" }, take: 6 },
  { key: "mehjabin-ink", email: "mehjabin.collector@sample.khayal.art", name: "Ink and paper", note: "Nothing but black lines and the warmth of old paper.", public: true, hours: 200, filter: { colours: "ink" }, take: 8 },
];

export async function seedCollections(db: Db, now: number) {
  const users = db.collection<UserDoc>("user");
  const listings = db.collection<ListingDoc>("listings");
  const collections = db.collection<CollectionDoc>("collections");
  let count = 0;
  for (const plan of PLANS) {
    const owner = await users.findOne({ email: plan.email }, { projection: { _id: 1 } });
    if (!owner) continue;
    const works = await listings.find({ ...plan.filter, seed: true, status: "approved", customFor: null }, { projection: { _id: 1 } }).sort({ views: -1 }).limit(plan.take).toArray();
    const at = new Date(now - plan.hours * HOUR);
    const doc: CollectionDoc = { _id: stableId(plan.key), ownerId: owner._id, name: plan.name, note: plan.note, public: plan.public, workIds: works.map((w) => w._id), seed: true, createdAt: at, updatedAt: at };
    await collections.replaceOne({ _id: doc._id }, doc, { upsert: true });
    // gathered works are saved works too
    await users.updateOne({ _id: owner._id }, { $addToSet: { wishlist: { $each: doc.workIds } } });
    count++;
  }
  return count;
}
