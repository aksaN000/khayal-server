import type { Filter, ObjectId, Sort, UpdateFilter } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ListingDoc, OrderDoc, OrderEvent, UserDoc } from "../../types/index.js";

const orders = () => getDB().collection<OrderDoc>("orders");
const listings = () => getDB().collection<ListingDoc>("listings");
const users = () => getDB().collection<UserDoc>("user");

async function insert(doc: Omit<OrderDoc, "_id"> & { _id: ObjectId }) {
  await orders().insertOne(doc as OrderDoc);
  return doc as OrderDoc;
}

function findById(id: ObjectId) {
  return orders().findOne({ _id: id });
}

function findOpenCheckout(buyerId: ObjectId, listingId: ObjectId, now: Date) {
  return orders().findOne({ buyerId, listingId, status: "pending", holdUntil: { $gt: now } });
}

function countOpenCheckouts(buyerId: ObjectId, now: Date) {
  return orders().countDocuments({ buyerId, status: "pending", holdUntil: { $gt: now } });
}

async function findMany(filter: Filter<OrderDoc>, sort: Sort, skip: number, limit: number) {
  const [items, total] = await Promise.all([orders().find(filter).sort(sort).skip(skip).limit(limit).toArray(), orders().countDocuments(filter)]);
  return { items, total };
}

function transition(id: ObjectId, match: Filter<OrderDoc>, set: Partial<OrderDoc>, event: OrderEvent, extra: UpdateFilter<OrderDoc> = {}) {
  return orders().findOneAndUpdate(
    { _id: id, ...match },
    { ...extra, $set: { ...set, updatedAt: event.at }, $push: { timeline: event } },
    { returnDocument: "after" },
  );
}

function update(id: ObjectId, set: Partial<OrderDoc>) {
  return orders().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after" });
}

function findListing(id: ObjectId) {
  return listings().findOne({ _id: id });
}

function findUser(id: ObjectId) {
  return users().findOne({ _id: id });
}

const activeHolds = (now: Date) => ({ $size: { $filter: { input: { $ifNull: ["$holds", []] }, cond: { $gt: ["$$this.until", now] } } } });

async function claimListing(listingId: ObjectId, orderId: ObjectId, until: Date, now: Date) {
  await listings().updateOne({ _id: listingId }, { $pull: { holds: { until: { $lte: now } } } });
  return listings().findOneAndUpdate(
    { _id: listingId, status: { $in: ["approved", "reserved"] }, "seller.suspended": { $ne: true }, stock: { $gt: 0 }, $expr: { $lt: [activeHolds(now), "$stock"] } },
    { $push: { holds: { orderId, until } } },
    { returnDocument: "after" },
  );
}

function releaseListing(listingId: ObjectId, orderId: ObjectId) {
  return listings().updateOne({ _id: listingId }, { $pull: { holds: { orderId } } });
}

function markListingSold(listingId: ObjectId, orderId: ObjectId, now: Date) {
  const held = { holds: { $elemMatch: { orderId } } };
  const free = { $expr: { $lt: [activeHolds(now), "$stock"] } };
  return listings().findOneAndUpdate(
    { _id: listingId, status: { $in: ["approved", "reserved"] }, stock: { $gt: 0 }, $or: [held, free] },
    [
      // print numbers: a number freed by a cancelled order is given out again first, so no number is ever issued twice or skipped
      { $set: { _free: { $ifNull: ["$editionFree", []] }, _issued: { $ifNull: ["$editionIssued", { $subtract: [{ $ifNull: ["$editionSize", 1] }, "$stock"] }] } } },
      { $set: { lastEdition: { $cond: [{ $gt: [{ $size: "$_free" }, 0] }, { $min: "$_free" }, { $add: ["$_issued", 1] }] } } },
      {
        $set: {
          editionFree: { $filter: { input: "$_free", cond: { $ne: ["$$this", "$lastEdition"] } } },
          editionIssued: { $max: ["$_issued", "$lastEdition"] },
          holds: { $filter: { input: { $ifNull: ["$holds", []] }, cond: { $ne: ["$$this.orderId", orderId] } } },
          stock: { $subtract: ["$stock", 1] },
          updatedAt: now,
        },
      },
      { $set: { status: { $cond: [{ $lte: ["$stock", 0] }, "sold", "$status"] }, isFeatured: { $cond: [{ $lte: ["$stock", 0] }, false, "$isFeatured"] } } },
      { $unset: ["_free", "_issued"] },
    ],
    { returnDocument: "after" },
  );
}

// A cancelled or refunded order gives its print back: the stock returns (also while the work is being reviewed again)
// and its number goes back on the list to be issued next.
function relistListing(listingId: ObjectId, edition?: string | null) {
  const number = edition ? Number.parseInt(edition, 10) : Number.NaN;
  return listings().updateOne({ _id: listingId, status: { $in: ["approved", "sold", "reserved", "pending", "rejected"] } }, [
    {
      $set: {
        stock: { $add: [{ $ifNull: ["$stock", 0] }, 1] },
        ...(Number.isInteger(number) ? { editionFree: { $concatArrays: [{ $ifNull: ["$editionFree", []] }, [number]] } } : {}),
        updatedAt: new Date(),
      },
    },
    // a sold-out work is available again; a custom piece goes back to waiting for its person, never to the public
    { $set: { status: { $cond: [{ $ne: ["$status", "sold"] }, "$status", { $cond: [{ $gt: ["$customFor", null] }, "reserved", "approved"] }] } } },
  ]);
}

async function expireCheckouts(now: Date) {
  const stale = await orders().find({ status: "pending", holdUntil: { $lte: now } }, { projection: { _id: 1, listingId: 1 } }).toArray();
  if (stale.length === 0) return 0;
  // the note is dated when the hold ran out, not when this clean-up happened to run (which can be hours later)
  const ended = { $ifNull: ["$holdUntil", now] };
  await orders().updateMany({ _id: { $in: stale.map((order) => order._id) }, status: "pending" }, [
    {
      $set: {
        status: "cancelled",
        paymentStatus: "failed",
        holdUntil: null,
        updatedAt: now,
        timeline: {
          $concatArrays: [{ $ifNull: ["$timeline", []] }, [{ status: "cancelled", at: ended, note: "The 30 minute checkout ended without payment, so the work was released", by: "system" }]],
        },
      },
    },
  ]);
  await listings().updateMany({ "holds.until": { $lte: now } }, { $pull: { holds: { until: { $lte: now } } } });
  return stale.length;
}

const notSample = (skip: boolean) => (skip ? { seed: { $ne: true } } : {});

function findUnshippedSince(before: Date, skipSamples = false) {
  return orders().find({ status: "confirmed", paymentStatus: "paid", paidAt: { $lte: before }, ...notSample(skipSamples) }).toArray();
}

function findShippedSince(before: Date, skipSamples = false) {
  return orders().find({ status: "shipped", shippedAt: { $lte: before }, problem: null, ...notSample(skipSamples) }).toArray();
}

export const orderModel = {
  insert,
  findById,
  findOpenCheckout,
  countOpenCheckouts,
  findMany,
  transition,
  update,
  findListing,
  findUser,
  claimListing,
  releaseListing,
  markListingSold,
  relistListing,
  expireCheckouts,
  findUnshippedSince,
  findShippedSince,
};
