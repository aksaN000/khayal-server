import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { accessOf } from "../../utils/studio.js";
import { isDemo, SAMPLE_ONLY_MESSAGE, sampleOnly, sampleSeller } from "../../utils/demo.js";
import { isLive } from "../site/model.js";
import type { AuthUser, OrderDoc, OrderEvent, PaymentMethod, ShippingAddress, UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { notificationModel } from "../notification/model.js";
import { createGatewaySession, refundOrder } from "../payment/service.js";
import { orderModel } from "./model.js";
import { sellerKind } from "../../utils/artist.js";

export const HOLD_MINUTES = 30;
export const MAX_OPEN_CHECKOUTS = 3;
export const FEE_RATE = 0.12;
export const SHIP_WITHIN_DAYS = 5;
export const CONFIRM_WITHIN_DAYS = 7;
export const PROBLEM_WITHIN_HOURS = 48;

const DAY = 24 * 60 * 60 * 1000;
const event = (status: string, note: string, by: OrderEvent["by"], byName?: string): OrderEvent => ({ status, at: new Date(), note, by, ...(byName ? { byName } : {}) });
const orderLink = (order: OrderDoc, side: "buyer" | "seller") =>
  side === "buyer" ? `/dashboard/user/orders/${String(order._id)}` : `/dashboard/seller/sales?order=${String(order._id)}`;

export async function startCheckout(user: AuthUser, input: { listingId: string; method: PaymentMethod; shippingAddress: ShippingAddress }) {
  const buyerId = new ObjectId(user.id);
  const listingId = new ObjectId(input.listingId);
  const now = new Date();

  const listing = await orderModel.findListing(listingId);
  if (!listing || listing.status === "pending" || listing.status === "rejected") throw new AppError(404, "This work could not be found");
  if (listing.status === "sold") throw new AppError(409, listing.kind === "print" ? "Every print in this edition has been collected" : "This work has already found a home");
  if (listing.seller.suspended) throw new AppError(409, `This ${sellerKind(listing.seller)} is paused, so the work cannot be bought right now`);
  if (listing.sellerId.equals(buyerId)) throw new AppError(400, "You cannot buy your own work");
  if (listing.customFor && !listing.customFor.equals(buyerId)) throw new AppError(404, "This work could not be found");
  if (listing.status === "reserved" && !listing.customFor) throw new AppError(404, "This work could not be found");
  const studio = await getDB().collection<UserDoc>("user").findOne({ _id: listing.sellerId, kind: "studio" }, { projection: { ownerId: 1, members: 1, roles: 1 } });
  if (studio && accessOf(studio, buyerId)) throw new AppError(400, "This work belongs to a studio you are part of");
  // demo-run shops take no orders from real people, whose details every visitor could read; demo accounts may try it with each other
  if (!isDemo(user) && (await sampleOnly(listing.sellerId))) throw new AppError(403, SAMPLE_ONLY_MESSAGE);
  // and demo accounts never place orders with real artists, who would have to answer them
  if (isDemo(user) && !(await sampleSeller(listing.sellerId))) throw new AppError(403, "Demo accounts collect from the sample shops only. Create your own account to collect from real artists.");

  const existing = await orderModel.findOpenCheckout(buyerId, listingId, now);
  const sameAddress = existing && JSON.stringify(existing.shippingAddress) === JSON.stringify(input.shippingAddress);
  if (existing && existing.method === input.method && existing.checkoutUrl && (sameAddress || existing.method === "stripe")) {
    // Stripe's page does not carry the address, so a corrected one is simply saved on the open order
    if (!sameAddress) await orderModel.update(existing._id, { shippingAddress: input.shippingAddress });
    return { orderId: String(existing._id), url: existing.checkoutUrl, holdUntil: existing.holdUntil };
  }
  if (existing) await cancelCheckout(existing, existing.method === input.method ? "You changed the delivery address" : "You switched to a different payment method");

  if ((await orderModel.countOpenCheckouts(buyerId, now)) >= MAX_OPEN_CHECKOUTS) {
    throw new AppError(429, `You already have ${MAX_OPEN_CHECKOUTS} checkouts open. Finish or cancel one before starting another.`);
  }

  const orderId = new ObjectId();
  const holdUntil = new Date(now.getTime() + HOLD_MINUTES * 60 * 1000);
  const claimed = await orderModel.claimListing(listingId, orderId, holdUntil, now);
  if (!claimed) {
    throw new AppError(
      409,
      listing.kind === "print"
        ? "Every remaining print is in someone else's checkout right now. One may become available again within 30 minutes."
        : "Someone else is paying for this work right now. It becomes available again if they do not finish within 30 minutes.",
    );
  }

  const buyer = await orderModel.findUser(buyerId);
  const fee = Math.round(listing.price * FEE_RATE);
  const amount = listing.price + listing.deliveryFee;
  const order = await orderModel.insert({
    _id: orderId,
    buyerId,
    sellerId: listing.sellerId,
    listingId,
    buyer: { name: buyer?.name ?? user.name, email: buyer?.email ?? user.email },
    seller: { name: listing.seller.name, businessName: listing.seller.businessName },
    listing: {
      title: listing.title,
      image: listing.images[0]?.thumb ?? listing.images[0]?.url ?? "",
      kind: listing.kind,
      edition: null,
      editionSize: listing.editionSize ?? null,
      artist: listing.original?.artist ?? null,
    },
    price: listing.price,
    deliveryFee: listing.deliveryFee,
    amount,
    fee,
    sellerEarning: amount - fee,
    status: "pending",
    paymentStatus: "unpaid",
    method: input.method,
    shippingAddress: input.shippingAddress,
    holdUntil,
    gatewaySessionId: null,
    checkoutUrl: null,
    courier: null,
    trackingNote: null,
    refundedAmount: 0,
    problem: null,
    reviewed: false,
    timeline: [{ status: "pending", at: now, note: "Checkout started. The work is held for 30 minutes.", by: "buyer" }],
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    createdAt: now,
    updatedAt: now,
  });

  try {
    const expiresAt = new Date(holdUntil.getTime() + 60 * 1000);
    const session = await createGatewaySession(order, expiresAt);
    await orderModel.update(orderId, { gatewaySessionId: session.sessionId, checkoutUrl: session.url });
    return { orderId: String(orderId), url: session.url, holdUntil };
  } catch (error) {
    await orderModel.transition(orderId, {}, { status: "cancelled", paymentStatus: "failed", holdUntil: null }, event("cancelled", "The payment page could not be opened", "system"));
    await orderModel.releaseListing(listingId, orderId);
    throw error;
  }
}

export async function cancelCheckout(order: OrderDoc, note: string) {
  const updated = await orderModel.transition(order._id, { status: "pending" }, { status: "cancelled", paymentStatus: "failed", holdUntil: null }, event("cancelled", note, "buyer"));
  await orderModel.releaseListing(order.listingId, order._id);
  return updated;
}

export async function shipOrder(order: OrderDoc, courier: string, trackingNote: string, parcelPhotos: string[], byName?: string) {
  const updated = await orderModel.transition(
    order._id,
    { status: "confirmed", paymentStatus: "paid" },
    { status: "shipped", courier, trackingNote: trackingNote || null, parcelPhotos, shippedAt: new Date() },
    event("shipped", `Shipped with ${courier}${trackingNote ? `. ${trackingNote}` : ""}`, "artist", byName),
  );
  if (!updated) throw new AppError(409, "Only paid orders that have not shipped yet can be marked shipped");
  await notificationModel.notify(order.buyerId, "order_shipped", `“${order.listing.title}” is on its way with ${courier}.`, orderLink(order, "buyer"));
  return updated;
}

export async function confirmDelivery(order: OrderDoc, by: "buyer" | "system") {
  const updated = await orderModel.transition(
    order._id,
    { status: "shipped" },
    { status: "delivered", deliveredAt: new Date() },
    event(
      "delivered",
      by === "buyer" ? "The buyer confirmed the work arrived" : `Marked delivered automatically ${CONFIRM_WITHIN_DAYS} days after shipping, with no problem reported`,
      by,
    ),
  );
  if (!updated) throw new AppError(409, "Only shipped orders can be marked delivered");
  await notificationModel.notify(order.sellerId, "order_delivered", `“${order.listing.title}” was delivered. Your earnings are confirmed.`, orderLink(order, "seller"));
  return updated;
}

export async function cancelPaidOrder(order: OrderDoc, by: "buyer" | "system", note: string) {
  if (order.status !== "confirmed" || order.paymentStatus !== "paid") throw new AppError(409, "Only paid orders that have not shipped can be cancelled");
  const claimed = await orderModel.transition(order._id, { status: "confirmed" }, { status: "cancelled" }, event("cancelled", note, by));
  if (!claimed) throw new AppError(409, "This order changed just now. Please refresh.");
  // the work is free again whatever happens with the refund
  await orderModel.relistListing(order.listingId, order.listing.edition);
  let updated: OrderDoc | null;
  try {
    const refunded = await refundOrder(claimed, claimed.amount, by === "buyer" ? "buyer_cancelled" : "not_shipped");
    updated = await orderModel.transition(
      order._id,
      {},
      { status: "refunded", paymentStatus: "refunded", refundedAmount: claimed.refundedAmount + refunded },
      event("refunded", `${refunded.toLocaleString("en-IN")} taka refunded in full`, "system"),
    );
  } catch {
    // still cancelled and paid, which puts it in front of the admin to refund by hand
    updated = await orderModel.transition(order._id, {}, {}, event("cancelled", "The payment provider did not confirm the refund yet. Khayal will finish it by hand.", "system"));
    await notificationModel.notify(order.sellerId, "order_cancelled", `The order for “${order.listing.title}” was cancelled. The work is available again.`, orderLink(order, "seller"));
    return updated!;
  }
  await Promise.all([
    notificationModel.notify(order.buyerId, "order_refunded", `Your order for “${order.listing.title}” was cancelled and fully refunded.`, orderLink(order, "buyer")),
    notificationModel.notify(order.sellerId, "order_cancelled", `The order for “${order.listing.title}” was cancelled. The work is available again.`, orderLink(order, "seller")),
  ]);
  return updated!;
}

export async function refundByAdmin(order: OrderDoc, amount: number | undefined, note: string) {
  if (order.paymentStatus !== "paid") throw new AppError(409, "Only paid orders can be refunded");
  const full = !amount || amount >= order.amount - order.refundedAmount;
  const refunded = await refundOrder(order, full ? order.amount : amount!, "admin_refund");
  if (refunded <= 0) throw new AppError(409, "This order has already been refunded in full");
  const total = order.refundedAmount + refunded;
  const fully = total >= order.amount;
  // a refund given while a problem report is open is the decision on it, so the report does not stay open for ever
  const settles = order.problem && !order.problem.decision ? { "problem.decision": { outcome: fully ? "full" : "partial", amount: refunded, note, decidedAt: new Date() } } : {};
  const updated = await orderModel.transition(
    order._id,
    {},
    { refundedAmount: total, ...settles, ...(fully ? { status: "refunded" as const, paymentStatus: "refunded" as const } : {}) } as Partial<OrderDoc>,
    event(fully ? "refunded" : order.status, `Khayal refunded ${refunded.toLocaleString("en-IN")} taka. ${note}`, "admin"),
  );
  if (fully && ["confirmed", "pending"].includes(order.status)) await orderModel.relistListing(order.listingId, order.listing.edition);
  const told = `Khayal refunded ${refunded.toLocaleString("en-IN")} taka for “${order.listing.title}”. ${note}`;
  await Promise.all([
    notificationModel.notify(order.buyerId, "order_refunded", told, orderLink(order, "buyer")),
    notificationModel.notify(order.sellerId, "order_refunded", fully && order.status === "confirmed" ? `${told} The order is closed, so there is nothing to ship.` : told, orderLink(order, "seller")),
  ]);
  return updated!;
}

export async function reportProblem(order: OrderDoc, reason: string, photos: string[]) {
  if (order.status !== "delivered" || !order.deliveredAt) throw new AppError(409, "You can report a problem after the work is delivered");
  if (Date.now() - order.deliveredAt.getTime() > PROBLEM_WITHIN_HOURS * 60 * 60 * 1000) {
    throw new AppError(409, `Problems must be reported within ${PROBLEM_WITHIN_HOURS} hours of delivery. Please contact us if something is wrong.`);
  }
  const updated = await orderModel.transition(
    order._id,
    { problem: null },
    { problem: { reason, photos, reportedAt: new Date(), artistReply: null, repliedAt: null, decision: null } },
    event(order.status, "The buyer reported a problem with photos", "buyer"),
  );
  if (!updated) throw new AppError(409, "A problem was already reported for this order");
  await notificationModel.notify(order.sellerId, "order_problem", `The buyer of “${order.listing.title}” reported a problem. Please reply.`, orderLink(order, "seller"));
  return updated;
}

export async function replyToProblem(order: OrderDoc, reply: string, byName?: string) {
  const updated = await orderModel.transition(
    order._id,
    { "problem.artistReply": null, "problem.decision": null },
    { "problem.artistReply": reply, "problem.repliedAt": new Date() } as Partial<OrderDoc>,
    event(order.status, `The ${sellerKind(order.seller)} replied to the problem report`, "artist", byName),
  );
  if (!updated) throw new AppError(409, "There is no open problem to reply to, or you already replied");
  await notificationModel.notify(order.buyerId, "problem_reply", `The ${sellerKind(order.seller)} replied to your problem report on “${order.listing.title}”. Khayal will decide soon.`, orderLink(order, "buyer"));
  return updated;
}

export async function decideProblem(order: OrderDoc, outcome: "full" | "partial" | "none", amount: number | undefined, note: string) {
  if (!order.problem || order.problem.decision) throw new AppError(409, "There is no open problem on this order");
  const refundAmount = outcome === "full" ? order.amount - order.refundedAmount : outcome === "partial" ? Math.min(amount!, order.amount - order.refundedAmount) : 0;
  const refunded = refundAmount > 0 ? await refundOrder(order, refundAmount, `problem_${outcome}`) : 0;
  const total = order.refundedAmount + refunded;
  const label = outcome === "none" ? "No refund" : `${refunded.toLocaleString("en-IN")} taka refunded`;
  const updated = await orderModel.transition(
    order._id,
    { "problem.decision": null },
    {
      "problem.decision": { outcome, amount: refunded, note, decidedAt: new Date() },
      refundedAmount: total,
      ...(total >= order.amount ? { status: "refunded", paymentStatus: "refunded" } : {}),
    } as Partial<OrderDoc>,
    event(total >= order.amount ? "refunded" : order.status, `Khayal decided: ${label}. ${note}`, "admin"),
  );
  if (!updated) throw new AppError(409, "This problem was already decided");
  await Promise.all([
    notificationModel.notify(order.buyerId, "problem_decided", `Decision on “${order.listing.title}”: ${label}.`, orderLink(order, "buyer")),
    notificationModel.notify(order.sellerId, "problem_decided", `Decision on “${order.listing.title}”: ${label}.`, orderLink(order, "seller")),
  ]);
  return updated;
}

let lastRun = 0;

export async function runProtection(force = false) {
  const now = Date.now();
  if (!force && now - lastRun < 60 * 1000) return null;
  lastRun = now;
  const expired = await orderModel.expireCheckouts(new Date(now));
  // in Live the sample orders sit still, so switching back to Demo finds them as they were
  const skipSamples = await isLive();
  let cancelled = 0;
  for (const order of await orderModel.findUnshippedSince(new Date(now - SHIP_WITHIN_DAYS * DAY), skipSamples)) {
    await cancelPaidOrder(order, "system", `Cancelled automatically because the ${sellerKind(order.seller)} did not ship within ${SHIP_WITHIN_DAYS} days`).catch(() => null);
    cancelled++;
  }
  let delivered = 0;
  for (const order of await orderModel.findShippedSince(new Date(now - CONFIRM_WITHIN_DAYS * DAY), skipSamples)) {
    await confirmDelivery(order, "system").catch(() => null);
    delivered++;
  }
  return { expired, cancelled, delivered };
}
