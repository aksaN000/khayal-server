import type { Filter, ObjectId, Sort } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";
import { CARD_FIELDS } from "../../utils/artist.js";
import { identityOf } from "../post/model.js";
import type { ListingDoc, UserDoc } from "../../types/index.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { visibleCity } from "../../utils/privacy.js";
import { newsletterModel } from "../newsletter/model.js";

const users = () => getDB().collection<UserDoc>("user");
const listings = () => getDB().collection<ListingDoc>("listings");

const PRIVATE = { wishlist: 0, seed: 0 } as const;

function findById(id: ObjectId) {
  return users().findOne({ _id: id }, { projection: PRIVATE });
}

function updateById(id: ObjectId, set: Partial<UserDoc>) {
  return users().findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after", projection: PRIVATE });
}

function syncSellerSnapshot(user: UserDoc) {
  return listings().updateMany(
    { sellerId: user._id },
    {
      $set: {
        "seller.name": user.businessName ?? user.name,
        "seller.image": user.image ?? null,
        "seller.businessName": user.businessName ?? null,
        "seller.city": visibleCity(user),
        "seller.suspended": Boolean(user.isBanned),
      },
    },
  );
}

// How a person's name appears on reviews they write: their name, or "A collector in Dhaka".
export function reviewerShown(user: Pick<UserDoc, "name" | "image" | "city" | "reviewsAs" | "showCity">) {
  // a hidden city stays hidden here too
  if (user.reviewsAs === "city") return { name: user.city && user.showCity !== false ? `A collector in ${user.city}` : "A collector", image: null };
  return { name: user.name, image: user.image ?? null };
}

async function syncCommunity(user: UserDoc) {
  const banned = Boolean(user.isBanned);
  const hidden = Boolean(user.hidden);
  if (!user.businessName) {
    await Promise.all([
      getDB().collection("posts").updateMany({ authorId: user._id, postedAs: "studio" }, { $set: { postedAs: "self" } }),
      getDB().collection("comments").updateMany({ authorId: user._id, "author.asStudio": true }, { $set: { "author.asStudio": false } }),
    ]);
  }
  const self = identityOf(user, "self");
  const studio = identityOf(user, "studio");
  await Promise.all([
    getDB().collection("reviews").updateMany({ reviewerId: user._id }, { $set: { reviewer: reviewerShown(user), reviewerBanned: banned } }),
    getDB().collection("listings").updateMany({ "credit.userId": user._id }, { $set: { "credit.name": user.name } }),
    getDB().collection("posts").updateMany({ authorId: user._id, postedAs: "studio" }, { $set: { author: studio, authorBanned: banned, authorHidden: hidden } }),
    getDB().collection("posts").updateMany({ authorId: user._id, postedAs: { $ne: "studio" } }, { $set: { author: self, authorBanned: banned, authorHidden: hidden } }),
    getDB()
      .collection("comments")
      .updateMany({ authorId: user._id, "author.asStudio": true }, { $set: { "author.name": studio.name, "author.image": studio.image, "author.isArtist": studio.isArtist, authorBanned: banned } }),
    getDB()
      .collection("comments")
      .updateMany({ authorId: user._id, "author.asStudio": { $ne: true } }, { $set: { "author.name": self.name, "author.image": self.image, "author.isArtist": self.isArtist, authorBanned: banned } }),
  ]);
}

// an admin's own decision about an account, which switching Demo and Live never undoes
function clearSampleHidden(id: ObjectId) {
  return users().updateOne({ _id: id }, { $unset: { sampleHidden: 1 } });
}

async function setBanned(id: ObjectId, isBanned: boolean) {
  const target = await users().findOne({ _id: id });
  if (!target) throw new AppError(404, "User not found");
  if (target.role === "admin") throw new AppError(403, "Admin accounts cannot be suspended");
  const user = await updateById(id, { isBanned });
  if (user) {
    if (user.role === "seller") await syncSellerSnapshot(user);
    await syncCommunity(user);
  }
  return user;
}

async function findMany(filter: Filter<UserDoc>, skip: number, limit: number, sort: "newest" | "oldest" | "name" | "name-desc" = "newest") {
  const order: Sort = sort === "name" ? { name: 1, _id: 1 } : sort === "name-desc" ? { name: -1, _id: -1 } : { createdAt: sort === "oldest" ? 1 : -1 };
  const [items, total] = await Promise.all([
    users().find(filter, { projection: PRIVATE }).sort(order).skip(skip).limit(limit).toArray(),
    users().countDocuments(filter),
  ]);
  return { items, total };
}

async function activity(id: ObjectId) {
  const db = getDB();
  const [orders, listingCount, openReports] = await Promise.all([
    db.collection("orders").find({ buyerId: id }).sort({ createdAt: -1 }).limit(10).toArray(),
    listings().countDocuments({ sellerId: id }),
    // reports still open about this person or about something they wrote, so a decision about them is made knowing it
    db.collection("reports").countDocuments({ status: "open", $or: [{ targetType: "user", targetId: id }, { "snapshot.authorId": id }] }),
  ]);
  return { orders, listingCount, openReports };
}

async function exportFor(id: ObjectId) {
  const db = getDB();
  const hide = { projection: { embedding: 0 } };
  const [profile, posts, comments, following, followers, orders, reviews, applications, notifications, messagesSent] = await Promise.all([
    users().findOne({ _id: id }, { projection: { seed: 0 } }),
    db.collection("posts").find({ authorId: id }).toArray(),
    db.collection("comments").find({ authorId: id }).toArray(),
    db.collection("follows").find({ followerId: id }, { projection: { followingId: 1, createdAt: 1 } }).toArray(),
    db.collection("follows").countDocuments({ followingId: id }),
    db.collection("orders").find({ buyerId: id }).toArray(),
    db.collection("reviews").find({ reviewerId: id }).toArray(),
    db.collection("sellerApplications").find({ userId: id }, { projection: { nidOrDocument: 0 } }).toArray(),
    db.collection("notifications").find({ userId: id }).sort({ createdAt: -1 }).limit(200).toArray(),
    db.collection("messages").find({ senderId: id }, { projection: { clientId: 0 } }).sort({ createdAt: -1 }).limit(1000).toArray(),
  ]);
  const [works, collections, letters] = await Promise.all([
    db.collection("listings").find({ sellerId: id }, hide).toArray(),
    db.collection("collections").find({ ownerId: id }).toArray(),
    profile?.email ? newsletterModel.findEmail(profile.email) : null,
  ]);
  return { exportedAt: new Date(), profile, posts, comments, following, followerCount: followers, works, collections, orders, reviews, applications, notifications, messagesSent, letters };
}

async function openOrderCount(id: ObjectId) {
  return getDB()
    .collection("orders")
    .countDocuments({
      $or: [{ buyerId: id }, { sellerId: id }],
      $and: [{ $or: [{ status: { $in: ["confirmed", "shipped"] } }, { status: "pending", holdUntil: { $gt: new Date() } }, { "problem.decision": null, problem: { $ne: null } }] }],
    });
}

async function recount(targets: { targetType: string; targetId: ObjectId }[]) {
  const db = getDB();
  const seen = new Set<string>();
  for (const { targetType, targetId } of targets) {
    const key = `${targetType}:${String(targetId)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [appreciationCount, commentCount] = await Promise.all([
      db.collection("appreciations").countDocuments({ targetType, targetId }),
      db.collection("comments").countDocuments({ targetType, targetId }),
    ]);
    await db.collection(targetType === "post" ? "posts" : "listings").updateOne({ _id: targetId }, { $set: { appreciationCount, commentCount } });
  }
}

async function eraseData(id: ObjectId) {
  const db = getDB();
  // the letters list holds only an address, so closing the account takes it off too
  const email = (await users().findOne({ _id: id }, { projection: { email: 1 } }))?.email;
  if (email) await newsletterModel.removeEmail(email);
  const posts = await db.collection("posts").find({ authorId: id }, { projection: { _id: 1 } }).toArray();
  const postIds = posts.map((post) => post._id);
  const touched = [
    ...(await db.collection("comments").find({ authorId: id }, { projection: { targetType: 1, targetId: 1 } }).toArray()),
    ...(await db.collection("appreciations").find({ userId: id }, { projection: { targetType: 1, targetId: 1 } }).toArray()),
  ]
    .map((row) => ({ targetType: row.targetType as string, targetId: row.targetId as ObjectId }))
    .filter((row) => !postIds.some((postId) => postId.equals(row.targetId)));
  await Promise.all([
    db.collection("comments").deleteMany({ $or: [{ authorId: id }, { targetType: "post", targetId: { $in: postIds } }] }),
    db.collection("appreciations").deleteMany({ $or: [{ userId: id }, { targetType: "post", targetId: { $in: postIds } }] }),
    db.collection("posts").deleteMany({ authorId: id }),
    db.collection("collections").deleteMany({ ownerId: id }),
    db.collection("notifications").deleteMany({ userId: id }),
    db.collection("sellerApplications").deleteMany({ userId: id }),
    db.collection("reports").updateMany({ reporterId: id }, { $set: { "reporter.name": "Former member" } }),
    db.collection("orders").updateMany({ buyerId: id }, { $set: { buyer: { name: "Former member", email: "" }, "shippingAddress.name": "Former member", "shippingAddress.phone": "", "shippingAddress.address": "" } }),
    db.collection("reviews").updateMany({ reviewerId: id }, { $set: { reviewer: { name: "Former collector", image: null } } }),
    // what studios show about the person: "Made by" credits are taken off, posts they wrote for a studio keep the post without the name
    db.collection("listings").updateMany({ "credit.userId": id }, { $set: { credit: null } }),
    db.collection("posts").updateMany({ "postedBy.id": id }, { $set: { "postedBy.name": "Former member" } }),
    users().updateMany({ blocked: id }, { $pull: { blocked: id } }),
  ]);
  await recount(touched);
  return { posts: postIds.length, touched: touched.length };
}

function addBlock(id: ObjectId, target: ObjectId) {
  return users().updateOne({ _id: id }, { $addToSet: { blocked: target } });
}

function removeBlock(id: ObjectId, target: ObjectId) {
  return users().updateOne({ _id: id }, { $pull: { blocked: target } });
}

function cardsByIds(ids: ObjectId[]) {
  return users().find({ _id: { $in: ids } }, { projection: CARD_FIELDS }).toArray();
}

const ARTIST_FILTER: Filter<UserDoc> = {
  kind: { $ne: "studio" },
  $or: [{ role: "seller" }, { sellerStatus: { $in: ["pending", "approved", "rejected"] } }, { makesArt: true }, { artistVerified: true }],
};
const SHOP_FILTER: Filter<UserDoc> = { role: "seller", sellerStatus: "approved" };
const STUDIO_FILTER: Filter<UserDoc> = { ...SHOP_FILTER, kind: "studio" };

function directoryFilter(query: { q?: string; type: "artists" | "studios" | "everyone"; verified?: boolean }, exclude: ObjectId[] = []): Filter<UserDoc> {
  const and: Filter<UserDoc>[] = [{ isBanned: { $ne: true }, role: { $ne: "admin" }, hidden: { $ne: true }, ...(exclude.length ? { _id: { $nin: exclude } } : {}) }];
  if (query.type === "artists") and.push(ARTIST_FILTER);
  if (query.type === "studios") and.push(STUDIO_FILTER);
  if (query.verified) and.push({ $or: [{ artistVerified: true }, SHOP_FILTER] });
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), "i");
    // a hidden city is not searchable either
    and.push({ $or: [{ name: pattern }, { businessName: pattern }, { city: pattern, showCity: { $ne: false } }, { bio: pattern }] });
  }
  return { $and: and };
}

async function directory(filter: Filter<UserDoc>, sort: "followers" | "newest" | "name", skip: number, limit: number) {
  const order: Record<string, 1 | -1> = sort === "name" ? { name: 1, _id: 1 } : sort === "newest" ? { createdAt: -1, _id: -1 } : { followerCount: -1, createdAt: -1, _id: -1 };
  const [result] = await users()
    .aggregate<{ items: (UserDoc & { works: number })[]; total: { n: number }[] }>([
      { $match: filter },
      {
        $facet: {
          items: [
            { $sort: order },
            { $skip: skip },
            { $limit: limit },
            { $project: CARD_FIELDS },
            { $lookup: { from: "listings", let: { id: "$_id" }, pipeline: [{ $match: { $expr: { $eq: ["$sellerId", "$$id"] }, status: "approved" } }, { $count: "n" }], as: "works" } },
            { $set: { works: { $ifNull: [{ $first: "$works.n" }, 0] } } },
          ],
          total: [{ $count: "n" }],
        },
      },
    ])
    .toArray();
  return { items: result?.items ?? [], total: result?.total[0]?.n ?? 0 };
}

function isFollowing(followerId: ObjectId, followingId: ObjectId) {
  return getDB().collection("follows").countDocuments({ followerId, followingId }, { limit: 1 }).then(Boolean);
}

export const userModel = { clearSampleHidden, openOrderCount, eraseData, directoryFilter, exportFor, addBlock, removeBlock, cardsByIds, directory, isFollowing, findById, updateById, syncSellerSnapshot, syncCommunity, setBanned, findMany, activity };
