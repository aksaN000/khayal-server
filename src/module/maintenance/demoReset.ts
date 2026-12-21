import type { Document, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CommentDoc, UserDoc } from "../../types/index.js";
import { DEMO_EMAILS } from "../../utils/demo.js";
import { appreciationModel } from "../appreciation/model.js";
import { commentModel } from "../comment/model.js";
import { followModel } from "../follow/model.js";
import { postModel } from "../post/model.js";
import { userModel } from "../user/model.js";

// The shared demo accounts can be changed by any visitor. Every night everything they can change goes back
// to how the sample data left it: their profiles and settings, the studios they run or work at, the works of
// those shops, and their posts, comments, appreciations, follows and show proposals.

type Snapshot = { _id: string; kind: "user" | "listing" | "post" | "comment" | "follow" | "appreciation" | "order" | "payment" | "review" | "collection"; at: Date; doc: Document };

const snapshots = () => getDB().collection<Snapshot>("demoSnapshots");
const users = () => getDB().collection<UserDoc>("user");

const USER_FIELDS = [
  "name", "image", "bio", "city", "address", "phone", "coverImage", "profileCover", "businessName", "businessDescription", "portfolioUrl", "makesArt",
  "hidden", "followersPublic", "followingPublic", "showCity", "personalize", "commentsFrom", "messagesFrom", "invitesFrom", "readReceipts", "reviewsAs",
  "showStudios", "noIndex", "notify", "blocked", "wishlist", "ownerId", "members", "roles", "commissions",
] as const;
// what a visit or an order changes on its own; never put back. The seller card follows the account, which is restored first.
const LIVE_FIELDS = ["_id", "views", "holds", "embedding", "embeddingModel", "appreciationCount", "commentCount", "seller"];
// what a real person's order changes on a work; a work someone really bought keeps these
const SALE_FIELDS = ["status", "stock"];

const pick = (doc: Document, fields: readonly string[]) => Object.fromEntries(fields.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]));
// dates are left alone: sample dates move forward every day
const content = (doc: Document) => Object.fromEntries(Object.entries(doc).filter(([key, value]) => !LIVE_FIELDS.includes(key) && !(value instanceof Date)));
// a deleted sample item comes back with its dates moved forward, like all sample dates are each day
const shifted = (doc: Document, by: number) => Object.fromEntries(Object.entries(doc).map(([key, value]) => [key, value instanceof Date ? new Date(value.getTime() + by) : value]));
// the same for orders, whose timeline and problem keep dates inside them
function deepShifted<T>(value: T, by: number): T {
  if (value instanceof Date) return new Date(value.getTime() + by) as T;
  if (Array.isArray(value)) return value.map((item) => deepShifted(item, by)) as T;
  if (value && typeof value === "object" && value.constructor === Object) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, deepShifted(item, by)])) as T;
  return value;
}

// The demo people and every studio one of them runs or works at.
export async function demoAccounts() {
  const people = await users().find({ email: { $in: [...DEMO_EMAILS] } }, { projection: { _id: 1 } }).toArray();
  const personIds = people.map((p) => p._id);
  const studios = await users().find({ kind: "studio", $or: [{ ownerId: { $in: personIds } }, { "members.userId": { $in: personIds } }] }, { projection: { _id: 1 } }).toArray();
  return { personIds, ids: [...personIds, ...studios.map((s) => s._id)] };
}

export async function takeDemoSnapshot() {
  const db = getDB();
  const { ids } = await demoAccounts();
  const at = new Date();
  const sampleOrders = await db.collection("orders").find({ seed: true, $or: [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }] }).toArray();
  const orderIds = sampleOrders.map((order) => order._id);
  const [accounts, listings, posts, comments, follows, appreciations, payments, reviews, collections] = await Promise.all([
    users().find({ _id: { $in: ids } }).toArray(),
    db.collection("listings").find({ sellerId: { $in: ids } }).toArray(),
    db.collection("posts").find({ authorId: { $in: ids }, seed: true }).toArray(),
    db.collection("comments").find({ authorId: { $in: ids }, seed: true }).toArray(),
    db.collection("follows").find({ followerId: { $in: ids } }).toArray(),
    db.collection("appreciations").find({ userId: { $in: ids } }).toArray(),
    db.collection("payments").find({ orderId: { $in: orderIds } }).toArray(),
    db.collection("reviews").find({ orderId: { $in: orderIds } }).toArray(),
    db.collection("collections").find({ ownerId: { $in: ids } }).toArray(),
  ]);
  const rows: Snapshot[] = [
    ...accounts.map((doc) => ({ _id: `user:${doc._id}`, kind: "user" as const, at, doc: { _id: doc._id, ...pick(doc, USER_FIELDS) } })),
    ...listings.map((doc) => ({ _id: `listing:${doc._id}`, kind: "listing" as const, at, doc })),
    ...posts.map((doc) => ({ _id: `post:${doc._id}`, kind: "post" as const, at, doc })),
    ...comments.map((doc) => ({ _id: `comment:${doc._id}`, kind: "comment" as const, at, doc })),
    ...follows.map((doc) => ({ _id: `follow:${doc.followerId}:${doc.followingId}`, kind: "follow" as const, at, doc: { followerId: doc.followerId, followingId: doc.followingId } })),
    ...appreciations.map((doc) => ({ _id: `appreciation:${doc.userId}:${doc.targetId}`, kind: "appreciation" as const, at, doc: { userId: doc.userId, targetType: doc.targetType, targetId: doc.targetId } })),
    ...sampleOrders.map((doc) => ({ _id: `order:${doc._id}`, kind: "order" as const, at, doc })),
    ...payments.map((doc) => ({ _id: `payment:${doc._id}`, kind: "payment" as const, at, doc })),
    ...reviews.map((doc) => ({ _id: `review:${doc._id}`, kind: "review" as const, at, doc })),
    ...collections.map((doc) => ({ _id: `collection:${doc._id}`, kind: "collection" as const, at, doc })),
  ];
  await snapshots().deleteMany({});
  if (rows.length) await snapshots().insertMany(rows);
  return rows.length;
}

async function restoreAccounts(rows: Snapshot[]) {
  for (const { doc } of rows) {
    const unset = Object.fromEntries(USER_FIELDS.filter((f) => doc[f] === undefined).map((f) => [f, 1 as const]));
    const { _id, ...set } = doc;
    await users().updateOne({ _id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
    const user = await users().findOne({ _id });
    if (!user) continue;
    if (user.role === "seller" || user.kind === "studio") await userModel.syncSellerSnapshot(user);
    await userModel.syncCommunity(user);
  }
}

// sold: works a real person has ordered since the snapshot, whose sale must stand
async function restoreDocs(collection: string, rows: Snapshot[], owner: Document, now: number, sold = new Set<string>()) {
  const col = getDB().collection(collection);
  const kept = rows.map((row) => row.doc._id as ObjectId);
  const extra = (await col.find({ ...owner, _id: { $nin: kept } }, { projection: { _id: 1 } }).toArray()).filter((row) => !sold.has(String(row._id)));
  const present = new Set((await col.find({ _id: { $in: kept } }, { projection: { _id: 1 } }).toArray()).map((row) => String(row._id)));
  const restore = (doc: Document) => (sold.has(String(doc._id)) ? Object.fromEntries(Object.entries(content(doc)).filter(([key]) => !SALE_FIELDS.includes(key))) : content(doc));
  const writes = rows.map(({ doc, at }) =>
    present.has(String(doc._id)) ? { updateOne: { filter: { _id: doc._id }, update: { $set: restore(doc) } } } : { insertOne: { document: shifted(doc, now - at.getTime()) } },
  );
  if (writes.length) await col.bulkWrite(writes, { ordered: false });
  return extra.map((row) => row._id as ObjectId);
}

export async function resetDemoAccounts(now = new Date()) {
  const db = getDB();
  const all = await snapshots().find({}).toArray();
  if (all.length === 0) return { snapshot: await takeDemoSnapshot() };
  const of = (kind: Snapshot["kind"]) => all.filter((row) => row.kind === kind);
  const accountsNow = await demoAccounts();
  const personIds = accountsNow.personIds;
  // a studio a visitor took the demo account out of still counts, so the restore below brings it back whole
  const ids = [...new Map([...accountsNow.ids, ...of("user").map((row) => row.doc._id as ObjectId)].map((id) => [String(id), id])).values()];
  const t = now.getTime();

  await restoreAccounts(of("user"));
  // a demo person never stays in a studio a visitor invited them into
  await users().updateMany({ kind: "studio", _id: { $nin: ids } }, { $pull: { members: { userId: { $in: personIds } } } });
  await db.collection("studioInvites").deleteMany({ $or: [{ studioId: { $in: ids } }, { userId: { $in: personIds } }] });

  // demo-run studios such as Nodi can take real orders when no demo account handles them
  const realSales = await db.collection("orders").distinct("listingId", { sellerId: { $in: ids }, buyerId: { $nin: ids }, seed: { $ne: true } });
  const newWorks = await restoreDocs("listings", of("listing"), { sellerId: { $in: ids } }, t, new Set(realSales.map(String)));
  if (newWorks.length) await db.collection("listings").deleteMany({ _id: { $in: newWorks } });

  const newPosts = await restoreDocs("posts", of("post"), { authorId: { $in: ids } }, t);
  const newCollections = await restoreDocs("collections", of("collection"), { ownerId: { $in: ids } }, t);
  if (newCollections.length) await db.collection("collections").deleteMany({ _id: { $in: newCollections } });
  for (const id of newPosts) await postModel.remove(id);

  const keptComments = new Set(of("comment").map((row) => String(row.doc._id)));
  const missingComments = of("comment").map((row) => row.doc._id as ObjectId);
  const present = new Set((await db.collection("comments").find({ _id: { $in: missingComments } }, { projection: { _id: 1 } }).toArray()).map((row) => String(row._id)));
  for (const { doc, at } of of("comment")) {
    if (present.has(String(doc._id))) continue;
    await db.collection("comments").insertOne(shifted(doc, t - at.getTime()));
    await db.collection(doc.targetType === "post" ? "posts" : "listings").updateOne({ _id: doc.targetId }, { $inc: { commentCount: 1 } });
  }
  for (const comment of await db.collection<CommentDoc>("comments").find({ authorId: { $in: ids } }).toArray()) {
    if (keptComments.has(String(comment._id))) continue;
    // a comment real people have answered stays, so their replies are not lost with it
    if (await db.collection("comments").countDocuments({ parentId: comment._id, authorId: { $nin: ids } }, { limit: 1 })) continue;
    await commentModel.remove(comment);
  }

  const follows = new Set(of("follow").map((row) => `${row.doc.followerId}:${row.doc.followingId}`));
  for (const row of await db.collection("follows").find({ followerId: { $in: ids } }).toArray()) {
    if (!follows.has(`${row.followerId}:${row.followingId}`)) await followModel.unfollow(row.followerId, row.followingId);
  }
  for (const { doc } of of("follow")) await followModel.follow(doc.followerId, doc.followingId);

  const liked = new Set(of("appreciation").map((row) => `${row.doc.userId}:${row.doc.targetId}`));
  const current = await db.collection("appreciations").find({ userId: { $in: ids } }).toArray();
  const appreciatedNow = new Set(current.map((row) => `${row.userId}:${row.targetId}`));
  for (const row of current) if (!liked.has(`${row.userId}:${row.targetId}`)) await appreciationModel.toggle(row.userId, row.targetType, row.targetId);
  for (const { doc } of of("appreciation")) if (!appreciatedNow.has(`${doc.userId}:${doc.targetId}`)) await appreciationModel.toggle(doc.userId, doc.targetType, doc.targetId);

  // orders visitors placed between demo accounts, with their payments and reviews; restoring the works above put their stock back
  const demoOrders = await db.collection("orders").distinct("_id", { buyerId: { $in: ids }, sellerId: { $in: ids }, seed: { $ne: true } });
  if (demoOrders.length) {
    await Promise.all([
      // a deleted checkout must not keep holding the work for half an hour
      db.collection<{ holds: { orderId: ObjectId }[] }>("listings").updateMany({ "holds.orderId": { $in: demoOrders } }, { $pull: { holds: { orderId: { $in: demoOrders } } } }),
      db.collection("orders").deleteMany({ _id: { $in: demoOrders } }),
      db.collection("payments").deleteMany({ orderId: { $in: demoOrders } }),
      db.collection("reviews").deleteMany({ orderId: { $in: demoOrders } }),
    ]);
  }

  const restoredOrders = await restoreOrders(of("order"), of("payment"), of("review"), t);
  // the bells go back to the sample too, so no note describes an order, follow or review the reset has undone
  const notes = await db.collection("notifications").deleteMany({ userId: { $in: ids }, seed: { $ne: true } });

  const shows = await db.collection("shows").deleteMany({ curatorId: { $in: ids }, seed: { $ne: true } });
  return { accounts: of("user").length, works: of("listing").length, removedWorks: newWorks.length, removedPosts: newPosts.length, removedShows: shows.deletedCount, removedOrders: demoOrders.length, restoredOrders, removedNotes: notes.deletedCount };
}

// Sample orders a demo visitor moved along (cancelled, confirmed, reviewed, reported) go back to how they were.
async function restoreOrders(orders: Snapshot[], payments: Snapshot[], reviews: Snapshot[], now: number) {
  const db = getDB();
  const ids = orders.map((row) => row.doc._id as ObjectId);
  if (ids.length === 0) return 0;
  const currentOrders = new Map((await db.collection("orders").find({ _id: { $in: ids } }).toArray()).map((doc) => [String(doc._id), doc]));
  const moved = orders.filter(({ doc }) => {
    const live = currentOrders.get(String(doc._id));
    return !live || ["status", "paymentStatus", "refundedAmount", "reviewed"].some((key) => live[key] !== doc[key]) || Boolean(live.problem) !== Boolean(doc.problem);
  });
  if (moved.length === 0) return 0;
  const movedIds = moved.map((row) => row.doc._id as ObjectId);
  const movedSet = new Set(movedIds.map(String));
  await db.collection("orders").bulkWrite(moved.map(({ doc, at }) => ({ replaceOne: { filter: { _id: doc._id }, replacement: deepShifted(doc, now - at.getTime()), upsert: true } })));
  const paymentRows = payments.filter((row) => movedSet.has(String(row.doc.orderId)));
  if (paymentRows.length) await db.collection("payments").bulkWrite(paymentRows.map(({ doc, at }) => ({ replaceOne: { filter: { _id: doc._id }, replacement: deepShifted(doc, now - at.getTime()), upsert: true } })));
  // reviews written on them by visitors go; the sample reviews come back
  await db.collection("reviews").deleteMany({ orderId: { $in: movedIds }, seed: { $ne: true } });
  const reviewRows = reviews.filter((row) => movedSet.has(String(row.doc.orderId)));
  if (reviewRows.length) await db.collection("reviews").bulkWrite(reviewRows.map(({ doc, at }) => ({ replaceOne: { filter: { _id: doc._id }, replacement: deepShifted(doc, now - at.getTime()), upsert: true } })));
  return moved.length;
}
