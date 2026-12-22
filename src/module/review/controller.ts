import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type { ReviewDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { orderModel } from "../order/model.js";
import { reviewModel } from "./model.js";
import { reviewListSchema } from "./validation.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { reviewerShown, userModel } from "../user/model.js";
import { accessOf } from "../../utils/studio.js";
import { realOnly } from "../site/model.js";
import { sellerKind } from "../../utils/artist.js";
import { settledPage } from "../../utils/paging.js";

// Public pages never carry the reviewer's account id, so a review signed "A collector in Dhaka" stays that way.
const publicReview = ({ reviewerId: _reviewerId, orderId: _orderId, ...review }: ReviewDoc) =>
  review.custom ? { ...review, listingId: null, listing: { title: "A custom piece, made for them", image: "" } } : review;

const meta = (page: number, limit: number, total: number) => ({ page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });

async function createReview(req: Request, res: Response) {
  const orderId = toObjectId(req.body.orderId)!;
  const order = await reviewModel.findOrder(orderId);
  if (!order || !order.buyerId.equals(req.user!.id)) throw new AppError(404, "This order could not be found");
  if (order.status !== "delivered") throw new AppError(409, `You can review the ${sellerKind(order.seller)} once the work is delivered`);
  if (order.reviewed) throw new AppError(409, "You already reviewed this order");
  const seller = await orderModel.findUser(order.sellerId);
  if (seller?.kind === "studio" && accessOf(seller, order.buyerId)) throw new AppError(409, "You are part of this studio now, so you cannot review it");

  const custom = Boolean((await orderModel.findListing(order.listingId))?.customFor);
  const reviewer = await orderModel.findUser(order.buyerId);
  const shown = reviewer ? reviewerShown(reviewer) : { name: req.user!.name, image: null };
  const now = new Date();
  let data: ReviewDoc;
  try {
    data = await reviewModel.insert({
      orderId,
      reviewerId: order.buyerId,
      reviewer: shown,
      sellerId: order.sellerId,
      listingId: order.listingId,
      listing: { title: order.listing.title, image: order.listing.image },
      custom,
      rating: req.body.rating,
      comment: req.body.comment,
      isHidden: false,
      hiddenReason: null,
      createdAt: now,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new AppError(409, "You already reviewed this order");
    throw error;
  }
  await reviewModel.markOrderReviewed(orderId, now);
  await notificationModel.notify(order.sellerId, "review_new", `${data.reviewer.name} gave "${order.listing.title}" ${data.rating} star${data.rating === 1 ? "" : "s"}.`, `/artists/${String(order.sellerId)}?tab=reviews`);
  sendResponse(res, { statusCode: 201, message: "Thank you. Your review is now on their page.", data });
}

async function getMine(req: Request, res: Response) {
  const query = reviewListSchema.parse(req.query);
  const { items, total } = await reviewModel.findMany({ reviewerId: toObjectId(req.user!.id)! }, (query.page - 1) * query.limit, query.limit);
  // your own list says whom each review was for, so it names the studio or artist alongside the work
  const sellers = await userModel.cardsByIds([...new Map(items.map((review) => [String(review.sellerId), review.sellerId])).values()]);
  const sellerName = new Map(sellers.map((seller) => [String(seller._id), seller.businessName ?? seller.name]));
  const named = items.map((review) => ({ ...review, sellerName: sellerName.get(String(review.sellerId)) ?? null }));
  sendResponse(res, { message: "Your reviews retrieved", data: { items: named, meta: meta(query.page, query.limit, total) } });
}

async function getForArtist(req: Request, res: Response) {
  const sellerId = toObjectId(req.params.id);
  if (!sellerId) throw new AppError(400, "Invalid artist id");
  const query = reviewListSchema.parse(req.query);
  const filter: Filter<ReviewDoc> = { sellerId, isHidden: { $ne: true }, reviewerBanned: { $ne: true } };
  if (query.rating) filter.rating = query.rating;
  const [{ items, total }, summary] = await Promise.all([reviewModel.findMany(filter, (query.page - 1) * query.limit, query.limit), reviewModel.summary(sellerId)]);
  sendResponse(res, { message: "Reviews retrieved", data: { items: items.map(publicReview), summary, meta: meta(query.page, query.limit, total) } });
}

async function getRecent(_req: Request, res: Response) {
  sendResponse(res, { message: "Recent reviews retrieved", data: (await reviewModel.recentPublic(6)).map(publicReview) });
}

async function getAll(req: Request, res: Response) {
  const query = reviewListSchema.parse(req.query);
  const filter: Filter<ReviewDoc> = { ...(await realOnly()) };
  if (query.rating) filter.rating = query.rating;
  if (query.visibility === "hidden") filter.isHidden = true;
  if (query.visibility === "visible") filter.isHidden = { $ne: true };
  if (query.search) {
    const text = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ "reviewer.name": text }, { "listing.title": text }, { comment: text }];
  }
  sendResponse(res, { message: "All reviews retrieved", data: await settledPage(query.page, query.limit, (skip, limit) => reviewModel.findMany(filter, skip, limit)) });
}

async function setVisibility(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid review id");
  if (req.body.isHidden && (!req.body.reason || req.body.reason.length < 5)) throw new AppError(400, "Say why the review is hidden");
  const data = await reviewModel.setVisibility(id, req.body.isHidden, req.body.reason ?? null);
  if (!data) throw new AppError(404, "Review not found");
  // the person who wrote it is told, as with any of their content
  await notificationModel.notify(data.reviewerId, req.body.isHidden ? "review_hidden" : "review_shown", req.body.isHidden ? `Your review of "${data.listing.title}" was hidden: ${req.body.reason}` : `Your review of "${data.listing.title}" is visible again.`, "/dashboard/user/reviews");
  sendResponse(res, { message: req.body.isHidden ? "The review is hidden from the public" : "The review is visible again", data });
}

async function removeReview(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid review id");
  const review = await reviewModel.findById(id);
  const result = await reviewModel.remove(id);
  if (!result.deletedCount || !review) throw new AppError(404, "Review not found");
  await notificationModel.notify(review.reviewerId, "review_removed", `Your review of "${review.listing.title}" was removed by the Khayal team.`, "/dashboard/user/reviews");
  sendResponse(res, { message: "The review was removed" });
}

export const reviewController = { createReview, getMine, getForArtist, getRecent, getAll, setVisibility, removeReview };
