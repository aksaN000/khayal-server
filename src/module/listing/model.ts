import type { Filter, ObjectId, Sort } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CategoryDoc, ListingDoc, UserDoc } from "../../types/index.js";

const HIDDEN = { seed: 0, embedding: 0, embeddingModel: 0, holds: 0 } as const;

const listings = () => getDB().collection<ListingDoc>("listings");

// a work anyone may see: live or sold, not a private custom piece, from a seller who is not suspended (Live mode suspends the samples)
export const ON_VIEW: Filter<ListingDoc> = { status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } };

async function findMany(filter: Filter<ListingDoc>, sort: Sort, skip: number, limit: number) {
  const [items, total] = await Promise.all([
    listings().find(filter, { projection: HIDDEN }).sort(sort).skip(skip).limit(limit).toArray(),
    listings().countDocuments(filter),
  ]);
  return { items, total };
}

function findById(id: ObjectId) {
  return listings().findOne({ _id: id }, { projection: HIDDEN });
}

// every public work in a few fields, for the colour field (a bird's-eye view of the whole collection)
function findSpectrum(filter: Filter<ListingDoc>) {
  return listings()
    .find(filter, { projection: { title: 1, images: { $slice: 1 }, palette: { $slice: 4 }, colours: 1, "seller.name": 1, "seller.businessName": 1 } })
    .sort({ createdAt: -1 })
    .limit(1000)
    .toArray();
}

// which kinds and conditions the public works actually have, so the browse filters only offer choices that can match
async function findFacets(filter: Filter<ListingDoc>) {
  const [kinds, conditions, colours] = await Promise.all([listings().distinct("kind", filter), listings().distinct("condition", filter), listings().distinct("colours", filter)]);
  return { kinds: kinds.filter(Boolean), conditions: conditions.filter(Boolean), colours: colours.filter(Boolean) };
}

async function countByCategory(filter: Filter<ListingDoc>) {
  const rows = await listings()
    .aggregate<{ _id: ObjectId; n: number }>([{ $match: filter }, { $group: { _id: "$categoryId", n: { $sum: 1 } } }])
    .toArray();
  return Object.fromEntries(rows.filter((row) => row._id).map((row) => [String(row._id), row.n]));
}

// the work the team chose for the home page, kept with the other site settings
const WEEK = "work-of-the-week";
const meta = () => getDB().collection<{ _id: string; listingId: ObjectId; at: Date }>("meta");

// a pick lasts seven days; after that the home page goes back to the most viewed featured work
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

async function weekPick() {
  const doc = await meta().findOne({ _id: WEEK });
  return doc && Date.now() - doc.at.getTime() < WEEK_MS ? doc.listingId : null;
}

// taking the star off the work of the week ends the pick too, so the home page goes back to its own choice
function clearWeekPick(listingId: ObjectId) {
  return meta().deleteOne({ _id: WEEK, listingId });
}

function setWeekPick(listingId: ObjectId) {
  return meta().updateOne({ _id: WEEK }, { $set: { listingId, at: new Date() } }, { upsert: true });
}

async function insert(doc: Omit<ListingDoc, "_id">) {
  const result = await listings().insertOne(doc as ListingDoc);
  return { ...doc, _id: result.insertedId };
}

function update(id: ObjectId, set: Partial<ListingDoc>) {
  return listings().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after", projection: HIDDEN });
}

function remove(id: ObjectId) {
  return listings().deleteOne({ _id: id });
}

// A custom piece taken back before anyone started paying for it.
function withdrawCustomPiece(id: ObjectId, conversationId: ObjectId) {
  // a checkout that ran out does not count, only someone paying right now
  return listings().deleteOne({ _id: id, conversationId, customFor: { $ne: null }, status: "reserved", holds: { $not: { $elemMatch: { until: { $gt: new Date() } } } } });
}

const views = () => getDB().collection<{ listingId: ObjectId; day: Date; n: number; seed?: boolean }>("listingViews");
const DAY_MS = 24 * 60 * 60 * 1000;

// the all-time count on the work, and today's count for the week's trending
function incrementViews(id: ObjectId) {
  const day = new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS);
  return Promise.all([listings().updateOne({ _id: id }, { $inc: { views: 1 } }), views().updateOne({ listingId: id, day, seed: { $ne: true } }, { $inc: { n: 1 } }, { upsert: true })]);
}

// public works most looked at in the last seven days, with that week's count
async function findTrending(filter: Filter<ListingDoc>, limit: number) {
  const since = new Date(Date.now() - 7 * DAY_MS);
  // works that are not on view (a Live site's hidden samples, say) drop out before the top ones are picked
  const rows = await views()
    .aggregate<{ week: number; work: ListingDoc }>([
      { $match: { day: { $gte: since } } },
      { $group: { _id: "$listingId", week: { $sum: "$n" } } },
      { $lookup: { from: "listings", let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$id"] } } }, { $match: filter }, { $project: HIDDEN }], as: "work" } },
      { $unwind: "$work" },
      { $sort: { week: -1, _id: -1 } },
      { $limit: limit },
    ])
    .toArray();
  return rows.map((row) => ({ ...row.work, weekViews: row.week }));
}

function countOrders(id: ObjectId) {
  return getDB().collection("orders").countDocuments({ listingId: id, status: { $nin: ["cancelled"] }, paymentStatus: { $ne: "unpaid" } });
}

function findCategoryBySlug(slug: string) {
  return getDB().collection<CategoryDoc>("categories").findOne({ slug });
}

function findSeller(id: ObjectId) {
  return getDB().collection<UserDoc>("user").findOne({ _id: id });
}

function findCredits() {
  return listings()
    .find({ original: { $ne: null }, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } }, { projection: { title: 1, original: 1, category: 1 } })
    .sort({ "original.artist": 1, title: 1 })
    .toArray();
}

async function findByIds(ids: ObjectId[]) {
  const rows = await listings().find({ _id: { $in: ids } }, { projection: HIDDEN }).toArray();
  const order = new Map(ids.map((id, i) => [String(id), i]));
  return rows.sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0));
}

function hasActiveHold(id: ObjectId) {
  return listings().countDocuments({ _id: id, holds: { $elemMatch: { until: { $gt: new Date() } } } }, { limit: 1 }).then(Boolean);
}

// A closed shop's works leave public view, each remembering where it was, so reopening the shop brings them back.
function closeShopWorks(sellerId: ObjectId, reason: string) {
  return listings().updateMany({ sellerId, status: { $in: ["approved", "pending"] }, customFor: null }, [
    { $set: { hiddenFrom: "$status", shopClosed: true, status: "rejected", rejectionReason: reason, isFeatured: false, updatedAt: new Date() } },
  ]);
}

function reopenShopWorks(sellerId: ObjectId) {
  return listings().updateMany({ sellerId, shopClosed: true }, [{ $set: { status: "$hiddenFrom", rejectionReason: null, updatedAt: new Date() } }, { $unset: ["hiddenFrom", "shopClosed"] }]);
}

export const listingModel = { hasActiveHold, closeShopWorks, reopenShopWorks, findMany, findSpectrum, findFacets, countByCategory, weekPick, setWeekPick, clearWeekPick, findByIds, findById, insert, update, remove, withdrawCustomPiece, incrementViews, findTrending, countOrders, findCategoryBySlug, findSeller, findCredits };
