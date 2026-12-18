import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { wishlistModel } from "./model.js";

async function getWishlist(req: Request, res: Response) {
  const ids = await wishlistModel.getIds(toObjectId(req.user!.id)!);
  const found = await wishlistModel.findListings(ids);
  const order = new Map(ids.map((id, index) => [String(id), index]));
  const data = found.sort((a, b) => (order.get(String(b._id)) ?? 0) - (order.get(String(a._id)) ?? 0));
  sendResponse(res, { message: "Saved works retrieved", data });
}

async function getWishlistIds(req: Request, res: Response) {
  const ids = await wishlistModel.getIds(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Saved work ids retrieved", data: ids.map(String) });
}

async function addToWishlist(req: Request, res: Response) {
  const listingId = toObjectId(req.params.listingId);
  if (!listingId) throw new AppError(400, "Invalid listing id");
  if (!(await wishlistModel.listingExists(listingId))) throw new AppError(404, "This work could not be found");
  await wishlistModel.add(toObjectId(req.user!.id)!, listingId);
  sendResponse(res, { statusCode: 201, message: "Saved to your wishlist" });
}

async function removeFromWishlist(req: Request, res: Response) {
  const listingId = toObjectId(req.params.listingId);
  if (!listingId) throw new AppError(400, "Invalid listing id");
  await wishlistModel.remove(toObjectId(req.user!.id)!, listingId);
  sendResponse(res, { message: "Removed from your wishlist" });
}

export const wishlistController = { getWishlist, getWishlistIds, addToWishlist, removeFromWishlist };
