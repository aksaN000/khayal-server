import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type Stripe from "stripe";
import { clientUrl, env } from "../../config/env.js";
import type { PaymentDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { orderModel } from "../order/model.js";
import { cancelCheckout } from "../order/service.js";
import { paymentModel } from "./model.js";
import { confirmPayment, confirmStripeSession, sslczReady, stripe, validateSslcz } from "./service.js";
import { paymentListSchema } from "./validation.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { realOnly } from "../site/model.js";


function methods(_req: Request, res: Response) {
  sendResponse(res, { message: "Payment methods", data: { stripe: Boolean(env.stripeKey()), sslcommerz: sslczReady() } });
}

async function confirmStripe(req: Request, res: Response) {
  const { order, paid } = await confirmStripeSession(req.body.sessionId);
  if (!order.buyerId.equals(req.user!.id)) throw new AppError(404, "This checkout does not match an order");
  sendResponse(res, { message: paid ? "Payment confirmed" : "The payment is not complete yet", data: { order, paid } });
}

async function stripeWebhook(req: Request, res: Response) {
  const secret = env.stripeWebhookSecret();
  if (!secret) throw new AppError(503, "The Stripe webhook is not configured");
  const signature = req.headers["stripe-signature"];
  let event: Stripe.Event;
  try {
    event = (await stripe()).webhooks.constructEvent((req as Request & { rawBody?: Buffer }).rawBody ?? "", String(signature ?? ""), secret);
  } catch {
    throw new AppError(400, "Invalid Stripe signature");
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await confirmStripeSession(event.data.object.id);
  }
  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    const id = toObjectId(event.data.object.metadata?.orderId);
    const order = id ? await orderModel.findById(id) : null;
    if (order && order.status === "pending") await cancelCheckout(order, "The payment page expired or the payment failed");
  }
  res.json({ received: true });
}

async function sslczOrder(req: Request) {
  const id = toObjectId(req.body?.tran_id);
  const order = id ? await orderModel.findById(id) : null;
  if (!order) throw new AppError(404, "This payment does not match an order");
  return order;
}

async function sslczVerify(req: Request) {
  const order = await sslczOrder(req);
  const valid = req.body?.val_id ? await validateSslcz(String(req.body.val_id)) : null;
  if (!valid || valid.tran_id !== String(order._id)) return { order, confirmed: false };
  await confirmPayment(order, {
    transactionId: valid.bank_tran_id ?? String(valid.val_id),
    gatewayRef: valid.val_id ?? null,
    amount: Number(valid.amount),
    currency: valid.currency ?? "",
    method: "sslcommerz",
    raw: { status: valid.status, valId: valid.val_id, bankTranId: valid.bank_tran_id },
  });
  return { order, confirmed: true };
}

async function sslczSuccess(req: Request, res: Response) {
  const { order, confirmed } = await sslczVerify(req);
  const target = confirmed ? `/checkout/success?order=${String(order._id)}` : `/checkout/${String(order.listingId)}?failed=${String(order._id)}`;
  res.redirect(303, `${clientUrl()}${target}`);
}

async function sslczIpn(req: Request, res: Response) {
  const { confirmed } = await sslczVerify(req);
  res.json({ received: true, confirmed });
}

async function sslczFail(req: Request, res: Response) {
  const order = await sslczOrder(req);
  if (order.status === "pending") await cancelCheckout(order, "The payment was cancelled or failed at SSLCommerz");
  res.redirect(303, `${clientUrl()}/checkout/${String(order.listingId)}?failed=${String(order._id)}`);
}

async function list(res: Response, filter: Filter<PaymentDoc>, page: number, limit: number) {
  const { items, total, sums } = await paymentModel.findMany(filter, (page - 1) * limit, limit);
  sendResponse(res, { message: "Payments retrieved", data: { items, sums, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } } });
}

async function getAll(req: Request, res: Response) {
  const query = paymentListSchema.parse(req.query);
  const filter: Filter<PaymentDoc> = { ...(await realOnly()) };
  if (query.status) filter.status = query.status;
  if (query.method) filter.method = query.method;
  if (query.search) {
    const term = query.search.replace(/^KH-/i, "");
    filter.$or = [
      { transactionId: new RegExp(escapeRegex(query.search), "i") },
      ...(/^[a-f\d]{4,24}$/i.test(term) ? [{ $expr: { $regexMatch: { input: { $toString: "$orderId" }, regex: `${term}$`, options: "i" } } }] : []),
    ];
  }
  await list(res, filter, query.page, query.limit);
}

async function getMine(req: Request, res: Response) {
  const query = paymentListSchema.parse(req.query);
  const me = toObjectId(req.user!.id)!;
  await list(res, query.as === "seller" ? { sellerId: me } : { buyerId: me }, query.page, query.limit);
}

export const paymentController = { methods, confirmStripe, stripeWebhook, sslczSuccess, sslczIpn, sslczFail, getAll, getMine };
