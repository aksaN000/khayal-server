import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { hasShop, isVerifiedArtist, makesArt } from "../../utils/artist.js";
import { visibleCity } from "../../utils/privacy.js";
import type { AppreciationDoc, AuthorSnapshot, ListingDoc, PostDoc, TargetType, UserDoc } from "../../types/index.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { ON_VIEW } from "../listing/model.js";

const posts = () => getDB().collection<PostDoc>("posts");
const listings = () => getDB().collection<ListingDoc>("listings");
const users = () => getDB().collection<UserDoc>("user");

const VISIBLE: Filter<PostDoc> = { isHidden: { $ne: true }, authorBanned: { $ne: true }, authorHidden: { $ne: true } };

export function identityOf(user: UserDoc, as: "self" | "studio"): AuthorSnapshot {
  if (user.kind === "studio" || (as === "studio" && hasShop(user) && user.businessName)) {
    const name = user.businessName ?? user.name;
    return { id: user._id, name, image: user.image ?? null, businessName: name, isArtist: true, type: "studio", city: visibleCity(user) };
  }
  return { id: user._id, name: user.name, image: user.image ?? null, businessName: null, isArtist: isVerifiedArtist(user), type: makesArt(user) ? "artist" : "member", city: visibleCity(user) };
}

export async function authorSnapshot(id: ObjectId, as: "self" | "studio" = "self"): Promise<AuthorSnapshot | null> {
  const user = await users().findOne({ _id: id }, { projection: { kind: 1, name: 1, image: 1, businessName: 1, role: 1, sellerStatus: 1, makesArt: 1, artistVerified: 1, city: 1, showCity: 1, hidden: 1, isBanned: 1 } });
  if (!user || user.isBanned) return null;
  return identityOf(user, as);
}

async function insert(doc: Omit<PostDoc, "_id">) {
  const result = await posts().insertOne(doc as PostDoc);
  return { ...doc, _id: result.insertedId } as PostDoc;
}

function findById(id: ObjectId) {
  return posts().findOne({ _id: id });
}

function findOwnListing(id: ObjectId, sellerId: ObjectId) {
  return listings().findOne({ _id: id, sellerId, status: { $in: ["approved", "sold"] }, customFor: null }, { projection: { title: 1, price: 1, images: { $slice: 1 }, status: 1 } });
}

function update(id: ObjectId, set: Partial<PostDoc>) {
  return posts().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after" });
}

async function remove(id: ObjectId) {
  await Promise.all([
    posts().deleteOne({ _id: id }),
    getDB().collection("comments").deleteMany({ targetType: "post", targetId: id }),
    getDB().collection("appreciations").deleteMany({ targetType: "post", targetId: id }),
  ]);
}

export type PostFilter = { kind?: PostDoc["kind"]; custom?: string; from?: "artist" | "studio"; as?: "self" | "studio"; exclude?: ObjectId[] };

const extra = (f: PostFilter = {}): Filter<PostDoc> => ({
  ...(f.custom ? { kind: "other" as const, customKind: f.custom } : f.kind ? { kind: f.kind } : {}),
  ...(f.from ? { "author.type": f.from } : {}),
  ...(f.exclude?.length ? { authorId: { $nin: f.exclude } } : {}),
  ...(f.as === "studio" ? { postedAs: "studio" } : f.as === "self" ? { postedAs: { $ne: "studio" } } : {}),
});

function postsBefore(authorIds: ObjectId[] | null, before: Date | undefined, limit: number, f: PostFilter = {}) {
  const filter: Filter<PostDoc> = { ...VISIBLE, ...extra(f), ...(authorIds ? { authorId: { $in: authorIds } } : {}), ...(before ? { createdAt: { $lt: before } } : {}) };
  return posts().find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
}

function worksBefore(sellerIds: ObjectId[], before: Date | undefined, limit: number) {
  return listings()
    .aggregate<ListingDoc & { at: Date }>([
      { $match: { sellerId: { $in: sellerIds }, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } } },
      { $addFields: { at: { $ifNull: ["$approvedAt", "$createdAt"] } } },
      ...(before ? [{ $match: { at: { $lt: before } } }] : []),
      { $sort: { at: -1 } },
      { $limit: limit },
      { $project: { embedding: 0, embeddingModel: 0, seed: 0, description: 0 } },
    ])
    .toArray();
}

function popular(skip: number, limit: number, f: PostFilter = {}, keepScore = false) {
  const since = new Date(Date.now() - (f.kind || f.custom || f.from ? 3650 : 120) * 24 * 3600 * 1000);
  return posts()
    .aggregate<PostDoc & { score?: number }>([
      { $match: { ...VISIBLE, ...extra(f), createdAt: { $gte: since } } },
      {
        $addFields: {
          score: {
            $divide: [
              { $add: [{ $multiply: ["$appreciationCount", 2] }, { $multiply: ["$commentCount", 3] }, 4] },
              { $pow: [{ $add: [{ $divide: [{ $subtract: [new Date(), "$createdAt"] }, 3600 * 1000 * 24] }, 2] }, 0.6] },
            ],
          },
        },
      },
      { $sort: { score: -1, createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      ...(keepScore ? [] : [{ $project: { score: 0 } }]),
    ])
    .toArray();
}

function byAuthor(authorId: ObjectId, skip: number, limit: number, f: PostFilter = {}, owner = false) {
  const base: Filter<PostDoc> = owner ? { isHidden: { $ne: true }, authorBanned: { $ne: true } } : VISIBLE;
  const filter: Filter<PostDoc> = { ...base, ...extra(f), authorId };
  return Promise.all([posts().find(filter).sort({ pinned: -1, createdAt: -1 }).skip(skip).limit(limit).toArray(), posts().countDocuments(filter)]);
}

// Posts about one work, oldest first, so they read as the story of how it was made.
function aboutWork(listingId: ObjectId, blocked: ObjectId[], limit = 12) {
  return posts()
    .find({ ...VISIBLE, linkedListingId: listingId, authorId: { $nin: blocked } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .toArray();
}

function addView(id: ObjectId) {
  return posts().updateOne({ _id: id }, { $inc: { views: 1 } });
}

async function pin(authorId: ObjectId, id: ObjectId, pinned: boolean) {
  if (pinned) await posts().updateMany({ authorId, pinned: true }, { $set: { pinned: false } });
  return posts().findOneAndUpdate({ _id: id, authorId }, { $set: { pinned } }, { returnDocument: "after" });
}

async function appreciatedBy(userId: ObjectId | null, targetType: TargetType, ids: ObjectId[]) {
  if (!userId || ids.length === 0) return new Set<string>();
  const rows = await getDB().collection<AppreciationDoc>("appreciations").find({ userId, targetType, targetId: { $in: ids } }, { projection: { targetId: 1 } }).toArray();
  return new Set(rows.map((row) => String(row.targetId)));
}

// the first comment under each post, leaving out people the viewer has blocked or who blocked them
function topComments(ids: ObjectId[], blocked: ObjectId[] = []) {
  return getDB()
    .collection("comments")
    .aggregate([
      { $match: { targetType: "post", targetId: { $in: ids }, parentId: null, isHidden: { $ne: true }, authorBanned: { $ne: true }, ...(blocked.length ? { authorId: { $nin: blocked } } : {}) } },
      { $sort: { createdAt: 1 } },
      { $group: { _id: "$targetId", first: { $first: { author: "$author.name", text: "$text" } } } },
    ])
    .toArray();
}

function refreshAuthor(user: UserDoc) {
  return Promise.all([
    posts().updateMany({ authorId: user._id, postedAs: "studio" }, { $set: { author: identityOf(user, "studio") } }),
    posts().updateMany({ authorId: user._id, postedAs: { $ne: "studio" } }, { $set: { author: identityOf(user, "self") } }),
  ]);
}

function customKinds(q: string | undefined, limit: number) {
  const escaped = q ? escapeRegex(q) : null;
  return posts()
    .aggregate<{ label: string; n: number }>([
      { $match: { ...VISIBLE, kind: "other", customKind: escaped ? { $regex: escaped } : { $type: "string" } } },
      { $group: { _id: "$customKind", n: { $sum: 1 } } },
      ...(q ? [] : [{ $match: { n: { $gte: 3 } } }]),
      { $sort: { n: -1, _id: 1 } },
      { $limit: limit },
      { $project: { _id: 0, label: "$_id", n: 1 } },
    ])
    .toArray();
}

// the works posts link to, as they are now and only while on view
function linkedWorks(ids: ObjectId[]) {
  if (!ids.length) return Promise.resolve([] as ListingDoc[]);
  return getDB().collection<ListingDoc>("listings").find({ _id: { $in: ids }, ...ON_VIEW }, { projection: { title: 1, price: 1, status: 1, images: { $slice: 1 } } }).toArray();
}

export const postModel = { linkedWorks, aboutWork, customKinds, addView, pin, insert, findById, findOwnListing, update, remove, postsBefore, worksBefore, popular, byAuthor, appreciatedBy, topComments, refreshAuthor };
