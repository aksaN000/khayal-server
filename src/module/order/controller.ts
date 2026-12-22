import type { Request, Response } from "express";
import type { Filter, Sort } from "mongodb";
import { env } from "../../config/env.js";
import type { OrderDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { orderModel } from "./model.js";
import {
  cancelCheckout,
  cancelPaidOrder,
  confirmDelivery,
  decideProblem,
  refundByAdmin,
  replyToProblem,
  reportProblem,
  runProtection,
  shipOrder,
  startCheckout,
} from "./service.js";
import { type OrderListQuery, orderListSchema } from "./validation.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { realOnly } from "../site/model.js";
import { sellerKind } from "../../utils/artist.js";
import { auditAs } from "../../middleware/audited.js";

const SORTS: Record<OrderListQuery["sort"], Sort> = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  "amount-desc": { amount: -1, createdAt: -1 },
  "amount-asc": { amount: 1, createdAt: -1 },
};


type Side = "buyer" | "seller" | "admin";

async function loadOrder(req: Request, allowed: Side[]) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid order id");
  const order = await orderModel.findById(id);
  if (!order) throw new AppError(404, "This order could not be found");
  const me = req.user!;
  const side: Side | null =
    me.role === "admin" ? "admin" : order.buyerId.equals(me.id) ? "buyer" : order.sellerId.equals(me.id) && order.paymentStatus !== "unpaid" && order.paymentStatus !== "failed" ? "seller" : null;
  if (!side) throw new AppError(404, "This order could not be found");
  if (!allowed.includes(side)) throw new AppError(403, "You cannot do this on this order");
  return { order, side };
}

async function list(res: Response, query: OrderListQuery, base: Filter<OrderDoc>, message: string) {
  await runProtection();
  const filter: Filter<OrderDoc> = { ...base };
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.problem === "open") Object.assign(filter, { problem: { $ne: null }, "problem.decision": null });
  if (query.from || query.to) filter.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
  if (query.search) {
    const term = query.search.replace(/^KH-/i, "");
    const text = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [
      { "buyer.name": text },
      { "buyer.email": text },
      { "seller.name": text },
      { "seller.businessName": text },
      { "listing.title": text },
      // an order code is the last 8 characters of the id, so part of a code ("KH-0D08") matches anywhere in those 8
      ...(/^[a-f\d]{3,8}$/i.test(term) ? [{ $expr: { $regexMatch: { input: { $substrCP: [{ $toString: "$_id" }, 16, 8] }, regex: term, options: "i" } } }] : []),
      ...(/^[a-f\d]{9,24}$/i.test(term) ? [{ $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: `${term}$`, options: "i" } } }] : []),
    ];
  }
  const skip = (query.page - 1) * query.limit;
  const { items, total } = await orderModel.findMany(filter, SORTS[query.sort], skip, query.limit);
  sendResponse(res, { message, data: { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } } });
}

async function checkout(req: Request, res: Response) {
  rateLimit(`checkout:${req.user!.id}`, 10, 10 * 60 * 1000, "Too many checkout attempts. Please wait a few minutes.");
  const data = await startCheckout(req.user!, req.body);
  sendResponse(res, { statusCode: 201, message: "The work is held for you for 30 minutes", data });
}

async function abandon(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["buyer"]);
  // the order page's "Cancel this order" says so; leaving the payment page is the other way here
  if (order.status === "pending") await cancelCheckout(order, req.body?.reason === "cancelled" ? "Cancelled by the buyer" : "The buyer left the payment page");
  sendResponse(res, { message: "The checkout was cancelled and the work released" });
}

async function getMine(req: Request, res: Response) {
  const query = orderListSchema.parse(req.query);
  // unpaid checkouts that ended stay in the buyer's history, under Cancelled
  await list(res, query, { buyerId: toObjectId(req.user!.id)! }, "Your orders retrieved");
}

async function getSales(req: Request, res: Response) {
  const query = orderListSchema.parse(req.query);
  await list(res, query, { sellerId: toObjectId(req.user!.id)!, paymentStatus: { $in: ["paid", "refunded"] } }, "Your sales retrieved");
}

async function getAll(req: Request, res: Response) {
  await list(res, orderListSchema.parse(req.query), await realOnly(), "All orders retrieved");
}

async function getOne(req: Request, res: Response) {
  await runProtection();
  const { order, side } = await loadOrder(req, ["buyer", "seller", "admin"]);
  sendResponse(res, { message: "Order retrieved", data: { ...order, viewerSide: side } });
}

async function ship(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["seller"]);
  sendResponse(res, { message: "Marked as shipped. The buyer has been told.", data: await shipOrder(order, req.body.courier, req.body.trackingNote, req.body.parcelPhotos, req.user!.actingFor?.personName) });
}

async function deliver(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["buyer"]);
  sendResponse(res, { message: `Thank you for confirming. You can now review the ${sellerKind(order.seller)}.`, data: await confirmDelivery(order, "buyer") });
}

async function cancel(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["buyer"]);
  sendResponse(res, { message: "The order was cancelled and fully refunded", data: await cancelPaidOrder(order, "buyer", "The buyer cancelled before the work was shipped") });
}

async function refund(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["admin"]);
  auditAs(res, order.listing.title, `/dashboard/admin/orders?search=${String(order._id).slice(-8)}`);
  sendResponse(res, { message: "The refund was sent", data: await refundByAdmin(order, req.body.amount, req.body.note) });
}

async function problem(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["buyer"]);
  sendResponse(res, { message: `Problem reported. The ${sellerKind(order.seller)} can reply, and our team will decide.`, data: await reportProblem(order, req.body.reason, req.body.photos) });
}

async function reply(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["seller"]);
  sendResponse(res, { message: "Your reply was added", data: await replyToProblem(order, req.body.reply, req.user!.actingFor?.personName) });
}

async function decide(req: Request, res: Response) {
  const { order } = await loadOrder(req, ["admin"]);
  auditAs(res, order.listing.title, `/dashboard/admin/orders?search=${String(order._id).slice(-8)}`);
  sendResponse(res, { message: "The decision was saved and both sides were told", data: await decideProblem(order, req.body.outcome, req.body.amount, req.body.note) });
}

async function runJobs(req: Request, res: Response) {
  const secret = env.cronSecret();
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new AppError(401, "Not allowed");
  sendResponse(res, { message: "Protection jobs finished", data: await runProtection(true) });
}

export const orderController = { checkout, abandon, getMine, getSales, getAll, getOne, ship, deliver, cancel, refund, problem, reply, decide, runJobs };
