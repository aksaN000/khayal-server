import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ListingDoc, ShowDoc } from "../../types/index.js";

export type ShowState = "upcoming" | "on-view" | "past";

export function stateOf(show: Pick<ShowDoc, "opensAt" | "closesAt">, now = new Date()): ShowState {
  if (show.opensAt > now) return "upcoming";
  if (show.closesAt && show.closesAt < now) return "past";
  return "on-view";
}

const shows = () => getDB().collection<ShowDoc>("shows");
const listings = () => getDB().collection<ListingDoc>("listings");

const WORK_FIELDS = {
  title: 1,
  images: 1,
  price: 1,
  status: 1,
  kind: 1,
  editionSize: 1,
  stock: 1,
  medium: 1,
  widthCm: 1,
  heightCm: 1,
  framed: 1,
  original: 1,
  category: 1,
  seller: 1,
  sellerId: 1,
} as const;

function list(filter: Filter<ShowDoc>) {
  return shows().find(filter).sort({ opensAt: -1 }).toArray();
}

function findBySlug(slug: string) {
  return shows().findOne({ slug });
}

function findById(id: ObjectId) {
  return shows().findOne({ _id: id });
}

async function create(doc: Omit<ShowDoc, "_id">) {
  const result = await shows().insertOne(doc as ShowDoc);
  return { ...doc, _id: result.insertedId } as ShowDoc;
}

function update(id: ObjectId, changes: Partial<ShowDoc>) {
  return shows().findOneAndUpdate({ _id: id }, { $set: { ...changes, updatedAt: new Date() } }, { returnDocument: "after" });
}

function remove(id: ObjectId) {
  return shows().deleteOne({ _id: id });
}

async function worksFor(ids: ObjectId[], includeHidden = false) {
  const rows = await listings()
    .find({ _id: { $in: ids }, ...(includeHidden ? {} : { status: { $in: ["approved", "sold"] }, "seller.suspended": { $ne: true } }) }, { projection: WORK_FIELDS })
    .toArray();
  const order = new Map(ids.map((id, index) => [String(id), index]));
  return rows.sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0));
}

function countLive(ids: ObjectId[]) {
  return listings().countDocuments({ _id: { $in: ids }, status: { $in: ["approved", "sold"] } });
}

export const showModel = { list, findBySlug, findById, create, update, remove, worksFor, countLive };
