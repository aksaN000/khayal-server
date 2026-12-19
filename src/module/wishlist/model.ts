import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ListingDoc, UserDoc } from "../../types/index.js";
import { ON_VIEW } from "../listing/model.js";

const users = () => getDB().collection<UserDoc>("user");
const listings = () => getDB().collection<ListingDoc>("listings");

async function getIds(userId: ObjectId) {
  const user = await users().findOne({ _id: userId }, { projection: { wishlist: 1 } });
  return user?.wishlist ?? [];
}

// saved works that are still on view; anything taken down or hidden by Live mode simply drops out of the list
function findListings(ids: ObjectId[]) {
  return listings()
    .find({ _id: { $in: ids }, ...ON_VIEW }, { projection: { seed: 0, holds: 0, rejectionReason: 0, embedding: 0, embeddingModel: 0 } })
    .toArray();
}

function listingExists(id: ObjectId) {
  return listings().countDocuments({ _id: id, status: { $in: ["approved", "sold"] }, customFor: null }, { limit: 1 });
}

function add(userId: ObjectId, listingId: ObjectId) {
  return users().updateOne({ _id: userId }, { $addToSet: { wishlist: listingId } });
}

function remove(userId: ObjectId, listingId: ObjectId) {
  return users().updateOne({ _id: userId }, { $pull: { wishlist: listingId } });
}

export const wishlistModel = { getIds, findListings, listingExists, add, remove };
