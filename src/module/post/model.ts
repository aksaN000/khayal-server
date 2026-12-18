import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { AppreciationDoc, AuthorSnapshot, ListingDoc, PostDoc, TargetType, UserDoc } from "../../types/index.js";

const posts = () => getDB().collection<PostDoc>("posts");
const listings = () => getDB().collection<ListingDoc>("listings");
const users = () => getDB().collection<UserDoc>("user");

const VISIBLE: Filter<PostDoc> = { isHidden: { $ne: true }, authorBanned: { $ne: true } };

export async function authorSnapshot(id: ObjectId): Promise<AuthorSnapshot | null> {
  const user = await users().findOne({ _id: id }, { projection: { name: 1, image: 1, businessName: 1, role: 1, sellerStatus: 1, city: 1, isBanned: 1 } });
  if (!user || user.isBanned) return null;
  const isArtist = user.role === "seller" && user.sellerStatus === "approved";
  return { id: user._id, name: user.name, image: user.image ?? null, businessName: isArtist ? (user.businessName ?? null) : null, isArtist, city: user.city ?? null };
}

async function insert(doc: Omit<PostDoc, "_id">) {
  const result = await posts().insertOne(doc as PostDoc);
  return { ...doc, _id: result.insertedId } as PostDoc;
}

function findById(id: ObjectId) {
  return posts().findOne({ _id: id });
}

function findOwnListing(id: ObjectId, sellerId: ObjectId) {
  return listings().findOne({ _id: id, sellerId, status: { $in: ["approved", "sold"] } }, { projection: { title: 1, price: 1, images: { $slice: 1 }, status: 1 } });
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

function postsBefore(authorIds: ObjectId[] | null, before: Date | undefined, limit: number) {
  const filter: Filter<PostDoc> = { ...VISIBLE, ...(authorIds ? { authorId: { $in: authorIds } } : {}), ...(before ? { createdAt: { $lt: before } } : {}) };
  return posts().find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
}

function worksBefore(sellerIds: ObjectId[], before: Date | undefined, limit: number) {
  return listings()
    .aggregate<ListingDoc & { at: Date }>([
      { $match: { sellerId: { $in: sellerIds }, status: { $in: ["approved", "sold"] }, "seller.suspended": { $ne: true } } },
      { $addFields: { at: { $ifNull: ["$approvedAt", "$createdAt"] } } },
      ...(before ? [{ $match: { at: { $lt: before } } }] : []),
      { $sort: { at: -1 } },
      { $limit: limit },
      { $project: { embedding: 0, embeddingModel: 0, seed: 0, description: 0 } },
    ])
    .toArray();
}

function popular(skip: number, limit: number) {
  const since = new Date(Date.now() - 120 * 24 * 3600 * 1000);
  return posts()
    .aggregate<PostDoc>([
      { $match: { ...VISIBLE, createdAt: { $gte: since } } },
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
      { $project: { score: 0 } },
    ])
    .toArray();
}

function byAuthor(authorId: ObjectId, skip: number, limit: number) {
  return Promise.all([
    posts().find({ ...VISIBLE, authorId }).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    posts().countDocuments({ ...VISIBLE, authorId }),
  ]);
}

async function appreciatedBy(userId: ObjectId | null, targetType: TargetType, ids: ObjectId[]) {
  if (!userId || ids.length === 0) return new Set<string>();
  const rows = await getDB().collection<AppreciationDoc>("appreciations").find({ userId, targetType, targetId: { $in: ids } }, { projection: { targetId: 1 } }).toArray();
  return new Set(rows.map((row) => String(row.targetId)));
}

function topComments(ids: ObjectId[]) {
  return getDB()
    .collection("comments")
    .aggregate([
      { $match: { targetType: "post", targetId: { $in: ids }, parentId: null, isHidden: { $ne: true }, authorBanned: { $ne: true } } },
      { $sort: { createdAt: 1 } },
      { $group: { _id: "$targetId", first: { $first: { author: "$author.name", text: "$text" } } } },
    ])
    .toArray();
}

function refreshAuthor(authorId: ObjectId, author: AuthorSnapshot) {
  return posts().updateMany({ authorId }, { $set: { author } });
}

export const postModel = { insert, findById, findOwnListing, update, remove, postsBefore, worksBefore, popular, byAuthor, appreciatedBy, topComments, refreshAuthor };
