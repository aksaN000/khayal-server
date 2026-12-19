import type Stripe from "stripe";
import { clientUrl, env } from "../../config/env.js";
import type { OrderDoc, PaymentMethod } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { notificationModel } from "../notification/model.js";
import { orderModel } from "../order/model.js";
import { paymentModel } from "./model.js";

let stripeClient: Stripe | null = null;

export async function stripe() {
  const key = env.stripeKey();
  if (!key) throw new AppError(503, "Card payments are not set up yet. Please try again later");
  if (!stripeClient) {
    const { default: StripeClient } = await import("stripe");
    stripeClient = new StripeClient(key);
  }
  return stripeClient;
}

export const METHOD_LABEL: Record<PaymentMethod, string> = { stripe: "card (Stripe)", sslcommerz: "SSLCommerz" };

const toPoisha = (taka: number) => Math.round(taka * 100);

function sslczHost() {
  return env.sslcz().sandbox ? "https://sandbox.sslcommerz.com" : "https://securepay.sslcommerz.com";
}

export function sslczReady() {
  const { storeId, password } = env.sslcz();
  return Boolean(storeId && password);
}

export async function createGatewaySession(order: OrderDoc, expiresAt: Date) {
  const orderId = String(order._id);
  if (order.method === "stripe") {
    const session = await (await stripe()).checkout.sessions.create({
      mode: "payment",
      customer_email: order.buyer.email,
      client_reference_id: orderId,
      metadata: { orderId },
      payment_intent_data: { metadata: { orderId } },
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "bdt",
            unit_amount: toPoisha(order.price),
            product_data: { name: order.listing.title, description: `From ${order.seller.businessName ?? order.seller.name}`, images: [order.listing.image] },
          },
        },
        ...(order.deliveryFee > 0
          ? [{ quantity: 1, price_data: { currency: "bdt", unit_amount: toPoisha(order.deliveryFee), product_data: { name: "Delivery" } } }]
          : []),
      ],
      success_url: `${clientUrl()}/checkout/success?order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl()}/checkout/${String(order.listingId)}?cancelled=${orderId}`,
    });
    return { sessionId: session.id, url: session.url! };
  }

  if (!sslczReady()) throw new AppError(503, "Local payments (bKash, Nagad, Rocket and local cards) are being connected. Please pay by card for now.");
  const { storeId, password } = env.sslcz();
  const server = env.serverUrl();
  const form = new URLSearchParams({
    store_id: storeId,
    store_passwd: password,
    total_amount: order.amount.toFixed(2),
    currency: "BDT",
    tran_id: orderId,
    success_url: `${server}/payments/sslcommerz/success`,
    fail_url: `${server}/payments/sslcommerz/fail`,
    cancel_url: `${server}/payments/sslcommerz/cancel`,
    ipn_url: `${server}/payments/sslcommerz/ipn`,
    cus_name: order.shippingAddress.name,
    cus_email: order.buyer.email,
    cus_add1: order.shippingAddress.address,
    cus_city: order.shippingAddress.city,
    cus_country: "Bangladesh",
    cus_phone: order.shippingAddress.phone,
    shipping_method: "YES",
    ship_name: order.shippingAddress.name,
    ship_add1: order.shippingAddress.address,
    ship_city: order.shippingAddress.city,
    ship_postcode: "1000",
    ship_country: "Bangladesh",
    num_of_item: "1",
    product_name: order.listing.title.slice(0, 250),
    product_category: "Art",
    product_profile: "physical-goods",
  });
  const response = await fetch(`${sslczHost()}/gwprocess/v4/api.php`, { method: "POST", body: form });
  const data = (await response.json().catch(() => null)) as { status?: string; GatewayPageURL?: string; sessionkey?: string; failedreason?: string } | null;
  if (data?.status !== "SUCCESS" || !data.GatewayPageURL) throw new AppError(502, data?.failedreason ?? "The payment page could not be opened. Please try again.");
  return { sessionId: data.sessionkey ?? orderId, url: data.GatewayPageURL };
}

export async function validateSslcz(valId: string) {
  const { storeId, password } = env.sslcz();
  const query = new URLSearchParams({ val_id: valId, store_id: storeId, store_passwd: password, format: "json" });
  const response = await fetch(`${sslczHost()}/validator/api/validationserverAPI.php?${query}`);
  const data = (await response.json().catch(() => null)) as { status?: string; tran_id?: string; amount?: string; currency?: string; bank_tran_id?: string; val_id?: string } | null;
  if (!data || !["VALID", "VALIDATED"].includes(data.status ?? "")) return null;
  return data;
}

type Confirmation = { transactionId: string; gatewayRef: string | null; amount: number; currency: string; method: PaymentMethod; raw: Record<string, unknown> };

export async function confirmPayment(order: OrderDoc, info: Confirmation) {
  if (Math.round(info.amount) !== order.amount || info.currency.toLowerCase() !== "bdt") {
    throw new AppError(400, "The paid amount does not match this order");
  }
  const now = new Date();
  await paymentModel.recordPaid({
    orderId: order._id,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    transactionId: info.transactionId,
    gatewayRef: info.gatewayRef,
    amount: order.amount,
    currency: "bdt",
    method: info.method,
    status: "paid",
    refunded: 0,
    refunds: [],
    gatewayResponse: info.raw,
    createdAt: now,
    updatedAt: now,
  });

  const paid = await orderModel.transition(
    order._id,
    { paymentStatus: { $in: ["unpaid", "failed"] } },
    { status: "confirmed", paymentStatus: "paid", holdUntil: null, paidAt: now },
    { status: "confirmed", at: now, note: `Paid ${order.amount.toLocaleString("en-IN")} taka by ${METHOD_LABEL[info.method]}`, by: "buyer" },
  );
  if (!paid) return (await orderModel.findById(order._id))!;

  const listing = await orderModel.markListingSold(order.listingId, order._id, now);
  if (!listing) {
    await refundOrder(paid, paid.amount, "work_unavailable");
    const cancelled = await orderModel.transition(
      order._id,
      {},
      { status: "cancelled", paymentStatus: "refunded", refundedAmount: paid.amount },
      { status: "cancelled", at: new Date(), note: "The work was no longer available when the payment arrived, so the full amount was refunded", by: "system" },
    );
    await notificationModel.notify(order.buyerId, "order_refunded", `Your payment for "${order.listing.title}" was refunded because the work was no longer available.`, `/dashboard/user/orders/${String(order._id)}`);
    return cancelled!;
  }
  if (listing.kind === "print" && listing.editionSize) {
    const edition = `${listing.lastEdition ?? listing.editionSize - listing.stock}/${listing.editionSize}`;
    await orderModel.update(order._id, { "listing.edition": edition } as Partial<OrderDoc>);
    paid.listing.edition = edition;
  }

  await Promise.all([
    notificationModel.notify(order.sellerId, "order_new", `New order: "${order.listing.title}" was paid. Please ship it within 5 days.`, `/dashboard/seller/sales?order=${String(order._id)}`),
    notificationModel.notify(order.buyerId, "payment_success", `Payment received for "${order.listing.title}". ${order.seller.businessName ?? order.seller.name} has been told.`, `/dashboard/user/orders/${String(order._id)}`),
  ]);
  return paid;
}

export async function confirmStripeSession(sessionId: string) {
  const session = await (await stripe()).checkout.sessions.retrieve(sessionId);
  const orderId = session.metadata?.orderId;
  const id = toObjectId(orderId);
  const order = id ? await orderModel.findById(id) : null;
  if (!order || order.gatewaySessionId !== session.id) throw new AppError(404, "This checkout does not match an order");
  if (session.payment_status !== "paid") return { order, paid: false };
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
  const confirmed = await confirmPayment(order, {
    transactionId: intent ?? session.id,
    gatewayRef: session.id,
    amount: (session.amount_total ?? 0) / 100,
    currency: session.currency ?? "",
    method: "stripe",
    raw: { sessionId: session.id, paymentIntent: intent, status: session.status, paymentStatus: session.payment_status },
  });
  // a payment for a work that was no longer available is refunded straight away, so it is not a purchase
  return { order: confirmed, paid: confirmed.paymentStatus === "paid" };
}

export async function refundOrder(order: OrderDoc, amount: number, reason: string) {
  const payment = await paymentModel.findPaidForOrder(order._id);
  if (!payment) throw new AppError(400, "No payment was found for this order");
  const refundable = Math.min(amount, payment.amount - payment.refunded);
  if (refundable <= 0) return 0;

  const reserved = await paymentModel.reserveRefund(payment, refundable);
  if (!reserved) throw new AppError(409, "Another refund for this order is in progress. Please refresh and try again.");

  const reference = `RF-${String(order._id).slice(-8).toUpperCase()}-${payment.refunds.length + 1}`;
  try {
    if (!payment.seed) {
      if (payment.method === "stripe") {
        await (await stripe()).refunds.create(
          { payment_intent: payment.transactionId, amount: toPoisha(refundable), metadata: { orderId: String(order._id), reason, reference } },
          { idempotencyKey: reference },
        );
      } else {
        const { storeId, password } = env.sslcz();
        const query = new URLSearchParams({
          bank_tran_id: payment.transactionId,
          refund_amount: refundable.toFixed(2),
          refund_remarks: reason,
          refe_id: reference,
          store_id: storeId,
          store_passwd: password,
          format: "json",
        });
        const response = await fetch(`${sslczHost()}/validator/api/merchantTransIDvalidationAPI.php?${query}`);
        const data = (await response.json().catch(() => null)) as { APIConnect?: string; status?: string } | null;
        if (data?.APIConnect !== "DONE" || data.status !== "success") throw new AppError(502, "SSLCommerz did not accept the refund. Please try again.");
      }
    }
  } catch (error) {
    await paymentModel.undoRefund(payment._id, refundable);
    throw error;
  }

  await paymentModel.finishRefund(payment._id, { reference, amount: refundable, reason, at: new Date() }, reserved.refunded >= payment.amount);
  return refundable;
}
