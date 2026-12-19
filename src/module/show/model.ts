import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ListingDoc, ShowDoc, ShowReminderDoc, ShowStatus, UserDoc } from "../../types/index.js";
import { ON_VIEW } from "../listing/model.js";

export type ShowState = "upcoming" | "on-view" | "past";

export function stateOf(show: Pick<ShowDoc, "opensAt" | "closesAt">, now = new Date()): ShowState {
  if (show.opensAt > now) return "upcoming";
  if (show.closesAt && show.closesAt < now) return "past";
  return "on-view";
}

// Shows made before curation existed carry only the published flag.
export const statusOf = (show: Pick<ShowDoc, "status" | "published">): ShowStatus => show.status ?? (show.published ? "published" : "draft");

const shows = () => getDB().collection<ShowDoc>("shows");
const reminders = () => getDB().collection<ShowReminderDoc>("showReminders");
const users = () => getDB().collection<UserDoc>("user");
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


// what a show can hang: works on public view, plus the curator's own works while the show is still being prepared
const hangable = (curatorId: ObjectId | null): Filter<ListingDoc> => (curatorId ? { $or: [ON_VIEW, { sellerId: curatorId, customFor: null }] } : ON_VIEW);

// everyone sees the works on view; the curator also sees their own unfinished ones, and the Khayal team sees all
async function worksFor(ids: ObjectId[], viewer: "admin" | ObjectId | null = null) {
  const rows = await listings()
    .find({ _id: { $in: ids }, ...(viewer === "admin" ? {} : hangable(viewer)) }, { projection: WORK_FIELDS })
    .toArray();
  const order = new Map(ids.map((id, index) => [String(id), index]));
  return rows.sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0));
}

// a proposal may only name works it is allowed to hang
async function allHangable(ids: ObjectId[], curatorId: ObjectId) {
  return (await listings().countDocuments({ _id: { $in: ids }, ...hangable(curatorId) })) === new Set(ids.map(String)).size;
}

function countLive(ids: ObjectId[]) {
  return listings().countDocuments({ _id: { $in: ids }, status: { $in: ["approved", "sold"] }, customFor: null });
}

function byCurator(curatorId: ObjectId) {
  return shows().find({ curatorId }).sort({ createdAt: -1 }).toArray();
}

function curatorOf(id: ObjectId) {
  return users().findOne({ _id: id }, { projection: { name: 1, image: 1, kind: 1, role: 1, artistVerified: 1, isBanned: 1 } });
}

async function toggleReminder(showId: ObjectId, userId: ObjectId) {
  const removed = await reminders().deleteOne({ showId, userId });
  if (removed.deletedCount) return false;
  await reminders().updateOne({ showId, userId }, { $setOnInsert: { showId, userId, createdAt: new Date() } }, { upsert: true });
  return true;
}

async function reminded(showId: ObjectId, userId: ObjectId) {
  return Boolean(await reminders().countDocuments({ showId, userId }, { limit: 1 }));
}

function reminderCount(showId: ObjectId) {
  return reminders().countDocuments({ showId });
}

// Takes one opened show whose reminders have not gone out yet, so two requests never send them twice.
async function claimOpened(now: Date) {
  return shows().findOneAndUpdate(
    { published: true, opensAt: { $lte: now }, $or: [{ remindersSentAt: null }, { remindersSentAt: { $exists: false } }] },
    { $set: { remindersSentAt: now } },
    { returnDocument: "after" },
  );
}

async function takeReminders(showId: ObjectId) {
  const rows = await reminders().find({ showId }, { projection: { userId: 1 } }).toArray();
  await reminders().deleteMany({ showId });
  return rows.map((row) => row.userId);
}

// Published shows someone curated, or that hung works they made, sell or are credited for.
async function involving(id: ObjectId) {
  const works = await listings().distinct("_id", { $or: [{ sellerId: id }, { "credit.userId": id }] });
  return shows()
    .find({ published: true, $or: [{ curatorId: id }, { workIds: { $in: works } }] })
    .sort({ opensAt: -1 })
    .limit(12)
    .toArray();
}

export const showModel = { list, findBySlug, findById, create, update, remove, worksFor, countLive, allHangable, byCurator, curatorOf, toggleReminder, reminded, reminderCount, claimOpened, takeReminders, involving };
