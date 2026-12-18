import type { Filter, ObjectId, Sort } from "mongodb";
import { getDB } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";
import type { ListingDoc, UserDoc } from "../../types/index.js";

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
        "seller.city": user.city ?? null,
        "seller.suspended": Boolean(user.isBanned),
      },
    },
  );
}

async function syncCommunity(user: UserDoc) {
  const isArtist = user.role === "seller" && user.sellerStatus === "approved";
  const banned = Boolean(user.isBanned);
  await Promise.all([
    getDB()
      .collection("posts")
      .updateMany(
        { authorId: user._id },
        {
          $set: {
            author: { id: user._id, name: user.name, image: user.image ?? null, businessName: isArtist ? (user.businessName ?? null) : null, isArtist, city: user.city ?? null },
            authorBanned: banned,
          },
        },
      ),
    getDB()
      .collection("comments")
      .updateMany({ authorId: user._id }, { $set: { "author.name": user.name, "author.image": user.image ?? null, "author.isArtist": isArtist, authorBanned: banned } }),
  ]);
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

async function findMany(filter: Filter<UserDoc>, skip: number, limit: number, sort: "newest" | "oldest" | "name" = "newest") {
  const order: Sort = sort === "name" ? { name: 1 } : { createdAt: sort === "oldest" ? 1 : -1 };
  const [items, total] = await Promise.all([
    users().find(filter, { projection: PRIVATE }).sort(order).skip(skip).limit(limit).toArray(),
    users().countDocuments(filter),
  ]);
  return { items, total };
}

async function activity(id: ObjectId) {
  const db = getDB();
  const [orders, listingCount] = await Promise.all([
    db.collection("orders").find({ buyerId: id }).sort({ createdAt: -1 }).limit(10).toArray(),
    listings().countDocuments({ sellerId: id }),
  ]);
  return { orders, listingCount };
}

function isFollowing(followerId: ObjectId, followingId: ObjectId) {
  return getDB().collection("follows").countDocuments({ followerId, followingId }, { limit: 1 }).then(Boolean);
}

export const userModel = { isFollowing, findById, updateById, syncSellerSnapshot, syncCommunity, setBanned, findMany, activity };
